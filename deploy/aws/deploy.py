#!/usr/bin/env python3
"""
Deploy Suraksha to AWS.

  API     → EC2 (Docker) + Caddy HTTPS/WSS on <ip>.sslip.io     [stack.yaml → stack "suraksha-api"]
  Website → Amplify Hosting (Next.js static export)                [web.yaml   → stack "suraksha-web"]
  Keys    → SSM Parameter Store /suraksha/* (SecureString), read by the instance at start

Usage (from the repo root, Python 3.10+, `pip install boto3`, Node 20+):

  python deploy/aws/deploy.py --profile <aws-profile> --region ap-south-1
  python deploy/aws/deploy.py --profile <p> --env-file .env    # also upload keys from a local .env
  python deploy/aws/deploy.py --profile <p> --web-only         # rebuild + redeploy just the website
  python deploy/aws/deploy.py --web-region us-west-2            # Amplify in another region (e.g. app limit reached)

Re-running is safe: it updates the stack, re-uploads the API source, and
restarts the API so new keys take effect.
"""
from __future__ import annotations

import argparse
import io
import os
import subprocess
import sys
import tarfile
import time
import urllib.request
import zipfile
from pathlib import Path

import boto3
from botocore.exceptions import ClientError

ROOT = Path(__file__).resolve().parents[2]
API_STACK = "suraksha-api"
WEB_STACK = "suraksha-web"
PARAM_PATH = "/suraksha"
API_TEMPLATE = Path(__file__).with_name("stack.yaml")
WEB_TEMPLATE = Path(__file__).with_name("web.yaml")

# Secrets → SecureString; everything else → String
SECRET_KEYS = {"WISPR_API_KEY", "GEMINI_API_KEY", "ANTHROPIC_API_KEY", "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "NGROK_AUTHTOKEN"}
CONFIG_KEYS = {
    "WISPR_MODE", "WISPR_LANGUAGES", "LLM_PROVIDER", "GEMINI_MODEL", "ANTHROPIC_MODEL", "ANTHROPIC_EFFORT",
    "TWILIO_VOICE_FROM", "TWILIO_SMS_FROM", "TWILIO_WHATSAPP_FROM", "TWILIO_VOICE_NAME",
    "CONTACT_PATIENT_PHONE", "CONTACT_RAHUL_PHONE", "CONTACT_PRIYA_PHONE", "CONTACT_SUNITA_PHONE", "CONTACT_DR_RAO_PHONE",
    "ESCALATION_ACK_TIMEOUT_MS", "SIMULATED_ACK_TIMEOUT_MS", "FALL_NO_RESPONSE_MS", "SOS_CHECKIN_INTERVAL_MS", "SOS_MAX_CHECKINS",
}


def log(msg: str) -> None:
    print(f"[deploy] {msg}", flush=True)


def is_placeholder(v: str) -> bool:
    t = v.strip()
    return (not t) or t.lower().startswith(("your-", "your_")) or "XXXX" in t or t.endswith(".example") or ".example/" in t


def read_env_file(path: Path) -> dict[str, str]:
    out: dict[str, str] = {}
    for line in path.read_text(encoding="utf8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        v = v.strip().strip('"').strip("'")
        if not is_placeholder(v):
            out[k.strip()] = v
    return out


def put_param(ssm, name: str, value: str, secret: bool) -> None:
    ssm.put_parameter(Name=f"{PARAM_PATH}/{name}", Value=value, Type="SecureString" if secret else "String", Overwrite=True)


def stack_outputs(cfn, name: str) -> dict[str, str]:
    st = cfn.describe_stacks(StackName=name)["Stacks"][0]
    return {o["OutputKey"]: o["OutputValue"] for o in st.get("Outputs", [])}


def apply_stack(cfn, name: str, template: Path, params: list[dict], what: str) -> bool:
    """Create or update a stack (a failed first attempt is cleaned up). Returns True when newly created."""
    body = template.read_text(encoding="utf8")
    status = None
    try:
        status = cfn.describe_stacks(StackName=name)["Stacks"][0]["StackStatus"]
    except ClientError:
        pass
    if status in ("ROLLBACK_COMPLETE", "ROLLBACK_FAILED", "DELETE_FAILED"):
        log(f"removing failed earlier attempt of {name} ({status})")
        cfn.delete_stack(StackName=name)
        cfn.get_waiter("stack_delete_complete").wait(StackName=name, WaiterConfig={"Delay": 10, "MaxAttempts": 90})
        status = None
    if status is None:
        log(f"creating {name}: {what}")
        cfn.create_stack(StackName=name, TemplateBody=body, Parameters=params, Capabilities=["CAPABILITY_IAM"])
        try:
            cfn.get_waiter("stack_create_complete").wait(StackName=name, WaiterConfig={"Delay": 15, "MaxAttempts": 120})
        except Exception:
            for e in cfn.describe_stack_events(StackName=name)["StackEvents"]:
                if e["ResourceStatus"].endswith("FAILED") and "cancelled" not in e.get("ResourceStatusReason", ""):
                    log(f"  {e['LogicalResourceId']}: {e.get('ResourceStatusReason', '')[:300]}")
            raise SystemExit(f"{name} failed to create (see reasons above)")
        return True
    try:
        log(f"updating {name}")
        cfn.update_stack(StackName=name, TemplateBody=body, Parameters=params, Capabilities=["CAPABILITY_IAM"])
        cfn.get_waiter("stack_update_complete").wait(StackName=name, WaiterConfig={"Delay": 15, "MaxAttempts": 120})
    except ClientError as e:
        if "No updates are to be performed" not in str(e):
            raise
        log(f"{name} unchanged")
    return False


def deploy_api_stack(cfn, instance_type: str) -> bool:
    params = [
        {"ParameterKey": "InstanceType", "ParameterValue": instance_type},
        {"ParameterKey": "ParamPath", "ParameterValue": PARAM_PATH},
    ]
    return apply_stack(cfn, API_STACK, API_TEMPLATE, params, "EC2 + Elastic IP, HTTPS by Caddy on <ip>.sslip.io")


def api_bundle() -> bytes:
    """backend/ (Dockerfile, package*, tsconfig, src, seed) as a .tgz — built on the instance."""
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as tar:
        for name in ["Dockerfile", ".dockerignore", "package.json", "package-lock.json", "tsconfig.json", "src", "seed"]:
            tar.add(ROOT / "backend" / name, arcname=name)
    return buf.getvalue()


def wait_healthy(url: str, minutes: int = 25) -> None:
    deadline = time.time() + minutes * 60
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(f"{url}/health", timeout=8) as r:
                if r.status == 200:
                    log(f"API healthy at {url}")
                    return
        except Exception:
            pass
        time.sleep(15)
    raise SystemExit(f"API did not become healthy at {url} — check the instance via SSM Session Manager")


def build_and_deploy_web(amplify, app_id: str, api_url: str) -> None:
    web = ROOT / "web"
    env = {**os.environ, "NEXT_OUTPUT": "export", "NEXT_PUBLIC_API_ORIGIN": api_url, "NEXT_TELEMETRY_DISABLED": "1"}
    npm = "npm.cmd" if os.name == "nt" else "npm"
    log("building the website (static export)")
    subprocess.run([npm, "ci", "--no-audit", "--no-fund"], cwd=web, env=env, check=True)
    subprocess.run([npm, "run", "build"], cwd=web, env=env, check=True)
    out = web / "out"
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for p in out.rglob("*"):
            if p.is_file():
                z.write(p, p.relative_to(out).as_posix())
    dep = amplify.create_deployment(appId=app_id, branchName="main")
    req = urllib.request.Request(dep["zipUploadUrl"], data=buf.getvalue(), method="PUT", headers={"Content-Type": "application/zip"})
    urllib.request.urlopen(req, timeout=120).read()
    amplify.start_deployment(appId=app_id, branchName="main", jobId=dep["jobId"])
    log(f"Amplify deployment {dep['jobId']} started")
    for _ in range(60):
        status = amplify.get_job(appId=app_id, branchName="main", jobId=dep["jobId"])["job"]["summary"]["status"]
        if status in ("SUCCEED", "FAILED", "CANCELLED"):
            log(f"Amplify deployment: {status}")
            if status != "SUCCEED":
                raise SystemExit("Amplify deployment failed — see the Amplify console")
            return
        time.sleep(5)


def find_web_region(session, default: str) -> str:
    """Reuse the region where the website stack already lives (it may differ from the API's)."""
    for region in dict.fromkeys([default, "us-west-2", "us-east-1", "eu-west-1", "ap-southeast-1", "ap-south-1"]):
        try:
            session.client("cloudformation", region_name=region).describe_stacks(StackName=WEB_STACK)
            return region
        except ClientError:
            continue
    return default


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--profile", default=None)
    ap.add_argument("--region", default="ap-south-1", help="region for the API (EC2)")
    ap.add_argument("--web-region", default=None, help="region for the Amplify app (default: wherever suraksha-web already exists, else --region)")
    ap.add_argument("--instance-type", default="t3.small")
    ap.add_argument("--env-file", default=None, help="upload real keys from this .env to SSM (placeholders are skipped)")
    ap.add_argument("--web-only", action="store_true")
    args = ap.parse_args()

    session = boto3.Session(profile_name=args.profile, region_name=args.region)
    web_region = args.web_region or find_web_region(session, args.region)
    cfn, ec2, ssm, s3 = (session.client(n) for n in ("cloudformation", "ec2", "ssm", "s3"))
    web_cfn = session.client("cloudformation", region_name=web_region)
    amplify = session.client("amplify", region_name=web_region)
    log(f"account {session.client('sts').get_caller_identity()['Account']} · API region {args.region} · web region {web_region}")

    if args.web_only:
        api, web = stack_outputs(cfn, API_STACK), stack_outputs(web_cfn, WEB_STACK)
        build_and_deploy_web(amplify, web["WebAppId"], api["ApiUrl"])
        log(f"website: {web['WebUrl']}")
        return

    apply_stack(web_cfn, WEB_STACK, WEB_TEMPLATE, [], "Amplify app for the website")
    web = stack_outputs(web_cfn, WEB_STACK)
    created = deploy_api_stack(cfn, args.instance_type)
    o = {**stack_outputs(cfn, API_STACK), **web}

    # Config the instance reads at start (keys stay in SSM, never in the template or repo)
    put_param(ssm, "PUBLIC_URL", o["ApiUrl"], secret=False)
    put_param(ssm, "PUBLIC_WEB_URL", o["WebUrl"], secret=False)
    if args.env_file:
        values = read_env_file(Path(args.env_file))
        for k, v in values.items():
            if k in SECRET_KEYS or k in CONFIG_KEYS:
                put_param(ssm, k, v, secret=k in SECRET_KEYS)
        log(f"uploaded {sum(1 for k in values if k in SECRET_KEYS | CONFIG_KEYS)} settings from {args.env_file} to SSM {PARAM_PATH}/")

    log("uploading API source")
    s3.put_object(Bucket=o["SourceBucketName"], Key="api-source.tgz", Body=api_bundle())
    if not created:
        log("restarting the API with the new source and settings")
        ssm.send_command(InstanceIds=[o["ApiInstanceId"]], DocumentName="AWS-RunShellScript", Parameters={"commands": ["/opt/suraksha/refresh.sh"]})
        time.sleep(20)
    wait_healthy(o["ApiUrl"])

    build_and_deploy_web(amplify, o["WebAppId"], o["ApiUrl"])
    log("done")
    print(f"\n  Website : {o['WebUrl']}\n  API     : {o['ApiUrl']}\n")


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        sys.exit(130)

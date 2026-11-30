# Suraksha · सुरक्षा

**She speaks. The form fills itself.** A voice agent for elders who live alone with BP or diabetes. She talks to it in Hindi, English or both. Wispr Flow turns her speech into text. The agent then fills her daily health check-in, opens pages, presses buttons, calls her son, and gets help when she falls. You can watch it do all of this on the website as she talks.

HackOS "India Runs on Voice" (Scaler × Wispr) · Healthcare theme · Round 2 build, extending our Round 1 idea.

**Live demo:** https://main.d34ggryjxve3kp.amplifyapp.com (website on AWS Amplify; API at https://15-206-140-16.sslip.io). It is the same code as this repo, deployed with `deploy/aws/deploy.py`.

```bash
docker compose up --build        # then open http://localhost:3000
```

No keys are needed to start. Every page loads, and any feature that needs a key tells you which key is missing.

---

## The problem

Today an elder with BP and diabetes is asked to **type, tap or fill forms**:

- a daily symptom or dose log in an app;
- a post-discharge check-in form;
- the contact list in a phone;
- a dial pad when something goes wrong.

The forms are in English, her eyes and fingers are tired, and she can't type in her language. So nothing gets written down. Her doctor's two-minute visit starts from "sab theek hai?".

## Who has it, how pressing it is, and how we reach them

**How many people.**

- India had **149 million people aged 60+** in 2022 (10.5% of the population). That is projected to reach **347 million (20.8%) by 2050** ([UNFPA / IIPS India Ageing Report 2023](https://india.unfpa.org/sites/default/files/pub-pdf/iar_2023_rgb_web.pdf)).
- About **5.7% of them live alone** ([LASI Wave 1](https://www.iipsindia.ac.in/sites/default/files/other_files/LASI_W1_Factsheet_INDIA.pdf)). That is roughly 8.5 million people. Many more live with only an elderly spouse while their children work in other cities.

**How pressing.**

- Indian studies of elderly BP patients find **39–56% don't take their tablets as prescribed**, and forgetting is a leading reason ([Karnataka](https://pmc.ncbi.nlm.nih.gov/articles/PMC10351531/), [Udupi](https://pmc.ncbi.nlm.nih.gov/articles/PMC5787965)).
- The moment that matters comes two to four times a day (every dose) and at every clinic visit, which today starts from nothing.
- When she falls, minutes matter, and nobody nearby may know.

**How we reach them.** The product is built for these channels:

1. **Through her children.** They are the ones who worry and pay. A son sets up her profile *by voice* in two minutes on `/profile`. He gets WhatsApp alerts only when something is actually off, and sees the trend on `/doctor`.
2. **Through her doctor or clinic.** Before each visit, the dashboard gives the doctor a report built from the records ("Amlodipine: 9 of 11 doses taken · dizzy on 5 of 11 days") plus her own words. Clinics and hospitals running chronic-care or post-discharge programmes get adherence and red flags without making a single phone call.
3. **Without a smartphone.** The **phone check-in** calls her ordinary phone; each answer is transcribed by Wispr Flow and fills the same form. Elders who will never install an app are reachable on day one.
4. **In her language.** Wispr Flow handles Hindi, English and Hinglish in one sentence. More languages are a config change (`WISPR_LANGUAGES`), and the agent replies in the language Wispr detected.

## The voice-first product

| She says | What the agent does on the site |
|---|---|
| "Start my check-in" | Opens `/checkin` and asks the first question, using her last check-in ("Last time you felt dizzy — how is it today?") |
| "BP ki goli le li, par uthte hi chakkar aaya" | **One sentence fills several fields**: morning Amlodipine → *taken*, dizziness → *mild*. Each field lights up as it fills. |
| *(no smartphone)* | **Call her phone instead**: Suraksha phones her, asks the same questions, and every spoken answer is transcribed by Wispr Flow and fills the form on screen |
| "Haan, save kar do" | Reads the summary back and saves it. Code classifies risk (green / amber / red). Amber goes to Dr. Rao and Rahul on WhatsApp/SMS. Red calls Rahul. |
| "Rahul ka number 98450 12345 hai … save" | Fills the profile form and presses Save |
| "Priya ko phone lagao" | Twilio rings *her* phone and connects her to Priya. She never touches a dial pad. |
| "Main gir gayi" / "seene mein dard hai" | Safety floor: opens SOS from any page and calls family one by one |
| *(watch or phone detects a fall)* | "Aap theek hain?" "Main theek hoon" closes it. If she's silent for 60 s, family are called. |

### Why voice comes first

The input *is* speech. No button can record "le li, par chakkar aaya", which is the sentence her doctor needs. She can't use a keyboard in her language, and after a fall she can't reach a phone, but she can still answer when the watch asks.

## How Wispr Flow is used: every spoken word, end to end

Wispr Flow is the **only** speech-to-text in the product. Every place a person speaks goes through it:

| Who speaks | Where | Path to Wispr Flow |
|---|---|---|
| Elder | Tablet / browser mic (check-in, SOS, any page) | 16 kHz WAV → `POST /api/voice/turn`: Wispr → agent → reply, in one round trip |
| Elder | Any text box, with the **Wispr Flow app** (desktop hotkey / phone keyboard) | Wispr Flow types into the dictation bar → agent (no API key needed) |
| Elder | Galaxy Watch | 16 kHz WAV over `/care` or `/ws` → Wispr → check-in agent or SOS triage |
| Elder | **Ordinary phone call** (no smartphone) | Twilio `<Record>` → 8 kHz recording converted to 16 kHz → Wispr → the same check-in form fills live on the tablet |
| Son / daughter / neighbour | The alert call | "Haan, main aa raha hoon" after the beep → Twilio recording → Wispr → "on the way" (press 1 still works) |

What Wispr receives with each recording (`backend/src/voice/context.ts`):

- `content_text`: what's on screen or in the conversation. That is the check-in form with the answers so far, the emergency, or the question asked on the call.
- `textbox_contents`: the field she was in (web).
- `dictionary_context`: her name, her medicines (Amlodipine, Metformin) and family names, so they come back spelled right.
- `conversation`: the last six turns with the agent.
- `user_first_name` / `user_last_name`.
- `language: ["hi","en"]`, so code-mixed Hinglish works.

The agent replies in the language Wispr detected.

- **Hands-free:** on the check-in and SOS pages, the mic reopens after Suraksha speaks. A whole check-in is a spoken conversation with no taps.
- **Streaming:** with `WISPR_MODE=stream`, the API mints a short-lived **client token** (`/generate_access_token`). The browser then streams 1-second packets straight to Wispr's `client_ws`. If that fails, it falls back to REST.
- **Warm-up:** `warmup_dash` is called whenever the mic opens.
- **Recordings:** phone recordings are deleted from Twilio right after transcription. Only the transcript is kept.
- **Code:**
  - `backend/src/voice/wispr.ts`: the server client.
  - `backend/src/voice/phone.ts`: phone audio to Wispr.
  - `web/src/lib/voice/wisprClient.ts`: the browser (REST and streaming).
  - `GET /api/status` lists every speech path.

## The 3D story world

`/explore` is a walkable 3D village (three.js / React Three Fiber) that tells the same story: press **Stumble** (or F) and the watch on her wrist asks her first, then works through the family chain, with each step tied to the real file in this repo. The voice dock is hidden there; everything else on the site is driven by voice.

3D models under CC BY 4.0: [Arabic Table](https://sketchfab.com/3d-models/arabic-table-51f5f744692242aab2b93305c947dbc6) by smaugthedeceiver, [Old Bookshelf Low poly](https://sketchfab.com/3d-models/old-bookshelf-low-poly-eee6e5c5a94e4b2cad782ce91ed49e18) by Nollien, [Torch](https://sketchfab.com/3d-models/torch-a3b8085436d14977a69f965859d96575) by DJMaesen. The village layout follows Incridea's 3D world. Wispr Flow's logo is Wispr's own, used as attribution.

## Architecture

```
Browser :3000 ── gateway (Caddy) ─┬─ /api, /ws, /care ─► api (Node 20, Express + WebSockets)
                                  └─ everything else ──► web (Next.js 15)

api
  voice/wispr.ts          Wispr Flow: transcribe · client tokens · warm-up
  agent/router.ts         safety floor → SOS · check-in agent · page navigator
  agent/surface.ts        every model action is validated against the page before the browser runs it
  llm/{gemini,anthropic}  pluggable (LLM_PROVIDER=auto|gemini|anthropic), structured JSON output
  care/form.ts            check-in fields built from HER conditions and medicines
  care/risk.ts            deterministic risk rules (the model never decides risk)
  sos/orchestrator.ts     asks her first · no-response timer · speaks the real call status
  services/escalation.ts  one person at a time; press 1 / YES / web link stops it; no answer → next
  services/twilio.ts      <Say> alert calls, bridge calls, WhatsApp/SMS, signed webhooks
  household/store.ts      JSON file on a Docker volume (profile, contacts, check-ins, alerts)
web
  components/voice/*      mic + dictation dock on every page, action executor, key-status chips
  app/checkin             the live voice-filled form (shared with the watch over /care)
  app/doctor              14-day trend, adherence, signals, alerts sent, call buttons
  app/sos                 Help button, phone fall detection (DeviceMotion), simulate fall
  app/command             family's live view: transcript, who is being called, handoff note
  app/family/[id]         where the WhatsApp/SMS link lands: "I'm on my way" / "I've arrived"
  app/profile             profile, medicines, contacts — fillable by voice
wear-os/                  Galaxy Watch app: fall + wake detection, talk, speaks replies (Android TTS)
```

Replies are spoken by the browser's own speech synthesis (Hindi or Indian English voice), by Twilio `<Say>` on calls, and by Android TextToSpeech on the watch.

### Honesty rules built into the code

- Unanswered form fields stay empty. Medicines never default to "taken", and vitals appear only when the watch actually measured them.
- Without Twilio, every call and message is shown as **simulated**, with the exact text that would have been sent. Nobody is auto-acknowledged; only a real "on my way" stops the chain.
- What she hears about help ("Rahul didn't answer, so I'm calling Priya now") is generated from the live escalation state.
- The 10 days of history before today are seeded and labelled *simulated*. Today is live.

## Keys

| Key | Unlocks | Without it |
|---|---|---|
| `WISPR_API_KEY` | Mic button → Wispr Flow API (REST or streaming) | "Wispr key not set"; the dictation bar still works with the Wispr Flow app |
| `GEMINI_API_KEY` or `ANTHROPIC_API_KEY` | AI agent: free-form understanding, any page's form, any command | **Basic mode**: deterministic Hindi/English understanding still fills the whole check-in by voice ("BP ki goli le li, par chakkar aaya", "haan", "sugar 168"). Navigation, calls, SOS and the safety floor all work. |
| `TWILIO_*` + `CONTACT_*_PHONE` | Real calls, press 1, WhatsApp/SMS | Calls and messages simulated and labelled |
| `PUBLIC_URL` (or `NGROK_AUTHTOKEN`) | Spoken replies and press 1 on calls, the phone check-in, call-status callbacks, SMS replies, links | Calls still play; family acknowledge from the web link |

Copy `.env.example` to `.env` and fill in what you have. The app runs without a `.env` file.

## Run it

**Docker (recommended):**

```bash
docker compose up --build
# open http://localhost:3000
```

**Without Docker** (Node 20+):

```bash
cd backend && npm install && npm run dev          # API on :3001
cd web && cp .env.local.example .env.local && npm install && npm run dev   # web on :3000
```

**Tests:** `cd backend && npm test` runs 56 tests:

- the safety floor;
- the escalation chain;
- the risk rules;
- the Wispr request shape;
- phone-audio conversion (8 kHz → 16 kHz, μ-law);
- spoken-reply classification;
- basic-mode Hindi/English understanding;
- action validation;
- the store.

### Deploy

**AWS (what our live demo runs on): `deploy/aws/`**

| Piece | Runs on |
|---|---|
| API (Express + WebSockets, Docker) | One EC2 instance |
| HTTPS / WSS for the API | Caddy on the instance, with a free Let's Encrypt certificate for `<ip>.sslip.io` behind an Elastic IP. No domain needed. |
| Website | **Amplify Hosting**, as a static export of the same Next.js app |
| Keys | SSM Parameter Store `/suraksha/*`, as encrypted SecureStrings. They never go in the template or the repo. |

```bash
pip install boto3
python deploy/aws/deploy.py --region ap-south-1                    # creates/updates both stacks, builds, deploys
python deploy/aws/deploy.py --region ap-south-1 --env-file .env    # also uploads real keys from a local .env to SSM
```

Re-running it updates everything in place. Delete the `suraksha-api` and `suraksha-web` stacks to remove it all.

**Any single-container host:** `deploy/single/Dockerfile` serves the same app on one port. `render.yaml` deploys it on Render in one click (New → Blueprint).

## Submission checklist (HackOS Round 2)

| Rule | How this repo meets it |
|---|---|
| Starts with one command | `docker compose up --build` builds the API, web and gateway images |
| App on a port in `docker-compose.yml` | Port **3000** shows the app (landing → check-in, dashboard, SOS, profile) |
| Starts without keys or `.env` | Verified with no `.env`. Every missing key shows "… key not set". Copying `.env.example` unchanged is also safe, because placeholder values count as not set. |
| `.env.example` lists every variable | Every variable the code reads, with placeholder values |
| No real keys in the repo | `.env` is git-ignored; keys go in the host's dashboard |
| Voice-first | Every task starts from speech. Every spoken word (mic, watch, phone call, the Wispr Flow app) goes through Wispr Flow |
| Working deployed link | AWS: Amplify (website) + EC2 (API), see *Deploy* above |

## A two-minute demo

**With no keys at all:** click the bar at the bottom, hold your Wispr Flow shortcut, and speak.

1. Open `/checkin` and say (or dictate) *"start my check-in"*. Then say *"BP ki goli le li, par uthte hi chakkar aaya"* and watch two fields fill. Answer the rest the same way, then say *"haan, save kar do"*.
2. Open `/doctor`. You'll find the new check-in, the dizziness trend, the **pre-visit report** (say *"read the report"*), and the WhatsApp/SMS sent to Dr. Rao and Rahul (or "simulated").
3. Open `/sos` and press *Simulate a fall*. Suraksha asks out loud. Stay silent and family are called after 60 s, or say *"main gir gayi"* to call them straight away.
4. Open the family link (`/command` → *Family phone view*) and tap *I'm on my way*. She hears "Rahul is on the way".
5. Say *"Priya ko phone lagao"* from any page.

## Limits

- Suraksha isn't a medical device or an emergency service. The family screen always offers 112.
- One household per deployment, with no login (it's a prototype).
- Phone-browser fall detection needs a phone with motion sensors. On iOS it needs a tap to allow motion access.

// One-container entry point for hosts that run a single service on one port
// (Render, Railway, Koyeb, Fly…). Starts the API and the web app, then serves
// both on $PORT: /api, /ws, /care, /health → API; everything else → web.
// WebSocket upgrades are piped through untouched. No dependencies.
import { spawn } from "node:child_process";
import http from "node:http";
import net from "node:net";

const PORT = Number(process.env.PORT || 3000);
const API_PORT = 3101;
const WEB_PORT = 3102;
const LOCAL = "127.0.0.1";

function start(name, cwd, args, env) {
  const child = spawn(process.execPath, args, { cwd, env: { ...process.env, ...env }, stdio: "inherit" });
  child.on("exit", (code) => {
    console.error(`[serve] ${name} exited (${code}) — stopping so the platform restarts the service`);
    process.exit(code ?? 1);
  });
  return child;
}

const children = [
  start("api", "/app/api", ["dist/index.js"], { PORT: String(API_PORT), HOST: LOCAL }),
  start("web", "/app/web", ["server.js"], { PORT: String(WEB_PORT), HOSTNAME: LOCAL }),
];

const isApi = (url = "/") => /^\/(api\/|api$|ws(\?|$)|care(\?|$)|health(\/|\?|$))/.test(url);

const server = http.createServer((req, res) => {
  const upstream = http.request(
    { host: LOCAL, port: isApi(req.url) ? API_PORT : WEB_PORT, path: req.url, method: req.method, headers: req.headers },
    (r) => {
      res.writeHead(r.statusCode ?? 502, r.headers);
      r.pipe(res);
    }
  );
  upstream.on("error", () => {
    if (!res.headersSent) res.writeHead(503, { "content-type": "text/plain", "retry-after": "3" });
    res.end("Suraksha is starting — refresh in a few seconds.");
  });
  req.pipe(upstream);
});

server.on("upgrade", (req, socket, head) => {
  const up = net.connect(isApi(req.url) ? API_PORT : WEB_PORT, LOCAL, () => {
    let raw = `${req.method} ${req.url} HTTP/${req.httpVersion}\r\n`;
    for (let i = 0; i < req.rawHeaders.length; i += 2) raw += `${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}\r\n`;
    up.write(raw + "\r\n");
    if (head?.length) up.write(head);
    socket.pipe(up).pipe(socket);
  });
  up.on("error", () => socket.destroy());
  socket.on("error", () => up.destroy());
});

server.listen(PORT, "0.0.0.0", () => console.log(`[serve] Suraksha on :${PORT} (api :${API_PORT}, web :${WEB_PORT})`));

for (const sig of ["SIGTERM", "SIGINT"]) {
  process.on(sig, () => {
    for (const c of children) c.kill(sig);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 4000).unref();
  });
}

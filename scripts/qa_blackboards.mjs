#!/usr/bin/env node
/**
 * Targeted high-density QA capture for full-screen blackboards, synthesis matrix,
 * and timed exercise states (writes build/qa_blackboards.png).
 */
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/data/data/com.termux/files/usr/bin/chromium-browser",
    "/data/data/com.termux/files/usr/bin/chromium",
  ].filter(Boolean);
  for (const c of candidates) if (fs.existsSync(c)) return c;
  throw new Error("Chrome/Chromium binary not found.");
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.unref();
    s.on("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

function startServer(rootDir) {
  return new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      const clean = (req.url || "/").split("?")[0];
      const rel = decodeURIComponent(clean === "/" ? "/scene.html" : clean).replace(/^\/+/, "");
      const target = path.resolve(rootDir, rel);
      fs.readFile(target, (err, data) => {
        if (err) { res.writeHead(404); res.end("Not found"); return; }
        res.writeHead(200, { "Content-Type": MIME[path.extname(target)] || "application/octet-stream" });
        res.end(data);
      });
    });
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => resolve({ srv, port: srv.address().port }));
  });
}

async function waitDevTools(port) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (res.ok) {
        const list = await res.json();
        const page = list.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
        if (page) return page.webSocketDebuggerUrl;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error("Chrome DevTools timeout");
}

class CDP {
  constructor(url) { this.url = url; this.id = 1; this.pending = new Map(); }
  async connect() {
    this.ws = new globalThis.WebSocket(this.url);
    await new Promise((res, rej) => {
      this.ws.addEventListener("open", res, { once: true });
      this.ws.addEventListener("error", (e) => rej(new Error(e.message || "WS error")), { once: true });
    });
    this.ws.addEventListener("message", async (evt) => {
      const raw = typeof evt.data === "string" ? evt.data : await evt.data.text();
      const msg = JSON.parse(raw);
      if (msg.id && this.pending.has(msg.id)) {
        const { res, rej } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message));
        else res(msg.result);
      }
    });
  }
  send(method, params = {}) {
    const id = this.id++;
    return new Promise((res, rej) => {
      this.pending.set(id, { res, rej });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expr) {
    const r = await this.send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
    return r.result?.value;
  }
  close() { try { this.ws?.close(); } catch {} }
}

async function main() {
  const beatsData = JSON.parse(fs.readFileSync(path.join(ROOT, "beats.json"), "utf8"));
  const findBeat = (id) => beatsData.beats.find((b) => b.id === id);
  const sampleAt = (id, p) => {
    const b = findBeat(id);
    return b.start + (b.end - b.start) * p;
  };

  const targets = [
    sampleAt("bb_similarity", 0.94),
    sampleAt("bb_vieta", 0.94),
    sampleAt("bb_projective", 0.94),
    sampleAt("affine_and_conics", 0.60),
    sampleAt("synthesis_matrix", 0.94),
    sampleAt("practice_exercise", 0.50),
    sampleAt("practice_exercise", 0.94),
    sampleAt("closing_circle", 0.80),
  ];

  const { srv, port } = await startServer(ROOT);
  const cdpPort = await getFreePort();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "qa-bb-"));
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "qa-bb-frames-"));
  const chrome = spawn(findChrome(), [
    "--headless=new",
    `--remote-debugging-port=${cdpPort}`,
    `--user-data-dir=${userDataDir}`,
    "--no-sandbox",
    "--disable-setuid-sandbox",
    "--disable-dev-shm-usage",
    "--disable-gpu-sandbox",
    "--no-first-run",
    "--hide-scrollbars",
    "about:blank",
  ], { stdio: "ignore" });

  let cdp;
  try {
    const wsUrl = await waitDevTools(cdpPort);
    cdp = new CDP(wsUrl);
    await cdp.connect();
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 1920,
      height: 1080,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await cdp.send("Page.navigate", { url: `http://127.0.0.1:${port}/scene.html` });
    await new Promise((r) => setTimeout(r, 400));
    await cdp.eval(`document.fonts && document.fonts.ready`);

    for (let i = 0; i < targets.length; i++) {
      const t = targets[i];
      await cdp.eval(`window.__seekTo(${t})`);
      await cdp.eval(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
      const shot = await cdp.send("Page.captureScreenshot", { format: "png", fromSurface: true });
      fs.writeFileSync(path.join(tmpDir, `bb_${String(i).padStart(2, "0")}.png`), Buffer.from(shot.data, "base64"));
    }

    const outPath = path.join(ROOT, "build", "qa_blackboards.png");
    await new Promise((res, rej) => {
      const ff = spawn("ffmpeg", [
        "-y", "-hide_banner", "-loglevel", "error",
        "-i", path.join(tmpDir, "bb_%02d.png"),
        "-vf", "scale=960:540,tile=2x4",
        outPath,
      ]);
      ff.on("close", (c) => (c === 0 ? res() : rej(new Error(`ffmpeg exited ${c}`))));
    });
    console.log(`Generated ${outPath}`);
  } finally {
    cdp?.close();
    try { chrome.kill("SIGKILL"); } catch {}
    srv.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((e) => { console.error(e); process.exit(1); });

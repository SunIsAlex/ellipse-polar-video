#!/usr/bin/env node
/**
 * CI-hardened deterministic multi-worker Chrome + FFmpeg renderer supporting:
 *   - Sharded matrix slices (--shard <idx> --total-shards <N>) for GitHub Actions
 *   - Explicit frame ranges (--start-frame <S> --end-frame <E>)
 *   - Full single-machine parallel render (no shard flags)
 *   - Contact-sheet QA mode (--contact-sheet qa_sheet.png [--frames 28 --cols 4])
 *
 * Honors the window.__VIDEO_META__ + window.__seekTo(t) deterministic CDP contract.
 * Zero npm dependencies; requires Node >= 22, Chrome/Chromium/Edge, and FFmpeg.
 */
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import { spawn } from "node:child_process";

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
};

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i++) {
    const key = argv[i];
    if (!key.startsWith("--")) continue;
    const name = key.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith("--")) {
      args[name] = true;
    } else {
      args[name] = next;
      i++;
    }
  }
  return args;
}

function findChromeBinary(explicitPath) {
  if (explicitPath && fs.existsSync(explicitPath)) return explicitPath;
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }
  const candidates =
    process.platform === "win32"
      ? [
          "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
          "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
          "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
          "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
        ]
      : process.platform === "darwin"
      ? [
          "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
          "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        ]
      : [
          "/usr/bin/google-chrome",
          "/usr/bin/chromium",
          "/usr/bin/chromium-browser",
          "/data/data/com.termux/files/usr/bin/chromium-browser",
          "/data/data/com.termux/files/usr/bin/chromium",
        ];

  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error("Could not find Chrome/Chromium/Edge binary. Pass --chrome <path> or set CHROME_PATH.");
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

function startStaticServer(rootDir, defaultEntry = "scene.html") {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const cleanUrl = (req.url || "/").split("?")[0];
      const rel = decodeURIComponent(cleanUrl === "/" ? `/${defaultEntry}` : cleanUrl).replace(/^\/+/, "");
      const targetPath = path.resolve(rootDir, rel);
      if (!targetPath.startsWith(path.resolve(rootDir))) {
        res.writeHead(403);
        res.end("Forbidden");
        return;
      }
      fs.readFile(targetPath, (err, data) => {
        if (err) {
          res.writeHead(404);
          res.end("Not found");
          return;
        }
        const ext = path.extname(targetPath).toLowerCase();
        res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
        res.end(data);
      });
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port }));
  });
}

async function waitForDevToolsTarget(port, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (res.ok) {
        const list = await res.json();
        const page = list.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
        if (page) return page.webSocketDebuggerUrl;
      }
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for Chrome DevTools on port ${port}`);
}

class CDPClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
  }
  async connect() {
    if (typeof globalThis.WebSocket !== "function") {
      throw new Error("Node >= 22 (global WebSocket) is required for render_chunk.mjs.");
    }
    this.ws = new globalThis.WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve, { once: true });
      this.ws.addEventListener("error", (e) => reject(new Error(e.message || "WebSocket error")), { once: true });
    });
    this.ws.addEventListener("message", async (evt) => {
      const raw = typeof evt.data === "string" ? evt.data : await evt.data.text();
      const msg = JSON.parse(raw);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`CDP ${msg.error.code}: ${msg.error.message}`));
        else resolve(msg.result);
      } else if (msg.method && this.listeners.has(msg.method)) {
        for (const fn of this.listeners.get(msg.method)) fn(msg.params);
      }
    });
  }
  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }
  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async evaluate(expression) {
    const res = await this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (res.exceptionDetails) {
      throw new Error(`Eval error: ${res.exceptionDetails.exception?.description || res.exceptionDetails.text}`);
    }
    return res.result?.value;
  }
  close() {
    try {
      this.ws?.close();
    } catch {}
  }
}

function writeBufferWithDrain(stream, buf) {
  return new Promise((resolve, reject) => {
    const ok = stream.write(buf, (err) => {
      if (err) reject(err);
    });
    if (ok) resolve();
    else stream.once("drain", resolve);
  });
}

function runProcess(cmd, args) {
  return new Promise((resolve, reject) => {
    const proc = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    proc.stderr.on("data", (d) => (stderr += d.toString()));
    proc.on("error", reject);
    proc.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${cmd} exited ${code}: ${stderr.slice(-800)}`));
    });
  });
}

async function openSceneSession(chromeBin, sceneUrl) {
  const cdpPort = await getFreePort();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "rvc-chrome-"));
  const chromeProc = spawn(
    chromeBin,
    [
      "--headless=new",
      `--remote-debugging-port=${cdpPort}`,
      `--user-data-dir=${userDataDir}`,
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--disable-gpu-sandbox",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-background-timer-throttling",
      "--disable-renderer-backgrounding",
      "--hide-scrollbars",
      "--mute-audio",
      "--autoplay-policy=no-user-gesture-required",
      "about:blank",
    ],
    { stdio: "ignore" }
  );

  const wsUrl = await waitForDevToolsTarget(cdpPort);
  const cdp = new CDPClient(wsUrl);
  await cdp.connect();
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: "window.__HEADLESS_RENDER__ = true;" });

  const loadPromise = new Promise((resolve) => cdp.on("Page.loadEventFired", resolve));
  await cdp.send("Page.navigate", { url: sceneUrl });
  await loadPromise;
  await cdp.evaluate("document.fonts ? document.fonts.ready : Promise.resolve()");

  return {
    cdp,
    close() {
      cdp.close();
      if (!chromeProc.killed) {
        try {
          chromeProc.kill("SIGKILL");
        } catch {}
      }
      try {
        fs.rmSync(userDataDir, { recursive: true, force: true });
      } catch {}
    },
  };
}

async function seekAndSettle(cdp, tSec, badgeText = null) {
  const badgeArg = badgeText === null ? "null" : JSON.stringify(badgeText);
  await cdp.evaluate(`(async () => {
    if (typeof window.__seekTo === "function") {
      await window.__seekTo(${Number(tSec).toFixed(6)});
    }
    if (${badgeArg} !== null) {
      let b = document.getElementById("__qa_ts_badge__");
      if (!b) {
        b = document.createElement("div");
        b.id = "__qa_ts_badge__";
        Object.assign(b.style, {
          position: "fixed", top: "14px", left: "14px", zIndex: "2147483647",
          padding: "5px 11px", borderRadius: "6px",
          background: "rgba(5, 7, 12, 0.86)", color: "#E8B866",
          border: "1px solid rgba(232, 184, 102, 0.45)",
          font: "600 18px/1.2 Consolas, monospace", pointerEvents: "none"
        });
        document.body.appendChild(b);
      }
      b.textContent = ${badgeArg};
    } else {
      const b = document.getElementById("__qa_ts_badge__");
      if (b) b.remove();
    }
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  })()`);
}

async function renderContactSheet({ chromeBin, sceneUrl, outSheet, width, height, fps, duration, frames, cols }) {
  fs.mkdirSync(path.dirname(outSheet), { recursive: true });
  const tempWorkDir = fs.mkdtempSync(path.join(os.tmpdir(), "rvc-qa-"));
  const session = await openSceneSession(chromeBin, sceneUrl);
  try {
    await session.cdp.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    const rows = Math.ceil(frames / cols);
    const startT = Math.min(0.1, duration * 0.02);
    const endT = Math.max(startT, duration - 1 / fps);

    for (let i = 0; i < frames; i++) {
      const t = frames === 1 ? startT : startT + ((endT - startT) * i) / (frames - 1);
      const mm = String(Math.floor(t / 60)).padStart(2, "0");
      const ss = (t % 60).toFixed(1).padStart(4, "0");
      await seekAndSettle(session.cdp, t, `${mm}:${ss}`);
      const { data } = await session.cdp.send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync(path.join(tempWorkDir, `qa_${String(i).padStart(3, "0")}.png`), Buffer.from(data, "base64"));
    }

    await runProcess("ffmpeg", [
      "-y", "-hide_banner", "-loglevel", "error",
      "-i", path.join(tempWorkDir, "qa_%03d.png"),
      "-vf", `scale=480:-1,tile=${cols}x${rows}`,
      outSheet,
    ]);
    console.log(`Saved contact sheet (${frames} frames, ${cols}x${rows}): ${outSheet}`);
  } finally {
    session.close();
    try {
      fs.rmSync(tempWorkDir, { recursive: true, force: true });
    } catch {}
  }
}

async function renderChunk({ chromeBin, sceneUrl, id, startF, endF, fps, width, height, crf, preset, outMp4, onFrame }) {
  const session = await openSceneSession(chromeBin, sceneUrl);
  try {
    await session.cdp.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });

    const ffProc = spawn(
      "ffmpeg",
      [
        "-y", "-hide_banner", "-loglevel", "error",
        "-f", "image2pipe", "-vcodec", "png", "-r", String(fps), "-i", "-",
        "-c:v", "libx264", "-preset", preset, "-crf", String(crf),
        "-pix_fmt", "yuv420p", "-video_track_timescale", "15360",
        outMp4,
      ],
      { stdio: ["pipe", "pipe", "pipe"] }
    );
    let ffStderr = "";
    ffProc.stderr.on("data", (d) => (ffStderr += d.toString()));
    const ffExit = new Promise((resolve, reject) => {
      ffProc.on("error", reject);
      ffProc.on("close", (code) => {
        if (code === 0) resolve();
        else reject(new Error(`chunk ${id} ffmpeg exited ${code}: ${ffStderr.slice(-600)}`));
      });
    });

    for (let f = startF; f < endF; f++) {
      const t = f / fps;
      await session.cdp.evaluate(`(async () => {
        if (typeof window.__seekTo === "function") await window.__seekTo(${t.toFixed(6)});
        await new Promise(r => requestAnimationFrame(r));
      })()`);
      const { data } = await session.cdp.send("Page.captureScreenshot", { format: "png", optimizeForSpeed: true });
      await writeBufferWithDrain(ffProc.stdin, Buffer.from(data, "base64"));
      onFrame();
    }
    ffProc.stdin.end();
    await ffExit;
  } finally {
    session.close();
  }
}

async function main() {
  const args = parseArgs(process.argv);
  if (!args.input || (!args.output && !args["contact-sheet"])) {
    console.error(
      "Usage: node render_chunk.mjs --input scene.html (--output out.mp4 | --contact-sheet qa.png) " +
        "[--audio audio.wav] [--shard 0 --total-shards 4] [--start-frame S --end-frame E] " +
        "[--workers 4] [--width 1920] [--height 1080] [--fps 30] [--duration 6] [--crf 18] [--preset fast] [--chrome path]"
    );
    process.exit(1);
  }

  const inputPath = path.resolve(args.input);
  if (!fs.existsSync(inputPath)) {
    throw new Error(`Input HTML not found: ${inputPath}`);
  }
  const rootDir = path.dirname(inputPath);
  const entryName = path.basename(inputPath);
  const chromeBin = findChromeBinary(args.chrome);
  const { server, port: httpPort } = await startStaticServer(rootDir, entryName);
  const sceneUrl = `http://127.0.0.1:${httpPort}/${encodeURIComponent(entryName)}`;
  const chunksDir = fs.mkdtempSync(path.join(os.tmpdir(), "rvc-chunks-"));

  try {
    const probe = await openSceneSession(chromeBin, sceneUrl);
    let meta = {};
    try {
      meta = (await probe.cdp.evaluate("window.__VIDEO_META__ || {}")) || {};
    } finally {
      probe.close();
    }

    const width = Number(args.width || meta.width || 1920);
    const height = Number(args.height || meta.height || 1080);
    const fps = Number(args.fps || meta.fps || 30);
    const duration = Number(args.duration || meta.duration || 6.0);
    const crf = Number(args.crf || 18);
    const preset = String(args.preset || "fast");
    const totalFrames = Math.max(1, Math.round(duration * fps));

    if (args["contact-sheet"]) {
      await renderContactSheet({
        chromeBin,
        sceneUrl,
        outSheet: path.resolve(args["contact-sheet"]),
        width,
        height,
        fps,
        duration,
        frames: Number(args.frames || 28),
        cols: Number(args.cols || 4),
      });
    }

    if (args.output) {
      const outMp4 = path.resolve(args.output);
      fs.mkdirSync(path.dirname(outMp4), { recursive: true });

      let sliceStartF = 0;
      let sliceEndF = totalFrames;
      let isPartialSlice = false;

      if (args.shard !== undefined || args["total-shards"] !== undefined) {
        const shardIdx = Number(args.shard ?? 0);
        const totalShards = Math.max(1, Number(args["total-shards"] ?? 1));
        if (!Number.isInteger(shardIdx) || shardIdx < 0 || shardIdx >= totalShards) {
          throw new Error(`Invalid shard index ${shardIdx} for total-shards ${totalShards}`);
        }
        sliceStartF = Math.floor((totalFrames * shardIdx) / totalShards);
        sliceEndF = Math.floor((totalFrames * (shardIdx + 1)) / totalShards);
        isPartialSlice = totalShards > 1;
      } else if (args["start-frame"] !== undefined || args["end-frame"] !== undefined) {
        sliceStartF = Math.max(0, Math.min(totalFrames, Number(args["start-frame"] ?? 0)));
        sliceEndF = Math.max(sliceStartF, Math.min(totalFrames, Number(args["end-frame"] ?? totalFrames)));
        isPartialSlice = sliceStartF > 0 || sliceEndF < totalFrames;
      }

      const sliceFrames = sliceEndF - sliceStartF;
      if (sliceFrames <= 0) {
        throw new Error(`Empty frame slice [${sliceStartF}, ${sliceEndF}) out of ${totalFrames}`);
      }

      const defaultWorkers = Math.min(4, Math.max(1, os.cpus().length));
      const workers = Math.max(1, Math.min(sliceFrames, Number(args.workers || defaultWorkers)));

      const tStart = Date.now();
      let doneFrames = 0;
      const onFrame = () => {
        doneFrames++;
        if (doneFrames % 100 === 0 || doneFrames === sliceFrames) {
          const elapsed = (Date.now() - tStart) / 1000;
          const rate = doneFrames / Math.max(0.1, elapsed);
          const eta = Math.max(0, (sliceFrames - doneFrames) / rate);
          const mm = Math.floor(eta / 60);
          const ss = Math.floor(eta % 60);
          console.log(
            `[Render] ${doneFrames}/${sliceFrames} (${((doneFrames / sliceFrames) * 100).toFixed(1)}%) · ${rate.toFixed(1)} fps · ETA ${mm}m${String(ss).padStart(2, "0")}s`
          );
        }
      };

      const chunkFiles = [];
      const jobs = [];
      for (let w = 0; w < workers; w++) {
        const startF = sliceStartF + Math.floor((sliceFrames * w) / workers);
        const endF = sliceStartF + Math.floor((sliceFrames * (w + 1)) / workers);
        if (endF <= startF) continue;
        const chunkMp4 = path.join(chunksDir, `chunk_${w}.mp4`);
        chunkFiles.push(chunkMp4);
        jobs.push(renderChunk({ chromeBin, sceneUrl, id: w, startF, endF, fps, width, height, crf, preset, outMp4: chunkMp4, onFrame }));
      }

      console.log(
        `Starting ${jobs.length}-worker render for frames [${sliceStartF}, ${sliceEndF}) (${sliceFrames}/${totalFrames} frames, ${width}x${height} @ ${fps}fps)...`
      );
      await Promise.all(jobs);

      const concatTxt = path.join(chunksDir, "concat.txt");
      fs.writeFileSync(concatTxt, chunkFiles.map((f) => `file '${f}'`).join("\n") + "\n", "utf8");

      const muxArgs = ["-y", "-hide_banner", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", concatTxt];
      if (args.audio && !isPartialSlice) {
        const audioPath = path.resolve(args.audio);
        if (!fs.existsSync(audioPath)) {
          throw new Error(`Audio file not found: ${audioPath}`);
        }
        muxArgs.push("-i", audioPath, "-c:a", "aac", "-b:a", "192k", "-t", duration.toFixed(4));
      }
      muxArgs.push("-c:v", "copy", "-movflags", "+faststart", outMp4);

      console.log(`Concatenating ${chunkFiles.length} sub-chunks -> ${outMp4}...`);
      await runProcess("ffmpeg", muxArgs);

      const totalSec = ((Date.now() - tStart) / 1000).toFixed(1);
      console.log(`Done in ${totalSec}s (${sliceFrames} frames -> ${outMp4})`);
    }
  } finally {
    server.close();
    try {
      fs.rmSync(chunksDir, { recursive: true, force: true });
    } catch {}
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

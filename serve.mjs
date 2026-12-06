/**
 * 开发用静态服务器 + 曲库桥接。
 * 生产环境由 Tauri 的 Rust 端提供同名能力，前端代码无需改动。
 *
 *   node serve.mjs [--port 4310] [--music "D:\SomeFolder"]
 */
import http from "node:http";
import { createReadStream } from "node:fs";
import { stat, readdir } from "node:fs/promises";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(new URL(".", import.meta.url)));
const APP_DIR = join(ROOT, "app");

const argv = process.argv.slice(2);
const getArg = (name, fallback) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};
const PORT = Number(getArg("port", "4310"));
const MUSIC_DIR = getArg("music", "");

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".flac": "audio/flac",
  ".ogg": "audio/ogg",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".woff2": "font/woff2",
};
const AUDIO_EXT = new Set([".wav", ".mp3", ".flac", ".ogg", ".m4a", ".aac", ".opus"]);

async function walk(dir, out = [], depth = 0) {
  if (depth > 6) return out;
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    if (e.name.startsWith(".")) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) await walk(p, out, depth + 1);
    else if (AUDIO_EXT.has(extname(e.name).toLowerCase())) out.push(p);
  }
  return out;
}

const DEMO_AUDIO = join(APP_DIR, "assets", "demo", "audio");
const DEMO_COVERS = join(APP_DIR, "assets", "demo", "covers");

function parseName(file) {
  const base = file.split(/[\\/]/).pop().replace(/\.[^.]+$/, "");
  const m = base.match(/^\s*(\d+)\s*[-.、_]\s*(.+)$/);
  let rest = m ? m[2] : base;
  const dash = rest.split(/\s+-\s+/);
  const artist = dash.length > 1 ? dash[0] : "Unknown Artist";
  const title = dash.length > 1 ? dash.slice(1).join(" - ") : rest;
  return { title, artist };
}

async function buildLibrary() {
  const sources = [];
  const demo = await walk(DEMO_AUDIO);
  demo.forEach((f, i) =>
    sources.push({
      file: f,
      cover: join(DEMO_COVERS, `${String(i + 1).padStart(2, "0")}.webp`),
      album: `Demo · ${Math.floor(i / 4) + 1}`,
    }),
  );
  if (MUSIC_DIR) {
    const user = await walk(MUSIC_DIR);
    user.forEach((f) => sources.push({ file: f, cover: null, album: "本地曲库" }));
  }
  return sources.map((s, i) => {
    const meta = parseName(s.file);
    const rel = s.file.startsWith(APP_DIR)
      ? "/" + s.file.slice(APP_DIR.length + 1).split(sep).join("/")
      : null;
    return {
      id: `t${i}`,
      title: meta.title || `Track ${i + 1}`,
      artist: meta.artist,
      album: s.album,
      cover: s.cover && s.cover.startsWith(APP_DIR)
        ? "/" + s.cover.slice(APP_DIR.length + 1).split(sep).join("/")
        : null,
      src: rel ?? `/media?path=${encodeURIComponent(s.file)}`,
      duration: null,
    };
  });
}

function send(res, code, body, headers = {}) {
  res.writeHead(code, { "Cache-Control": "no-store", ...headers });
  res.end(body);
}

http
  .createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const path = decodeURIComponent(url.pathname);

    if (path === "/api/tracks") {
      try {
        const items = await buildLibrary();
        return send(res, 200, JSON.stringify({ items }), { "Content-Type": MIME[".json"] });
      } catch (err) {
        return send(res, 500, JSON.stringify({ error: String(err) }), { "Content-Type": MIME[".json"] });
      }
    }

    if (path === "/media") {
      const file = url.searchParams.get("path");
      if (!file) return send(res, 400, "missing path");
      // 只允许读取 --music 目录内的文件，避免变成任意文件读取服务
      if (!MUSIC_DIR) return send(res, 403, "no music dir");
      const abs = resolve(file);
      const root = resolve(MUSIC_DIR);
      if (abs !== root && !abs.startsWith(root + sep)) return send(res, 403, "forbidden");
      return serveFile(res, req, abs);
    }

    const target = normalize(join(APP_DIR, path === "/" ? "index.html" : path));
    if (!target.startsWith(APP_DIR)) return send(res, 403, "forbidden");
    return serveFile(res, req, target);
  })
  .listen(PORT, "127.0.0.1", () => {
    console.log(`StefMusic dev → http://127.0.0.1:${PORT}`);
    if (MUSIC_DIR) console.log(`music dir: ${MUSIC_DIR}`);
  });

async function serveFile(res, req, file) {
  let info;
  try {
    info = await stat(file);
    if (info.isDirectory()) return send(res, 404, "not found");
  } catch {
    return send(res, 404, "not found");
  }
  const ext = extname(file).toLowerCase();
  const type = MIME[ext] || "application/octet-stream";
  const range = req.headers.range;

  if (range && AUDIO_EXT.has(ext)) {
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    let start = m && m[1] ? Number(m[1]) : 0;
    let end = m && m[2] ? Number(m[2]) : info.size - 1;
    if (Number.isNaN(start) || Number.isNaN(end) || start > end) {
      return send(res, 416, "", { "Content-Range": `bytes */${info.size}` });
    }
    end = Math.min(end, info.size - 1);
    res.writeHead(206, {
      "Content-Type": type,
      "Content-Length": end - start + 1,
      "Content-Range": `bytes ${start}-${end}/${info.size}`,
      "Accept-Ranges": "bytes",
      "Cache-Control": "no-store",
    });
    createReadStream(file, { start, end }).pipe(res);
    return;
  }

  res.writeHead(200, {
    "Content-Type": type,
    "Content-Length": info.size,
    "Accept-Ranges": "bytes",
    "Cache-Control": "no-store",
  });
  createReadStream(file).pipe(res);
}

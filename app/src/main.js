import { icons, mountIcons } from "./icons.js";
import { bridge, isDesktop } from "./bridge.js";
import { getLyrics, lyricIndexAt, parseLyricText } from "./lyrics.js";
import * as eq from "./eq.js";
import { createPlayer } from "./player.js";
import { nextAlbumIndex, normalizeAlbumScope } from "./queue.js";
import { LANG_KEY, getInitialLang, translateString } from "./i18n.js";

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const fmt = (s) => {
  if (!Number.isFinite(s) || s < 0) s = 0;
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${String(sec).padStart(2, "0")}`;
};

/* ---------------- 状态 ---------------- */
const S = {
  tracks: [],
  albums: [],
  album: 0,
  index: -1,
  playingAlbum: -1,
  playing: false,
  volume: 0.7,
  repeat: false,
  repeatMode: "one",
  shuffle: false,
  lyrics: false,
  lyricLines: [],
  lyricEls: [],
  lyricActive: -2,
  lyricToken: 0,
  coverToken: 0,
  onlineLyrics: "off",
  onlineCover: "fallback",
  lyricSource: "auto",
  customLyricSources: [],
  seeking: false,
  albumMode: "next",
  albumScope: "cabinet",
  statsRange: "week",
  boards: [],
  colors: [],
  stats: null,
  ornaments: [],
  shuffleScope: "board",
  folded: [],
  synth: 0,
  scratch: true,
  simpleCover: false,
  fade: true,
  albumBg: false,
  showCabNames: true,
  dotColors: { title: "", time: "" },
  skin: "dark",
  accent: "#ff5a69",
  minePage: "stats",
  board: 0,
  pendingSeek: null,
  armDragging: false,
  liked: new Set(),
  armDown: false,
  sleeveEls: [],
  scrubAngle: 0,
  history: [],
  historyAt: -1,
  navActive: false,
  navSide: "albums",
  navTrack: -1,
  navTimer: null,
  organize: false,
  orgSel: [],
  orgAnchor: null,
  hiddenAlbums: new Set(),
  searchOpen: false,
  searchPool: [],
  searchResults: [],
  searchIndex: 0,
  searchLimit: 250,
  searchCloseTimer: null,
  lang: getInitialLang(),
  gpuAccel: true,
};

const stage = $("#stage");
document.addEventListener("visibilitychange", () => {
  document.body.classList.toggle("is-window-hidden", document.hidden);
});

/* ---------------- Interface language ---------------- */
const I18N_SKIP = [
  ".dotdisplay",
  ".sleeves",
  ".sleeve-caption",
  ".track-list",
  ".cab-shelf-items",
  ".search-results",
  ".lyrics-fan",
  ".label",
  ".support-author-info b",
  "script",
  "style",
  "textarea",
].join(",");
const i18nTextOrig = new WeakMap();
const i18nAttrOrig = new WeakMap();
const i18nTextNodes = [];
const i18nAttrEls = [];

function i18nSkipped(node) {
  const el = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
  return !!el?.closest?.(I18N_SKIP);
}

function translateTextNode(node) {
  if (!node || node.nodeType !== Node.TEXT_NODE) return;
  const before = node.nodeValue;
  if (!before || !before.trim()) return;
  const directDot = node.parentElement?.id === "ddTitle";
  if (!directDot && i18nSkipped(node)) return;
  let after = translateString(before);
  if (after === before && directDot && before.trim() === "未播放") after = before.replace("未播放", "Not playing");
  const option = node.parentElement?.closest?.("option");
  const select = option?.closest?.("select");
  if (select && ["mineOnlineLyrics", "mineTop"].includes(select.id) && before.trim() === "关闭") {
    after = before.replace("关闭", "Off");
  }
  if (after === before) return;
  if (!i18nTextOrig.has(node)) i18nTextNodes.push(node);
  i18nTextOrig.set(node, before);
  node.nodeValue = after;
}

function translateElementAttrs(el) {
  if (!el || el.nodeType !== Node.ELEMENT_NODE || i18nSkipped(el)) return;
  const attrs = ["title", "placeholder", "aria-label"];
  let saved = i18nAttrOrig.get(el);
  for (const attr of attrs) {
    const before = el.getAttribute(attr);
    if (!before) continue;
    const after = translateString(before);
    if (after === before) continue;
    if (!saved) {
      saved = {};
      i18nAttrOrig.set(el, saved);
      i18nAttrEls.push(el);
    }
    if (!(attr in saved)) saved[attr] = before;
    el.setAttribute(attr, after);
  }
}

function translateDom(root = document.body) {
  if (!root) return;
  translateElementAttrs(root);
  if (root.nodeType === Node.TEXT_NODE) {
    translateTextNode(root);
    return;
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let node = walker.nextNode();
  while (node) {
    if (node.nodeType === Node.TEXT_NODE) translateTextNode(node);
    else translateElementAttrs(node);
    node = walker.nextNode();
  }
}

function restoreLanguage() {
  for (const node of i18nTextNodes) {
    if (!node?.isConnected) continue;
    const original = i18nTextOrig.get(node);
    if (original != null) node.nodeValue = original;
  }
  for (const el of i18nAttrEls) {
    if (!el?.isConnected) continue;
    const saved = i18nAttrOrig.get(el);
    if (!saved) continue;
    for (const [attr, value] of Object.entries(saved)) el.setAttribute(attr, value);
  }
}

function setLanguage(lang, { silent = false } = {}) {
  S.lang = lang === "en" ? "en" : "zh";
  try {
    localStorage.setItem(LANG_KEY, S.lang);
  } catch {}
  document.documentElement.lang = S.lang === "en" ? "en" : "zh-CN";
  const sel = $("#mineLang");
  if (sel) sel.value = S.lang;
  if (S.lang === "en") translateDom(document.body);
  else restoreLanguage();
  updateGpuAccelButton();
  if (!silent) toast(S.lang === "en" ? "Language: English" : "语言：简体中文");
}

function updateGpuAccelButton() {
  const b = $("#mineGpuAccel");
  if (!b) return;
  b.textContent = S.gpuAccel ? "已开启" : "已关闭";
  b.classList.toggle("is-primary", !!S.gpuAccel);
  b.title = S.gpuAccel ? "GPU acceleration enabled" : "GPU acceleration disabled";
}

const i18nObserver = new MutationObserver((mutations) => {
  if (S.lang !== "en") return;
  for (const m of mutations) {
    if (m.type === "characterData") translateTextNode(m.target);
    else if (m.type === "childList") {
      for (const node of m.addedNodes) {
        if (node.nodeType === Node.ELEMENT_NODE || node.nodeType === Node.TEXT_NODE) translateDom(node);
      }
    }
  }
});
i18nObserver.observe(document.body, { subtree: true, childList: true, characterData: true });

const ARM_MIN = 12;   // 外圈（唱针落在唱片外缘）
const ARM_MAX = 42;   // 内圈（唱针落在标签边缘）

/* ---------------- 舞台缩放 ---------------- */
function scaleFactor() {
  const r = stage.getBoundingClientRect();
  return r.width / 1200 || 1;
}

/* 全屏时 WebView 上报的窗口高度偶尔会比实际屏幕大，导致底部被裁。
 * 同时参考 visualViewport 与 screen，取最小可见区域来排版。 */
function viewportSize() {
  const doc = document.documentElement;
  const vv = window.visualViewport;
  let w = Math.min(window.innerWidth, doc.clientWidth || Infinity);
  let h = Math.min(window.innerHeight, doc.clientHeight || Infinity);
  if (vv) {
    w = Math.min(w, vv.width);
    h = Math.min(h, vv.height);
  }
  // 兜底：某些 WebView2 全屏会把窗口报得比实际屏幕大，导致底部被裁。
  // 只在尺寸明显超过屏幕时收紧，且忽略测试环境的小屏数据。
  const sw = window.screen?.width || 0;
  const sh = window.screen?.height || 0;
  if (document.body.classList.contains("is-fs")) {
    if (sw >= 1200 && w > sw * 1.02) w = sw;
    if (sh >= 800 && h > sh * 1.02) h = sh;
  }
  return { w, h };
}

function fitStage() {
  const { w, h } = viewportSize();
  // 全屏时四周留出一点冗余，让封面模糊底透出来
  const pad = document.body.classList.contains("is-fs") ? 0.92 : 1;
  const s = Math.min((w * pad) / 1200, (h * pad) / 868);
  const ox = (w - 1200 * s) / 2;
  const oy = (h - 868 * s) / 2;
  stage.style.transform = `translate(${ox}px, ${oy}px) scale(${s})`;
}
window.addEventListener("resize", fitStage);
window.visualViewport?.addEventListener("resize", fitStage);

/* ---------------- 沉浸全屏 ----------------
 * 页面全屏 + 四周留白 + 所有专辑封面拼贴成高斯模糊底。
 * 封面不足 12 张时用内置演示封面补足。 */
const FS_W = 720;
const FS_H = 405;

const demoCovers = () =>
  Array.from({ length: 12 }, (_, i) =>
    new URL(`../assets/demo/covers/${String(i + 1).padStart(2, "0")}.webp`, import.meta.url).href,
  );

function loadCover(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = coverThumb(src, 512);
  });
}

async function renderFsBackdrop() {
  const canvas = $("#fsBackdrop");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  canvas.width = FS_W;
  canvas.height = FS_H;

  const demo = demoCovers();
  const user = [...new Set(S.albums.map((a) => a.cover).filter(Boolean))];
  let pool = [...user];
  // 用户的专辑封面不够，就补内置封面
  for (let i = 0; pool.length < 12; i++) pool.push(demo[i % demo.length]);
  if (pool.length > 24) {
    pool = Array.from({ length: 24 }, (_, i) => pool[Math.floor((i * pool.length) / 24)]);
  }

  const imgs = (await Promise.all(pool.map(loadCover))).filter(Boolean);
  const off = document.createElement("canvas");
  off.width = FS_W;
  off.height = FS_H;
  const o = off.getContext("2d");
  o.fillStyle = "#0b0b0e";
  o.fillRect(0, 0, FS_W, FS_H);

  const cols = 6;
  const rows = 4;
  const tw = FS_W / cols;
  const th = FS_H / rows;
  if (imgs.length) {
    for (let i = 0; i < cols * rows; i++) {
      const img = imgs[i % imgs.length];
      const c = i % cols;
      const r = Math.floor(i / cols);
      const scale = Math.max(tw / img.width, th / img.height) * 1.15;
      const dw = img.width * scale;
      const dh = img.height * scale;
      o.drawImage(img, c * tw + (tw - dw) / 2, r * th + (th - dh) / 2, dw, dh);
    }
  } else {
    const g = o.createLinearGradient(0, 0, FS_W, FS_H);
    g.addColorStop(0, "#2a1b2f");
    g.addColorStop(1, "#0a1016");
    o.fillStyle = g;
    o.fillRect(0, 0, FS_W, FS_H);
  }

  o.fillStyle = "rgba(6, 7, 10, 0.18)";
  o.fillRect(0, 0, FS_W, FS_H);

  // 先拼贴，再一次性高斯模糊（只算一次，不做实时 filter）
  ctx.fillStyle = "#08080a";
  ctx.fillRect(0, 0, FS_W, FS_H);
  ctx.filter = "blur(10px) saturate(1.3) brightness(1.02)";
  ctx.drawImage(off, 0, 0);
  ctx.filter = "none";

  const shade = ctx.createLinearGradient(0, 0, 0, FS_H);
  shade.addColorStop(0, "rgba(0, 0, 0, 0.08)");
  shade.addColorStop(0.55, "rgba(0, 0, 0, 0.14)");
  shade.addColorStop(1, "rgba(0, 0, 0, 0.46)");
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, FS_W, FS_H);

  const sheen = ctx.createLinearGradient(0, 0, FS_W, FS_H);
  sheen.addColorStop(0, "rgba(255, 255, 255, 0.05)");
  sheen.addColorStop(0.45, "rgba(255, 255, 255, 0)");
  sheen.addColorStop(1, "rgba(255, 255, 255, 0.025)");
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, FS_W, FS_H);
}

function setFsMode(on) {
  document.body.classList.toggle("is-fs", on);
  if (on) renderFsBackdrop();
  requestAnimationFrame(fitStage);
  // WebView2 的全屏尺寸要晚一两帧才稳定
  setTimeout(fitStage, 120);
  setTimeout(fitStage, 420);
}

async function toggleFullscreen() {
  const on = !document.body.classList.contains("is-fs");
  if (isDesktop) {
    // 桌面端用原生窗口全屏：由系统给出准确的显示器尺寸，
    // 避免 WebView2 的页面全屏把窗口撑到屏幕之外（底部被裁）。
    await bridge.setFullscreen(on);
    setFsMode(on);
    return;
  }
  if (on) {
    try {
      await document.documentElement.requestFullscreen?.();
    } catch {}
    setFsMode(true);
  } else {
    try {
      await document.exitFullscreen?.();
    } catch {}
    setFsMode(false);
  }
}

document.addEventListener("fullscreenchange", () => {
  // 浏览器调试时用 Fullscreen API；桌面端由原生窗口全屏接管
  if (isDesktop) return;
  const on = !!document.fullscreenElement;
  if (on !== document.body.classList.contains("is-fs")) setFsMode(on);
});

/* ---------------- 音频 ---------------- */
const audio = createPlayer();
audio.volume = S.volume;

/* ---------------- 上次播放记忆 ---------------- */
const LAST_PLAY_KEY = "stef.lastPlay";
let lastPlaySaved = 0;

function saveLastPlay() {
  const t = S.tracks[S.index];
  if (!t) return;
  const album = S.albums[S.playingAlbum >= 0 ? S.playingAlbum : S.album];
  try {
    localStorage.setItem(
      LAST_PLAY_KEY,
      JSON.stringify({
        id: t.id,
        src: t.src,
        title: t.title,
        album: album ? album.name : "",
        pos: Number(audio.currentTime) || 0,
        dur: Number(audio.duration) || Number(t.duration) || 0,
        volume: S.volume,
      }),
    );
  } catch {}
  lastPlaySaved = Date.now();
}

function restoreLastPlay() {
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem(LAST_PLAY_KEY) || "null");
  } catch {}
  if (!saved) return false;

  let ai = -1;
  if (saved.album) {
    ai = S.albums.findIndex(
      (a) => a.name === saved.album && a.tracks.some((i) => S.tracks[i]?.id === saved.id),
    );
  }
  if (ai < 0) ai = S.albums.findIndex((a) => a.tracks.some((i) => S.tracks[i]?.id === saved.id));

  let idx = -1;
  if (ai >= 0) idx = S.albums[ai].tracks.find((i) => S.tracks[i]?.id === saved.id);
  if (idx == null || idx < 0) {
    idx = S.tracks.findIndex((t) => t.id === saved.id || (saved.src && t.src === saved.src));
  }
  if (idx < 0) return false;
  if (ai < 0) ai = S.albums.findIndex((a) => a.tracks.includes(idx));

  S.index = idx;
  S.album = Math.max(0, ai);
  S.playingAlbum = ai;
  S.playing = false;
  S.armDown = true;

  const bi = S.boards.findIndex((b) => b.albums.includes(S.albums[S.album]?.name));
  if (bi >= 0) S.board = bi;

  const t = S.tracks[idx];
  audio.src = t.src;
  const pos = Math.max(0, Number(saved.pos) || 0);
  if (pos > 0) {
    try {
      audio.currentTime = pos;
    } catch {}
    S.pendingSeek = null;
  }
  const dur = Number(t.duration) || Number(saved.dur) || 0;
  if (dur > 0) applyProgress(Math.min(1, pos / dur));
  if (saved.volume != null) {
    S.volume = Math.max(0, Math.min(1, Number(saved.volume) || 0));
  }
  if (pos > 0) {
    const onMeta = () => {
      audio.removeEventListener("loadedmetadata", onMeta);
      if (S.tracks[S.index] !== t) return;
      try { audio.currentTime = pos; } catch {}
    };
    audio.addEventListener("loadedmetadata", onMeta);
  }

  renderNowPlaying();
  renderPlayState();
  loadLyrics(t);
  // 主界面不创建播放列表 DOM；打开列表时再构建
  // 原生 <audio> 的 metadata 可能晚到，再补一次定位
  if (pos > 0) setTimeout(() => { try { audio.currentTime = pos; } catch {} }, 350);
  return true;
}

audio.addEventListener("ended", () => step(1, true));
audio.addEventListener("loadedmetadata", () => {
  if (S.pendingSeek != null) seekTo(S.pendingSeek);
});
audio.addEventListener("durationchange", () => {
  const t = S.tracks[S.index];
  if (t && Number.isFinite(audio.duration)) t.duration = audio.duration;
  if (stage.classList.contains("list-open")) renderList();
});

/* ---------------- 唱片颜色 ----------------
 * 七种胶片；gradient 直接画在主唱盘和封套露出的唱片上。
 * 每套都带高光、暗部与一圈冷/暖反光，避免大面积纯色显得塑料。 */
const VINYL_COLORS = [
  {
    id: "noir",
    name: "夜幕黑",
    hex: "#141416",
    tint: "#0a0b0e",
    bg: "radial-gradient(circle at 48% 44%, #1a1b1e 0 30%, #101114 42%, #0c0c0e 62%, #09090b 84%, #0d0d10 96%, #060607 100%)",
    edge: "rgba(255,255,255,0.07)",
  },
  {
    id: "rouge",
    name: "胭脂红",
    hex: "#7a2433",
    tint: "#3a0d17",
    bg: "radial-gradient(circle at 30% 22%, rgba(255,220,225,0.20) 0%, rgba(255,220,225,0) 36%), radial-gradient(circle at 72% 84%, rgba(255,90,110,0.13) 0%, rgba(255,90,110,0) 54%), radial-gradient(circle at 50% 48%, #8f2b3d 0 10%, #671b2b 32%, #41101b 58%, #23060d 82%, #120207 100%)",
    edge: "rgba(255,120,140,0.28)",
  },
  {
    id: "abyss",
    name: "深海蓝",
    hex: "#1f3b63",
    tint: "#0d1b2d",
    bg: "radial-gradient(circle at 28% 20%, rgba(190,225,255,0.22) 0%, rgba(190,225,255,0) 36%), radial-gradient(circle at 74% 86%, rgba(80,150,255,0.14) 0%, rgba(80,150,255,0) 52%), radial-gradient(circle at 50% 48%, #2f5f96 0 10%, #1d4270 34%, #112947 62%, #081528 86%, #040b15 100%)",
    edge: "rgba(120,180,255,0.26)",
  },
  {
    id: "lagoon",
    name: "深潭绿",
    hex: "#1f5a52",
    tint: "#0a211f",
    bg: "radial-gradient(circle at 30% 20%, rgba(200,255,240,0.20) 0%, rgba(200,255,240,0) 36%), radial-gradient(circle at 72% 84%, rgba(80,255,210,0.12) 0%, rgba(80,255,210,0) 52%), radial-gradient(circle at 50% 48%, #33796d 0 10%, #1e554c 34%, #103730 62%, #061c19 86%, #020c0b 100%)",
    edge: "rgba(120,255,220,0.24)",
  },
  {
    id: "lake",
    name: "湖水绿",
    hex: "#5fdbc8",
    tint: "#0e5a55",
    bg: "repeating-radial-gradient(circle at 50% 50%, rgba(8,48,46,0.10) 0 1px, rgba(0,0,0,0) 1px 5px), radial-gradient(circle at 30% 18%, rgba(255,255,255,0.55) 0%, rgba(255,255,255,0) 40%), radial-gradient(circle at 72% 84%, rgba(120,255,235,0.28) 0%, rgba(120,255,235,0) 55%), radial-gradient(circle at 50% 50%, #9af2e2 0 9%, #5fdbc8 30%, #35c2b2 58%, #189b91 84%, #0c6a66 100%)",
    edge: "rgba(190,255,245,0.42)",
  },
  {
    id: "coral",
    name: "珊瑚红",
    hex: "#ff7d92",
    tint: "#6b1d2a",
    bg: "repeating-radial-gradient(circle at 50% 50%, rgba(70,10,24,0.10) 0 1px, rgba(0,0,0,0) 1px 5px), radial-gradient(circle at 30% 18%, rgba(255,255,255,0.55) 0%, rgba(255,255,255,0) 40%), radial-gradient(circle at 72% 84%, rgba(255,185,195,0.30) 0%, rgba(255,185,195,0) 55%), radial-gradient(circle at 50% 50%, #ffc2ca 0 9%, #ff7d92 30%, #f24e6c 58%, #c92b4b 84%, #8a1733 100%)",
    edge: "rgba(255,200,210,0.42)",
  },
  {
    id: "sky",
    name: "晴空蓝",
    hex: "#43a1f2",
    tint: "#1c4a7a",
    bg: "repeating-radial-gradient(circle at 50% 50%, rgba(8,25,60,0.10) 0 1px, rgba(0,0,0,0) 1px 5px), radial-gradient(circle at 30% 18%, rgba(255,255,255,0.58) 0%, rgba(255,255,255,0) 42%), radial-gradient(circle at 72% 84%, rgba(150,220,255,0.30) 0%, rgba(150,220,255,0) 55%), radial-gradient(circle at 50% 50%, #b9e6ff 0 9%, #7cc8ff 30%, #43a1f2 58%, #2375cf 84%, #124e94 100%)",
    edge: "rgba(190,230,255,0.42)",
  },
  {
    id: "amber",
    name: "琥珀黄",
    hex: "#f5c93f",
    tint: "#6b5315",
    bg: "repeating-radial-gradient(circle at 50% 50%, rgba(60,42,6,0.10) 0 1px, rgba(0,0,0,0) 1px 5px), radial-gradient(circle at 30% 18%, rgba(255,255,255,0.62) 0%, rgba(255,255,255,0) 42%), radial-gradient(circle at 72% 84%, rgba(255,240,170,0.30) 0%, rgba(255,240,170,0) 55%), radial-gradient(circle at 50% 50%, #fff4c2 0 9%, #ffe483 28%, #f5c93f 56%, #d6a01e 82%, #9a6c10 100%)",
    edge: "rgba(255,235,160,0.45)",
  },
  {
    id: "pearl",
    name: "月白",
    hex: "#ddd8cb",
    tint: "#8f8a7d",
    bg: "repeating-radial-gradient(circle at 50% 50%, rgba(90,86,76,0.10) 0 1px, rgba(90,86,76,0) 1px 7px), radial-gradient(circle at 30% 18%, rgba(255,255,255,0.95) 0%, rgba(255,255,255,0) 40%), radial-gradient(circle at 50% 50%, #f3f0e8 0 10%, #ded9cc 34%, #bdb6a7 62%, #928b7d 86%, #6d675c 100%)",
    edge: "rgba(255,252,240,0.45)",
  },
  {
    id: "champagne",
    name: "香槟金",
    hex: "#8a6a3c",
    tint: "#3a2a12",
    bg: "repeating-radial-gradient(circle at 50% 50%, rgba(255,240,200,0.07) 0 1px, rgba(0,0,0,0) 1px 6px), radial-gradient(circle at 28% 18%, rgba(255,246,210,0.45) 0%, rgba(255,246,210,0) 38%), radial-gradient(circle at 50% 48%, #e6c27a 0 9%, #c39a50 30%, #8d672c 58%, #553b15 82%, #2a1d09 100%)",
    edge: "rgba(255,220,150,0.35)",
  },
  {
    id: "frost",
    name: "霜银",
    hex: "#8d949c",
    tint: "#33383f",
    bg: "repeating-radial-gradient(circle at 50% 50%, rgba(255,255,255,0.08) 0 1px, rgba(0,0,0,0) 1px 6px), radial-gradient(circle at 30% 20%, rgba(255,255,255,0.75) 0%, rgba(255,255,255,0) 42%), radial-gradient(circle at 50% 48%, #e7ebef 0 8%, #c2c8cf 28%, #929aa3 56%, #5f676f 80%, #343a40 100%)",
    edge: "rgba(230,238,245,0.35)",
  },
];

// 旧版本只存过这三组 hex，做个迁移
const LEGACY_VINYL = {
  "#2b3a55": "abyss",
  "#4a2b3a": "rouge",
  "#2f4038": "lagoon",
  blue: "abyss",
  wine: "rouge",
  pine: "lagoon",
};

function customVinyl(color) {
  let hex = String(color || "").replace(/^custom:/, "").toLowerCase();
  if (!/^#[0-9a-f]{6}$/.test(hex)) hex = "#8a8f97";
  const [r, g, b] = hexToRgb(hex);
  const light = `rgb(${Math.round(r + (255 - r) * 0.4)}, ${Math.round(g + (255 - g) * 0.4)}, ${Math.round(b + (255 - b) * 0.4)})`;
  const dark = `rgb(${Math.round(r * 0.28)}, ${Math.round(g * 0.28)}, ${Math.round(b * 0.28)})`;
  return {
    id: `custom:${hex}`,
    name: "自定义",
    hex,
    tint: dark,
    edge: `rgba(${Math.min(255, r + 80)}, ${Math.min(255, g + 80)}, ${Math.min(255, b + 80)}, 0.4)`,
    bg:
      `repeating-radial-gradient(circle at 50% 50%, rgba(255,255,255,0.06) 0 1px, rgba(0,0,0,0) 1px 5px),` +
      `radial-gradient(circle at 30% 20%, rgba(255,255,255,0.42), rgba(255,255,255,0) 42%),` +
      `radial-gradient(circle at 50% 50%, ${light} 0 12%, ${hex} 44%, ${dark} 100%)`,
  };
}

function normalizeVinyl(color) {
  if (!color) return "noir";
  const s = String(color).trim();
  if (/^custom:#[0-9a-f]{6}$/i.test(s)) return `custom:${s.slice(7).toLowerCase()}`;
  if (VINYL_COLORS.some((c) => c.id === s)) return s;
  const low = s.toLowerCase();
  if (LEGACY_VINYL[low]) return LEGACY_VINYL[low];
  const byHex = VINYL_COLORS.find((c) => c.hex.toLowerCase() === low);
  if (byHex) return byHex.id;
  if (/^#[0-9a-f]{6}$/i.test(low)) return `custom:${low}`;
  return "noir";
}

function vinylById(color) {
  const id = normalizeVinyl(color);
  if (id.startsWith("custom:")) return customVinyl(id);
  return VINYL_COLORS.find((c) => c.id === id) || VINYL_COLORS[0];
}

function paintVinyl(el, color) {
  if (!el) return;
  const v = vinylById(color);
  el.style.background = v.bg;
  el.dataset.vinyl = v.id;
  if (el.id === "vinyl") {
    el.style.boxShadow = `inset 0 0 0 1px ${v.edge}, inset 0 24px 70px rgba(0,0,0,0.28)`;
  } else {
    el.style.boxShadow = `0 16px 40px rgba(0,0,0,0.55), inset 0 0 0 1px ${v.edge}`;
  }
}

/* ---------------- 简化唱片封面 ----------------
 * 取封面主色做渐变，在外圈排一圈专辑名 / 艺人文字，替代唱片中央的封面图。 */
const coverColorCache = new Map();

function dominantColor(src) {
  if (!src) return Promise.resolve(null);
  if (coverColorCache.has(src)) return Promise.resolve(coverColorCache.get(src));
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const c = document.createElement("canvas");
        c.width = 18;
        c.height = 18;
        const ctx = c.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, 18, 18);
        const data = ctx.getImageData(0, 0, 18, 18).data;
        const buckets = new Map();
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const lum = (max + min) / 510;
          const sat = (max - min) / 255;
          if (lum < 0.08 || lum > 0.94) continue;
          const key = `${r >> 4},${g >> 4},${b >> 4}`;
          const e = buckets.get(key) || { n: 0, r: 0, g: 0, b: 0, sat: 0 };
          e.n += 1;
          e.r += r;
          e.g += g;
          e.b += b;
          e.sat += sat;
          buckets.set(key, e);
        }
        let best = null;
        buckets.forEach((e) => {
          const score =
            e.n *
            (0.35 + e.sat / e.n) *
            (1 - Math.abs((e.r + e.g + e.b) / (3 * 255) - 0.5) * 0.4);
          if (!best || score > best.score) {
            best = {
              score,
              r: Math.round(e.r / e.n),
              g: Math.round(e.g / e.n),
              b: Math.round(e.b / e.n),
            };
          }
        });
        if (!best) {
          resolve(null);
          return;
        }
        const hex =
          "#" +
          [best.r, best.g, best.b]
            .map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, "0"))
            .join("");
        coverColorCache.set(src, hex);
        if (coverColorCache.size > 256) {
          const oldest = coverColorCache.keys().next().value;
          if (oldest) coverColorCache.delete(oldest);
        }
        resolve(hex);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function labelArtSvg(name, artist) {
  const ring = escapeHtml(`${name || ""} · ${artist || ""} · `.repeat(2).slice(0, 84));
  return `<svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs><path id="labelRing" d="M50,50 m-38,0 a38,38 0 1,1 76,0 a38,38 0 1,1 -76,0"/></defs>
    <text font-family="Segoe UI, sans-serif" font-size="3" letter-spacing="0.4" fill="rgba(255,255,255,0.9)"
      stroke="rgba(0,0,0,0.35)" stroke-width="0.12">
      <textPath href="#labelRing" textLength="236" lengthAdjust="spacingAndGlyphs">${ring}</textPath>
    </text>
  </svg>`;
}

function renderLabelArt(album, cover) {
  const art = $("#labelArt");
  const label = $("#label");
  if (!art || !label) return;
  if (!S.simpleCover) {
    label.classList.remove("is-simple");
    art.innerHTML = "";
    art.removeAttribute("style");
    return;
  }
  label.classList.add("is-simple");

  const fallback = vinylById(album && album.color).hex || S.accent;
  const name = (album && album.name) || (S.tracks[S.index] && S.tracks[S.index].title) || "StefMusic";
  const artist = (album && album.artist) || (S.tracks[S.index] && S.tracks[S.index].artist) || "";
  const paint = (base) => {
    const [r, g, b] = hexToRgb(base);
    const light = `rgb(${Math.round(r + (255 - r) * 0.38)}, ${Math.round(g + (255 - g) * 0.38)}, ${Math.round(b + (255 - b) * 0.38)})`;
    const dark = `rgb(${Math.round(r * 0.3)}, ${Math.round(g * 0.3)}, ${Math.round(b * 0.3)})`;
    art.style.background =
      `repeating-radial-gradient(circle at 50% 50%, rgba(255,255,255,0.07) 0 1px, rgba(0,0,0,0) 1px 4px),` +
      `radial-gradient(circle at 31% 23%, rgba(255,255,255,0.5), rgba(255,255,255,0) 44%),` +
      `radial-gradient(circle at 50% 50%, ${light} 0 16%, ${base} 48%, ${dark} 100%)`;
    art.innerHTML = labelArtSvg(name, artist);
  };

  paint(fallback);
  if (cover) {
    const token = (renderLabelArt.token = (renderLabelArt.token || 0) + 1);
    dominantColor(cover).then((c) => {
      if (token !== renderLabelArt.token || !S.simpleCover) return;
      if (!label.classList.contains("is-simple")) return;
      paint(c || fallback);
    });
  }
}

/* ---------------- 渲染 ---------------- */
function applyRecordColor(color) {
  const v = vinylById(color);
  const tint = $("#labelTint");
  if (tint) {
    tint.style.background = v.tint;
    tint.style.opacity = v.id === "noir" ? "0" : "0.22";
  }
  paintVinyl($("#vinyl"), v.id);
}


function applyCoverBox(img, src) {
  if (!img || img.tagName !== "IMG") return;
  img.style.objectFit = "contain";
  img.dataset.coverSrc = src || "";
  if (!src) {
    img.style.backgroundColor = "";
    return;
  }
  img.style.backgroundColor = "#1d1f24";
  const colorSrc = coverThumb(src, 96);
  dominantColor(colorSrc).then((color) => {
    if (color && img.dataset.coverSrc === src) img.style.backgroundColor = color;
  });
}

function coverThumb(src, size) {
  if (!src) return "";
  if (!/^https?:\/\/stefmedia\.|^stefmedia:\/\//.test(src)) return src;
  return `${src}${src.includes("?") ? "&" : "?"}w=${size}`;
}

const coverObserver = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    const img = entry.target;
    const spec = img.dataset.lazyCover;
    if (!spec) continue;
    const cut = spec.lastIndexOf("|");
    const src = spec.slice(0, cut);
    const size = Number(spec.slice(cut + 1)) || 192;
    img.dataset.lazyCover = "";
    coverObserver.unobserve(img);
    loadCoverInto(img, src, size);
  }
}, { rootMargin: "320px 0px" });

function loadCoverInto(img, src, size) {
  if (!img || !src) return;
  const thumb = coverThumb(src, size);
  img.dataset.coverSrc = src;
  img.src = thumb;
  img.style.objectFit = "contain";
  img.style.backgroundColor = "#1d1f24";
  dominantColor(coverThumb(src, 96)).then((color) => {
    if (color && img.dataset.coverSrc === src) img.style.backgroundColor = color;
  });
}

function setCover(img, src, size = 192, lazy = true) {
  if (!img || img.tagName !== "IMG") return;
  img.style.objectFit = "contain";
  if (!src) {
    img.removeAttribute("src");
    img.style.backgroundColor = "";
    img.dataset.coverSrc = "";
    return;
  }
  if (lazy) {
    img.removeAttribute("src");
    img.dataset.lazyCover = `${src}|${size}`;
    img.dataset.coverSrc = src;
    img.style.backgroundColor = "#1d1f24";
    coverObserver.observe(img);
  } else {
    loadCoverInto(img, src, size);
  }
}

function clearCoverNodes(root) {
  if (!root) return;
  root.querySelectorAll("img").forEach((img) => {
    coverObserver.unobserve(img);
    img.removeAttribute("src");
  });
  root.innerHTML = "";
}

function renderNowPlaying() {
  const t = S.tracks[S.index];
  const discAlbum = S.albums[S.playingAlbum >= 0 ? S.playingAlbum : S.album];

  const label = $("#label");
  const img = $("#coverImg");
  // 唱片标签：优先歌曲自带封面，没有则用当前专辑封面
  const labelCover = (t && t.cover) || (discAlbum && discAlbum.cover) || "";
  if (labelCover) {
    setCover(img, labelCover, 384, false);
    label.classList.add("has-cover");
  } else {
    label.classList.remove("has-cover");
    img.removeAttribute("src");
    img.style.backgroundColor = "";
  }

  applyRecordColor(discAlbum && discAlbum.color);
  renderLabelArt(discAlbum, labelCover);
  $("#btnLike").classList.toggle("is-on", !!(t && S.liked.has(t.id)));
  updateDotDisplay();
  smtcPushMeta(t, discAlbum);
}

function renderPlayState() {
  $("#btnPlay .ico").innerHTML = S.playing ? icons.pause : icons.play;
  stage.classList.toggle("is-playing", S.playing);
  $("#tonearm").classList.toggle("arm-down", S.armDown);
  smtcPushPlaying();
}

/* ---------- 系统媒体控制（Windows SMTC） ----------
 * 把曲目信息、播放态、进度推给系统媒体 UI；真实 WinRT 调用在 Rust 侧（smtc.rs）。
 * 浏览器里 isDesktop 为假，全部空转。 */
let lastSmtcTimeline = 0;
function smtcPushMeta(t, album) {
  if (!isDesktop || !bridge.smtc) return;
  // 封面必须是磁盘上的真实文件路径：系统媒体 UI 读不了 stefmedia:// 协议 URL。
  // bridge 为本地曲目保留了 coverPath；老数据没有该字段时回退判断 cover 本身是否为本地路径。
  const raw = (t && (t.coverPath || t.cover)) || "";
  const cover = /^(?:[a-zA-Z]:[\\/]|\/)/.test(raw) ? raw : null;
  bridge.smtc.meta({
    title: (t && t.title) || "StefMusic",
    artist: (t && t.artist) || "",
    album: (album && album.name) || (t && t.album) || "",
    cover,
  });
}
function smtcPushPlaying() {
  if (!isDesktop || !bridge.smtc) return;
  bridge.smtc.playing(!!S.playing);
}
function smtcPushTimeline() {
  if (!isDesktop || !bridge.smtc) return;
  const t = S.tracks[S.index];
  const dur = Number(audio.duration) || Number(t && t.duration) || 0;
  bridge.smtc.timeline(Number(audio.currentTime) || 0, dur);
}

/* 唱片切换：旧唱片向下滑出渐隐，新唱片从上方滑入渐显 */
let recordSwapToken = 0;
function swapRecordVisual(update, dir = 1) {
  const platter = $("#platter");
  if (!platter || typeof platter.animate !== "function") {
    update();
    return;
  }
  const sign = dir < 0 ? -1 : 1;
  const token = ++recordSwapToken;
  platter.getAnimations().forEach((a) => a.cancel());
  platter.style.willChange = "transform, opacity";
  const out = platter.animate(
    [
      { transform: "translateY(0px)", opacity: 1 },
      { transform: `translateY(${sign * 76}px)`, opacity: 0 },
    ],
    { duration: 200, easing: "cubic-bezier(0.4, 0, 0.7, 0.45)", fill: "forwards" },
  );
  out.onfinish = () => {
    if (token !== recordSwapToken) return;
    update();
    const inn = platter.animate(
      [
        { transform: `translateY(${-sign * 76}px)`, opacity: 0 },
        { transform: "translateY(0px)", opacity: 1 },
      ],
      { duration: 300, easing: "cubic-bezier(0.16, 0.75, 0.3, 1)", fill: "both" },
    );
    inn.onfinish = () => {
      if (token !== recordSwapToken) return;
      out.cancel();
      inn.cancel();
      platter.style.willChange = "";
    };
  };
}

function rememberPlay(i, album) {
  if (i < 0) return;
  const last = S.history[S.historyAt];
  if (last && last.i === i && last.album === album) return;
  if (S.historyAt < S.history.length - 1) S.history = S.history.slice(0, S.historyAt + 1);
  S.history.push({ i, album });
  if (S.history.length > 200) S.history.shift();
  S.historyAt = S.history.length - 1;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

/* ---- 专辑 ---- */
/** 专辑内排序：优先碟号 / 音轨号；缺失的排最后，用扫描顺序兜底。 */
function sortAlbumTracks(indices, tracks) {
  const rank = (i) => {
    const t = tracks[i] || {};
    const disc = Number.isFinite(t.disc_no) && t.disc_no > 0 ? t.disc_no : 1;
    const no = Number.isFinite(t.track_no) && t.track_no > 0 ? t.track_no : Number.MAX_SAFE_INTEGER;
    return [disc, no];
  };
  return indices
    .map((i, pos) => ({ i, pos, r: rank(i) }))
    .sort((a, b) => a.r[0] - b.r[0] || a.r[1] - b.r[1] || a.pos - b.pos)
    .map((x) => x.i);
}

// 把曲库按专辑聚拢：专辑之间保持原有先后，专辑内按碟号 / 曲序排列。
// 修复同一文件夹里多张专辑交错、非随机切歌时在不同专辑间乱跳的问题。
// 分组键与专辑视图 buildAlbums 完全一致（纯专辑名；无专辑名的按歌名各自成组），
// 让“界面上是一张专辑”与“播放时是一段连续队列”始终对得上。
function reorderByAlbum(tracks) {
  const groups = new Map();
  for (const t of tracks) {
    const key = t.album && t.album !== "未知专辑" ? t.album : t.title;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(t);
  }
  const out = [];
  for (const g of groups.values()) {
    g.sort((a, b) => {
      const da = Number.isFinite(a.disc_no) && a.disc_no > 0 ? a.disc_no : 1;
      const db = Number.isFinite(b.disc_no) && b.disc_no > 0 ? b.disc_no : 1;
      const ta = Number.isFinite(a.track_no) && a.track_no > 0 ? a.track_no : Number.MAX_SAFE_INTEGER;
      const tb = Number.isFinite(b.track_no) && b.track_no > 0 ? b.track_no : Number.MAX_SAFE_INTEGER;
      return da - db || ta - tb;
    });
    out.push(...g);
  }
  return out;
}

function buildAlbums(tracks) {
  const map = new Map();
  tracks.forEach((t, i) => {
    const key = t.album && t.album !== "未知专辑" ? t.album : t.title;
    if (!map.has(key)) map.set(key, { name: key, cover: t.cover, artist: t.artist || "", tracks: [] });
    const a = map.get(key);
    a.tracks.push(i);
    if (!a.cover && t.cover) a.cover = t.cover;
    if (!a.artist && t.artist) a.artist = t.artist;
  });
  const out = [...map.values()];
  const demoCover = (n) =>
    new URL(`../assets/demo/covers/${String((n % 12) + 1).padStart(2, "0")}.webp`, import.meta.url).href;
  out.forEach((a, i) => {
    if (!a.cover) a.cover = demoCover(i);
    a.tracks = sortAlbumTracks(a.tracks, tracks);
  });
  return out;
}

function buildSleeves() {
  const box = $("#sleeves");
  clearCoverNodes(box);
  S.sleeveList = boardIndices(S.board);
  S.sleeveEls = S.sleeveList.map((i) => {
    const a = S.albums[i];
    const el = document.createElement("div");
    el.className = "sleeve";
    el.innerHTML = `
      <div class="sleeve-vinyl"></div>
      ${a.cover ? `<img class="sleeve-cover" alt="" draggable="false" decoding="async" />` : `<div class="sleeve-cover"></div>`}
      <div class="sleeve-shine"></div>`;
    setCover(el.querySelector(".sleeve-cover"), a.cover, 192, true);
    paintVinyl(el.querySelector(".sleeve-vinyl"), a.color);
    el.addEventListener("contextmenu", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      showCtxMenu(ev.clientX, ev.clientY, [
        {
          label: `删除「${a.name}」`,
          danger: true,
          run: () => {
            if (a.favorite) {
              toast("「我的喜欢」是固定专辑，不能删除");
              return;
            }
            if (!confirm(`从柜子中删除「${a.name}」？\n专辑里的曲目不会被删除。`)) return;
            detachAlbum(a.name);
            const left = boardIndices(S.board);
            if (!left.length) {
              toast("这张柜板已经没有专辑了");
              buildSleeves();
              updateSleeves();
              renderList();
              return;
            }
            S.album = left[0];
            saveBoards();
            buildSleeves();
            updateSleeves();
            renderList();
            renderNowPlaying();
          },
        },
      ]);
    });

    el.addEventListener("click", () => {
      if (S.album === i && !el.classList.contains("is-hidden")) {
        // 点最前面的封套：播放这张专辑
        playAt(a.tracks[0], { album: i });
        return;
      }
      S.album = i;
      updateSleeves();
      renderList();
      $("#albumName").textContent = a.name;
    });
    box.appendChild(el);
    return el;
  });
  updateSleeves();
}

let listBgFront = 0;
let listBgSrc = "";
function applyCabNameSetting() {
  document.body.classList.toggle("hide-cab-names", !S.showCabNames);
}

function applyListBackground() {
  const a = S.albums[S.album];
  const src = a && a.cover ? a.cover : "";
  document.body.classList.toggle("list-bg-on", !!(S.albumBg && src));
  const layers = [$("#listBgA"), $("#listBgB")];
  if (!S.albumBg || !src) {
    listBgSrc = "";
    layers.forEach((el) => el && el.classList.remove("is-on"));
    return;
  }
  if (src === listBgSrc) return;
  listBgSrc = src;
  const next = layers[listBgFront ^ 1];
  const prev = layers[listBgFront];
  if (!next) return;
  next.style.backgroundImage = `url("${coverThumb(src, 256)}")`;
  next.classList.add("is-on");
  if (prev) prev.classList.remove("is-on");
  listBgFront ^= 1;
}

/* 只改 --i，不重建 DOM，才能让 transition 连续 */
function updateSleeves() {
  const list = S.sleeveList && S.sleeveList.length ? S.sleeveList : boardIndices(S.board);  const n = list.length || 1;
  const playingAlbum =
    S.playingAlbum >= 0 ? S.playingAlbum : S.albums.findIndex((a) => a.tracks.includes(S.index));
  const cur = Math.max(0, list.indexOf(S.album));
  S.sleeveEls.forEach((el, i) => {
    const k = (i - cur + n) % n;
    const prev = Number(el.dataset.k || "0");
    el.dataset.k = String(k);
    el.style.setProperty("--i", Math.min(k, 5));
    if (k > 3) {
      // 统一用「向前向下 + 模糊」消失，回来时自然就是它的逆动画
      el.classList.add("is-hidden-front");
      el.classList.remove("is-hidden");
    } else {
      el.classList.remove("is-hidden", "is-hidden-front");
    }
    el.style.setProperty("--peek", list[i] === playingAlbum && S.armDown ? "60px" : "18px");
  });
  const a = S.albums[S.album];
  const nEl = $("#scName");
  const arEl = $("#scArtist");
  if (nEl) nEl.textContent = a ? a.name : "播放列表";
  if (arEl) arEl.textContent = a ? a.artist || `${a.tracks.length} 首` : "";
  buildRails();
  applyListBackground();
}

function renderList() {
  const ol = $("#trackList");
  if (!ol) return;
  ol.innerHTML = "";
  const album = S.albums[S.album];
  const indices = album ? album.tracks : S.tracks.map((_, i) => i);

  indices.forEach((gi, n) => {
    const t = S.tracks[gi];
    if (!t) return;
    const li = document.createElement("li");
    li.className = gi === S.index ? "is-current" : "";
    li.innerHTML = `
      <span class="tl-idx">${gi === S.index && S.playing
        ? `<span class="bars"><i></i><i></i><i></i></span>`
        : String(n + 1).padStart(2, "0")}</span>
      <span>
        <div class="tl-title"><span class="tl-t">${escapeHtml(t.title)}</span></div>
        <div class="tl-artist">${escapeHtml(t.artist)}</div>
      </span>
      <span class="tl-dur">${t.duration ? fmt(t.duration) : "--:--"}</span>`;
    li.addEventListener("click", () => playAt(gi, { fromList: true, album: S.album }));
    ol.appendChild(li);
  });
}

function scrollListTo(pos, behavior = "smooth") {
  const box = $("#trackList");
  const item = box && box.children[pos];
  if (!box || !item) return;
  const br = box.getBoundingClientRect();
  const ir = item.getBoundingClientRect();
  const top = box.scrollTop + (ir.top - br.top) - (br.height - ir.height) / 2;
  box.scrollTo({ top: Math.max(0, top), behavior });
}

function ensureVisible(box, item) {
  if (!box || !item) return;
  const br = box.getBoundingClientRect();
  const ir = item.getBoundingClientRect();
  if (ir.top < br.top) box.scrollTop += ir.top - br.top;
  else if (ir.bottom > br.bottom) box.scrollTop += ir.bottom - br.bottom;
}

/** 把列表滚动到正在播放的曲目（用专辑内位置，不是全局下标） */
function scrollToCurrent() {
  const album = S.albums[S.album];
  const pos = album ? album.tracks.indexOf(S.index) : -1;
  if (pos >= 0) scrollListTo(pos);
}

/* ---------------- 非主界面键盘选框 ---------------- */
function navHide() {
  S.navActive = false;
  S.navSide = "albums";
  S.navTrack = -1;
  stage.classList.remove("nav-on");
  clearTimeout(S.navTimer);
  S.navTimer = null;
  document.querySelectorAll(".is-nav-sel").forEach((el) => el.classList.remove("is-nav-sel"));
  const frame = $("#navFrame");
  if (frame) {
    frame.classList.remove("is-on");
    frame.style.opacity = "0";
  }
}

function ensureNavFrame() {
  let frame = $("#navFrame");
  if (!frame) {
    frame = document.createElement("div");
    frame.id = "navFrame";
    frame.className = "nav-frame";
    document.body.appendChild(frame);
  }
  return frame;
}

function navFrameTo(el) {
  const frame = ensureNavFrame();
  if (!el) {
    frame.classList.remove("is-on");
    frame.style.opacity = "0";
    return;
  }
  const r = el.getBoundingClientRect();
  const pad = 5;
  frame.style.width = `${r.width + pad * 2}px`;
  frame.style.height = `${r.height + pad * 2}px`;
  frame.style.transform = `translate(${r.left - pad}px, ${r.top - pad}px)`;
  frame.classList.add("is-on");
  frame.style.opacity = "1";
}

function navTimerStart() {
  clearTimeout(S.navTimer);
  S.navTimer = setTimeout(() => navHide(), 3200);
}

function navUpdate() {
  if (!S.navActive) return;
  if (!stage.classList.contains("list-open") && !stage.classList.contains("cabinet-open")) {
    navHide();
    return;
  }
  stage.classList.add("nav-on");
  document.querySelectorAll(".is-nav-sel").forEach((el) => el.classList.remove("is-nav-sel"));

  if (stage.classList.contains("cabinet-open")) {
    const a = S.albums[S.album];
    const target = [...document.querySelectorAll(".cab-sleeve")].find(
      (el) => Number(el.dataset.albumIndex) === S.album,
    ) || [...document.querySelectorAll(".cab-sleeve")].find(
      (el) => el.dataset.album === (a && a.name),
    );
    if (target) {
      target.classList.add("is-nav-sel");
      ensureVisible($("#cabShelves"), target);
      navFrameTo(target);
    } else {
      navFrameTo(null);
    }
    return;
  }

  if (S.navSide === "albums") {
    const list = S.sleeveList && S.sleeveList.length ? S.sleeveList : boardIndices(S.board);
    const k = list.indexOf(S.album);
    const el = k >= 0 ? S.sleeveEls[k] : null;
    if (el) {
      el.classList.add("is-nav-sel");
      navFrameTo(el.querySelector(".sleeve-cover"));
    } else {
      navFrameTo(null);
    }
    return;
  }

  const album = S.albums[S.album];
  if (!album) {
    navFrameTo(null);
    return;
  }
  const pos = album.tracks.indexOf(S.navTrack);
  if (pos < 0) {
    navFrameTo(null);
    return;
  }
  const li = $("#trackList")?.children[pos];
  if (li) {
    li.classList.add("is-nav-sel");
    ensureVisible($("#trackList"), li);
    navFrameTo(li);
  }
}

function navWake(side) {
  if (side) S.navSide = side;
  if (!S.albums.length) return;
  S.navActive = true;
  stage.classList.add("nav-on");
  navUpdate();
  navTimerStart();
}

function navAlbumSequence() {
  if (stage.classList.contains("cabinet-open")) {
    return S.boards.flatMap((_, bi) => boardIndices(bi));
  }
  return S.sleeveList && S.sleeveList.length ? S.sleeveList : boardIndices(S.board);
}

function navSelectAlbum(delta) {
  const seq = navAlbumSequence();
  if (!seq.length) return;
  let pos = seq.indexOf(S.album);
  if (pos < 0) pos = 0;
  pos = (pos + delta + seq.length) % seq.length;
  const ai = seq[pos];
  S.album = ai;
  const bi = S.boards.findIndex((b) => b.albums.includes(S.albums[ai].name));
  if (bi >= 0) {
    S.board = bi;
    const uid = S.boards[bi].uid || String(bi);
    const foldAt = S.folded.indexOf(uid);
    if (foldAt >= 0) {
      S.folded.splice(foldAt, 1);
      try { localStorage.setItem("stef.folded", JSON.stringify(S.folded)); } catch {}
    }
  }
  S.navTrack = -1;
  if (stage.classList.contains("cabinet-open")) {
    syncCabinetSelection();
  } else {
    $("#albumName").textContent = S.albums[ai]?.name ?? "播放列表";
    renderList();
    updateSleeves();
  }
  navWake("albums");
  // 封套有 0.55s 的堆叠过渡，等它落位后把选框移到新位置
  if (!stage.classList.contains("cabinet-open")) {
    const refresh = () => {
      if (S.navActive && S.navSide === "albums") navUpdate();
    };
    setTimeout(refresh, 260);
    setTimeout(refresh, 620);
  }
}

function cabinetNavMove(code) {
  const cards = [...document.querySelectorAll(".cab-sleeve")]
    .map((el) => ({
      el,
      ai: Number(el.dataset.albumIndex),
      r: el.getBoundingClientRect(),
    }))
    .filter((c) => Number.isFinite(c.ai) && c.r.width > 0 && c.r.height > 0);
  if (!cards.length) return;
  const cur = cards.find((c) => c.ai === S.album) || cards[0];
  const cx = cur.r.left + cur.r.width / 2;
  const cy = cur.r.top + cur.r.height / 2;
  const dir = { KeyW: "up", KeyS: "down", KeyA: "left", KeyD: "right" }[code];
  if (!dir) return;
  let best = null;
  for (const c of cards) {
    if (c === cur) continue;
    const x = c.r.left + c.r.width / 2;
    const y = c.r.top + c.r.height / 2;
    const dx = x - cx;
    const dy = y - cy;
    let primary;
    let perp;
    if (dir === "left") {
      if (dx > -8) continue;
      primary = -dx;
      perp = Math.abs(dy);
    } else if (dir === "right") {
      if (dx < 8) continue;
      primary = dx;
      perp = Math.abs(dy);
    } else if (dir === "up") {
      if (dy > -8) continue;
      primary = -dy;
      perp = Math.abs(dx);
    } else {
      if (dy < 8) continue;
      primary = dy;
      perp = Math.abs(dx);
    }
    const score = primary + perp * 1.65;
    if (!best || score < best.score) best = { ai: c.ai, score };
  }
  if (!best) return;
  S.album = best.ai;
  const bi = S.boards.findIndex((b) => b.albums.includes(S.albums[S.album].name));
  if (bi >= 0) {
    S.board = bi;
    const uid = S.boards[bi].uid || String(bi);
    const foldAt = S.folded.indexOf(uid);
    if (foldAt >= 0) {
      S.folded.splice(foldAt, 1);
      try { localStorage.setItem("stef.folded", JSON.stringify(S.folded)); } catch {}
    }
  }
  syncCabinetSelection();
  navWake("albums");
}

function syncCabinetSelection() {
  const box = $("#cabShelves");
  if (!box) return;
  box.querySelectorAll(".cab-shelf").forEach((shelf) => {
    shelf.classList.toggle("is-current", Number(shelf.dataset.board) === S.board);
  });
  box.querySelectorAll(".cab-sleeve").forEach((el) => {
    el.classList.toggle("is-current", Number(el.dataset.albumIndex) === S.album);
  });
  const rc = $("#railCab");
  if (rc) {
    [...rc.children].forEach((btn, i) => btn.classList.toggle("is-on", i === S.board));
  }
}

function navEnterTracks() {
  if (stage.classList.contains("cabinet-open")) {
    const ai = S.album;
    openList(ai);
    S.navTrack = -1;
  }  const album = S.albums[S.album];
  if (!album) return;
  if (!album.tracks.length) {
    toast("这张专辑还没有歌曲");
    navWake("albums");
    return;
  }
  S.navTrack = album.tracks.includes(S.index) ? S.index : album.tracks[0];
  S.navSide = "tracks";
  renderList();
  navWake("tracks");
}

function navMoveTrack(delta) {
  const album = S.albums[S.album];
  if (!album || !album.tracks.length) return;
  let pos = album.tracks.indexOf(S.navTrack);
  if (pos < 0) pos = album.tracks.includes(S.index) ? album.tracks.indexOf(S.index) : 0;
  pos = (pos + delta + album.tracks.length) % album.tracks.length;
  S.navTrack = album.tracks[pos];
  S.navSide = "tracks";
  navWake("tracks");
}

function navPlaySelected() {
  const album = S.albums[S.album];
  if (!album || !album.tracks.length) {
    toast("这张专辑还没有歌曲");
    return;
  }
  if (S.navSide === "tracks" && S.navTrack >= 0) {
    playAt(S.navTrack, { album: S.album });
  } else {
    const first = album.tracks.includes(S.index) ? S.index : album.tracks[0];
    playAt(first, { album: S.album });
  }
  navWake(S.navSide);
}

function handleNavKey(code) {
  if (stage.classList.contains("cabinet-open")) {
    cabinetNavMove(code);
    return;
  }
  if (code === "KeyA") {
    S.navSide = "albums";
    navWake("albums");
    return;
  }
  if (code === "KeyD") {
    navEnterTracks();
    return;
  }
  const delta = code === "KeyS" ? 1 : -1;
  if (S.navSide === "tracks") navMoveTrack(delta);
  else navSelectAlbum(delta);
}

function shortcutStep(dir) {
  const before = S.index;
  step(dir);
  setTimeout(() => {
    const t = S.tracks[S.index];
    if (S.index !== before && t) {
      toast(`${dir < 0 ? "上一首" : "下一首"}：${t.title}`);
    } else if (!S.playing) {
      toast(dir < 0 ? "已经是第一首" : "已到播放末尾");
    }
  }, 90);
}

function pulseCurrentButton() {
  const b = $("#btnCurrent");
  if (!b) return;
  b.classList.remove("is-flash");
  void b.offsetWidth;
  b.classList.add("is-flash");
  setTimeout(() => b.classList.remove("is-flash"), 700);
}

/* ---------------- 播放控制 ---------------- */
async function playAt(i, { autoplay = true, album = null, recordHistory = true, dir = 1 } = {}) {
  if (!S.tracks.length) return;
  stopVolumeFade();
  audio.volume = S.volume;
  const prevIndex = S.index;
  i = (i + S.tracks.length) % S.tracks.length;
  const t = S.tracks[i];
  S.index = i;
  audio.src = t.src;

  // 同一首歌可能同时属于多张专辑：以“发起播放的专辑”为上下文，
  // 而不是永远跳回第一次出现它的专辑。
  let ai = album;
  if (ai == null) {
    ai =
      S.playingAlbum >= 0 && S.albums[S.playingAlbum]?.tracks.includes(i)
        ? S.playingAlbum
        : S.albums.findIndex((al) => al.tracks.includes(i));
  }
  if (ai >= 0) {
    S.album = ai;
    S.playingAlbum = ai;
    const bi = S.boards.findIndex((b) => b.albums.includes(S.albums[ai].name));
    if (bi >= 0 && bi !== S.board) S.board = bi;
    if (!S.sleeveList || !S.sleeveList.includes(ai)) {
      if (stage.classList.contains("list-open")) buildSleeves();
    }
  }
  if (recordHistory) rememberPlay(i, ai >= 0 ? ai : null);
  if (prevIndex !== i) swapRecordVisual(renderNowPlaying, dir);
  else renderNowPlaying();
  if (stage.classList.contains("list-open")) {
    renderList();
    updateSleeves();
    // 滚动到当前曲目（用专辑内位置，不是全局下标）
    scrollToCurrent();
  }

  S.armDown = true;
  if (!S.stats) S.stats = loadStats();
  const pk = `${t.album || ""}|${t.title}`;
  S.stats.plays[pk] = (S.stats.plays[pk] || 0) + 1;
  saveStats();
  loadLyrics(t);
  saveLastPlay();

  if (autoplay) {
    try {
      await audio.play();
      S.playing = true;
    } catch (err) {
      S.playing = false;
      console.warn("play failed", err);
    }
  }
  renderPlayState();
}

function togglePlay() {
  if (S.index < 0) { playAt(0); return; }
  if (S.playing) {
    if (S.fade) {
      const target = S.volume;
      S.playing = false;
      saveLastPlay();
      renderPlayState();
      fadeVolumeTo(0, 180, () => {
        audio.pause();
        audio.volume = target;
      });
      return;
    }
    audio.pause();
    S.playing = false;
    saveLastPlay();
    renderPlayState();
    return;
  }
  stopVolumeFade();
  if (S.fade) audio.volume = 0;
  audio.play().then(() => {
    S.playing = true;
    if (S.fade) fadeVolumeTo(S.volume, 220);
    saveLastPlay();
    renderPlayState();
  }).catch(() => {
    audio.volume = S.volume;
    S.playing = false;
    renderPlayState();
  });
}

function step(dir, auto = false) {
  if (!S.tracks.length) return;
  if (auto && S.repeat && repeatMode() === "one") { audio.currentTime = 0; audio.play(); return; }
  // 自动播到当前专辑最后一首：按 U/C/P 模式处理
  if (auto) {
    const a = S.albums[S.album];
    const last = a && a.tracks[a.tracks.length - 1];
    if (last === S.index && a) {
      if (S.albumMode === "stop") {
        audio.pause();
        S.playing = false;
        S.armDown = false;
        setArmAngle(0);
        renderPlayState();
        return;
      }
      if (S.albumMode === "loop") {
        playAt(a.tracks[0], { album: S.album });
        return;
      }
      const na = nextAlbumIndex({
        boards: S.boards,
        albums: S.albums,
        current: S.album,
        scope: S.albumScope,
      });
      if (na < 0 || !S.albums[na]?.tracks?.length) {
        audio.pause();
        S.playing = false;
        S.armDown = false;
        setArmAngle(0);
        renderPlayState();
        return;
      }
      playAt(S.albums[na].tracks[0], { album: na });
      return;
    }
  }
  let next;
  if (S.shuffle && dir < 0) {
    // 随机模式下的“上一首”按真实播放历史回退，而不是再随机一次
    if (S.historyAt > 0) {
      S.historyAt -= 1;
      const h = S.history[S.historyAt];
      playAt(h.i, { album: h.album, recordHistory: false, dir: -1 });
      return;
    }
    const prev = (S.index - 1 + S.tracks.length) % S.tracks.length;
    const pctx =
      S.playingAlbum >= 0 && S.albums[S.playingAlbum]?.tracks.includes(prev)
        ? S.playingAlbum
        : null;
    playAt(prev, { album: pctx, dir: -1 });
    return;
  }
  if (S.shuffle && dir > 0 && !auto && S.historyAt >= 0 && S.historyAt < S.history.length - 1) {
    // 从历史回退后按下一首：先回到刚才被回退掉的那一首
    S.historyAt += 1;
    const h = S.history[S.historyAt];
    playAt(h.i, { album: h.album, recordHistory: false, dir: 1 });
    return;
  }
  if (S.shuffle) {
    let pool = S.tracks.map((_, i) => i);
    if (S.shuffleScope === "album") {
      const a = S.albums[S.album];
      pool = a ? a.tracks.slice() : pool;
    } else if (S.shuffleScope === "board") {
      const idx = boardIndices(S.board);
      pool = idx.flatMap((ai) => (S.albums[ai] ? S.albums[ai].tracks : []));
    }
    if (pool.length <= 1) pool = S.tracks.map((_, i) => i);
    do {
      next = pool[Math.floor(Math.random() * pool.length)];
    } while (next === S.index && pool.length > 1);
  } else {
    next = S.index + dir;
  }
  const ctx =
    S.playingAlbum >= 0 && S.albums[S.playingAlbum]?.tracks.includes(next)
      ? S.playingAlbum
      : null;
  playAt(next, { album: ctx, dir });
}

/* ---------------- 循环：银色开关管开 / 关，箭头管单曲 / 列表 ---------------- */
/* 开关只有「循环开 / 循环关」两种状态；箭头点一下在单曲循环和列表循环之间切，
 * 列表循环 = 本专辑内循环（播完最后一首再从第一首来），和列表界面的 C 档等价。 */
const REPEAT_MODES = ["one", "list"];
const REPEAT_LABELS = { one: "单曲循环", list: "列表循环" };

function repeatMode() {
  return S.repeatMode === "list" ? "list" : "one";
}

/* 单曲 / 列表决定 albumMode 的取值，避免开关与列表界面的三档打架 */
function applyRepeatToAlbumMode() {
  if (S.repeat && repeatMode() === "list") S.albumMode = "loop";
  else if (S.albumMode === "loop") S.albumMode = "next";
  try {
    localStorage.setItem("stef.repeat", S.repeat ? "1" : "0");
    localStorage.setItem("stef.repeatMode", repeatMode());
    localStorage.setItem("stef.albumMode", S.albumMode);
  } catch {}
}

/* 开关：只负责开 / 关循环 */
function setRepeat(on) {
  S.repeat = !!on;
  applyRepeatToAlbumMode();
  syncLoopUI();
  return S.repeat;
}

/* 箭头：只负责单曲 / 列表，不碰开关的开与关 */
function setRepeatMode(mode) {
  S.repeatMode = mode === "list" ? "list" : "one";
  applyRepeatToAlbumMode();
  syncLoopUI();
  return S.repeatMode;
}

/* 指示灯、箭头角标、列表界面的 U C P 三档都从这一个状态推导 */
function syncLoopUI() {
  const mode = repeatMode();
  const sw = $('.sw[data-sw="repeat"]');
  if (sw) {
    sw.classList.toggle("on", S.repeat);
    sw.classList.toggle("mode-one", mode === "one");
    sw.classList.toggle("mode-list", mode === "list");
    const btn = sw.querySelector(".ico-btn");
    if (btn) {
      btn.dataset.mode = mode;
      const label = S.repeat ? `循环：${REPEAT_LABELS[mode]}（G）` : `循环：${REPEAT_LABELS[mode]}（循环已关）（G）`;
      btn.title = S.lang === "en" ? translateString(label) : label;
      btn.setAttribute("aria-label", btn.title);
    }
  }
  $$(".album-mode .mode-btn").forEach((x) =>
    x.classList.toggle("is-on", x.dataset.mode === S.albumMode),
  );
}

/* 专辑播放范围：同柜顺序 / 跨柜顺序 / 全库顺序 */
function setAlbumScope(scope) {
  S.albumScope = normalizeAlbumScope(scope);
  try { localStorage.setItem("stef.albumScope", S.albumScope); } catch {}
  const sel = $("#mineAlbumScope");
  if (sel && sel.value !== S.albumScope) sel.value = S.albumScope;
  return S.albumScope;
}

/* ---------------- 进度 / 音量 ---------------- */
function updateProgress() {
  if (S.index >= 0 && Number.isFinite(audio.duration) && audio.duration > 0) {
    applyProgress(Math.min(1, audio.currentTime / audio.duration));
  }
}
let lastTimeText = "";
function updateTimeDisplay() {
  const el = $("#ddTime");
  if (!el) return;
  const t = S.tracks[S.index];
  const dur = S.index >= 0 ? Number(audio.duration) || Number(t?.duration) || 0 : 0;
  const cur = S.index >= 0 ? Number(audio.currentTime) || 0 : 0;
  const text = `${fmt(Math.min(cur, dur || cur))} / ${fmt(dur)}`;
  if (text !== lastTimeText) {
    lastTimeText = text;
    el.textContent = text;
  }
}
function setProgress(p) {
  $("#progress").style.setProperty("--pr", p.toFixed(4));
}

/* 进度与唱臂的唯一同步入口：改任何一个，另一个跟着动 */
function applyProgress(p, moveArm = true) {
  const v = Math.max(0, Math.min(1, Number(p) || 0));
  setProgress(v);
  if (moveArm && !S.armDragging) {
    setArmAngle(ARM_MIN + v * (ARM_MAX - ARM_MIN));
  }
}

/* 统一跳转：时长还没读到时先记下，元数据到了再执行 */
/* ---------------- 皮肤 / 强调色 ---------------- */
const ACCENTS = ["#ff5a69", "#ff8a3d", "#ffd23f", "#4ade80", "#38bdf8", "#a78bfa", "#f472b6"];

function hexToRgb(h) {
  const n = parseInt(String(h).replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

async function pickScreenColor() {
  if (!navigator.mediaDevices?.getDisplayMedia) return null;
  let stream = null;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: 6 },
      audio: false,
    });
  } catch {
    return null;
  }
  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.className = "eyedropper-overlay";
    const video = document.createElement("video");
    video.autoplay = true;
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    const hint = document.createElement("div");
    hint.className = "eyedropper-hint";
    hint.textContent = "点击屏幕任意位置取色 · Esc 取消";
    overlay.append(video, hint);
    document.body.appendChild(overlay);
    video.play().catch(() => {});

    const finish = (hex) => {
      try { stream.getTracks().forEach((t) => t.stop()); } catch {}
      overlay.remove();
      document.removeEventListener("keydown", onKey, true);
      resolve(hex);
    };
    const onKey = (e) => {
      if (e.code === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        finish(null);
      }
    };
    document.addEventListener("keydown", onKey, true);
    overlay.addEventListener("click", (e) => {
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      if (!vw || !vh) return;
      const x = Math.max(0, Math.min(vw - 1, Math.floor((e.clientX / innerWidth) * vw)));
      const y = Math.max(0, Math.min(vh - 1, Math.floor((e.clientY / innerHeight) * vh)));
      try {
        const c = document.createElement("canvas");
        c.width = vw;
        c.height = vh;
        const ctx = c.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(video, 0, 0, vw, vh);
        const d = ctx.getImageData(x, y, 1, 1).data;
        const hex = `#${[d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
        finish(hex);
      } catch {
        finish(null);
      }
    });
  });
}

function hslToHex(h, s, l) {  s /= 100;
  l /= 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const to = (v) => Math.round((v + m) * 255).toString(16).padStart(2, "0");
  return `#${to(r)}${to(g)}${to(b)}`;
}

function applyTheme() {
  document.body.dataset.skin = S.skin || "dark";
  const [r, g, b] = hexToRgb(S.accent || "#ff5a69");
  const root = document.documentElement;
  root.style.setProperty("--accent", S.accent);
  root.style.setProperty("--accent-soft", `rgba(${r},${g},${b},0.35)`);
  root.style.setProperty("--accent-glow", `rgba(${r},${g},${b},0.55)`);
  const skinSel = $("#mineSkin");
  if (skinSel) skinSel.value = S.skin || "dark";
  const qr = $("#supportQr");
  if (qr) qr.src = `./assets/support/wechat-reward-${S.skin || "dark"}.png`;
  applyDotColors();
}

function dotDefaults() {
  if (S.skin === "white") return { title: "#26313c", time: "#4f5b67" };
  if (S.skin === "silver") return { title: "#b4541e", time: "#4b525b" };
  return { title: "#ffb37a", time: "#d9c2a8" };
}

function applyDotColors() {
  const title = $("#ddTitle");
  const time = $("#ddTime");
  if (title) {
    if (S.dotColors.title) {
      const [r, g, b] = hexToRgb(S.dotColors.title);
      title.style.color = S.dotColors.title;
      title.style.textShadow = `0 0 6px rgba(${r},${g},${b},0.55), 0 0 14px rgba(${r},${g},${b},0.25)`;
    } else {
      title.style.removeProperty("color");
      title.style.removeProperty("text-shadow");
    }
  }
  if (time) {
    if (S.dotColors.time) {
      const [r, g, b] = hexToRgb(S.dotColors.time);
      time.style.color = S.dotColors.time;
      time.style.textShadow = `0 0 5px rgba(${r},${g},${b},0.5)`;
    } else {
      time.style.removeProperty("color");
      time.style.removeProperty("text-shadow");
    }
  }
}

function openDotColorEditor() {
  const d = dotDefaults();
  const modal = $("#dotColorModal");
  if (!modal) return;
  if ($("#dotTitleColor")) $("#dotTitleColor").value = S.dotColors.title || d.title;
  if ($("#dotTimeColor")) $("#dotTimeColor").value = S.dotColors.time || d.time;
  modal.hidden = false;
}

function saveDotColors() {
  try { localStorage.setItem("stef.dotColors", JSON.stringify(S.dotColors)); } catch {}
  applyDotColors();
}

function seekTo(p) {
  const r = Math.max(0, Math.min(1, Number(p) || 0));
  if (S.index < 0) return;
  if (Number.isFinite(audio.duration) && audio.duration > 0) {
    audio.currentTime = r * audio.duration;
    S.pendingSeek = null;
  } else {
    S.pendingSeek = r;
  }
}

/** 键盘左右键 / A D：按秒数跳转，唱片跟着转 */
function seekBy(seconds) {
  if (S.index < 0) return;
  const dur = Number(audio.duration) || 0;
  if (dur <= 0) return;
  const t = Math.max(0, Math.min(dur, Number(audio.currentTime) + seconds));
  audio.currentTime = t;
  applyProgress(t / dur);
  spinScrub((seconds / dur) * 1440);
}
function setVolume(v) {
  S.volume = Math.max(0, Math.min(1, v));
  if (fadeTimer) {
    const pausing = !S.playing;
    stopVolumeFade();
    audio.volume = S.volume;
    if (pausing) audio.pause();
  } else {
    audio.volume = S.volume;
  }
  $("#volume").style.setProperty("--pr", S.volume.toFixed(4));
}

let fadeTimer = 0;
function stopVolumeFade() {
  if (fadeTimer) {
    clearInterval(fadeTimer);
    fadeTimer = 0;
  }
}
function fadeVolumeTo(target, ms, done) {
  stopVolumeFade();
  if (!S.fade) {
    audio.volume = target;
    done?.();
    return;
  }
  const from = Number(audio.volume) || 0;
  const t0 = performance.now();
  fadeTimer = setInterval(() => {
    const p = Math.min(1, (performance.now() - t0) / Math.max(1, ms));
    audio.volume = from + (target - from) * p;
    if (p >= 1) {
      stopVolumeFade();
      audio.volume = target;
      done?.();
    }
  }, 20);
}

/* 进度条拖动 */
(() => {
  const el = $("#progress");
  const tip = $("#seekTip");
  let active = false;
  let p = 0;

  const calc = (e) => {
    const r = el.getBoundingClientRect();
    if (!r.width) return p;
    return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
  };
  const showTip = (e) => {
    if (!tip || S.index < 0) return;
    const dur = Number(audio.duration) || Number(S.tracks[S.index]?.duration) || 0;
    if (dur <= 0) {
      tip.hidden = true;
      return;
    }
    const v = calc(e);
    tip.textContent = `${fmt(v * dur)} / ${fmt(dur)}`;
    tip.style.left = `${v * 100}%`;
    tip.hidden = false;
  };
  const hideTip = () => {
    if (tip && !active) tip.hidden = true;
  };
  const apply = (v) => {
    const delta = v - p;
    p = v;
    applyProgress(p);
    // 拖动时唱片跟手：转过的角度与拖动距离（速度）成正比
    if (Math.abs(delta) > 0.0001) spinScrub(delta * 1440);
  };
  const seek = () => seekTo(p);

  el.addEventListener("pointerdown", (e) => {
    if (S.index < 0) return;
    active = true;
    S.seeking = true;
    showTip(e);
    beginScrub();
    try { el.setPointerCapture(e.pointerId); } catch {}
    apply(calc(e));
  });
  el.addEventListener("pointerenter", showTip);
  el.addEventListener("pointerleave", hideTip);
  let lastScrub = 0;
  el.addEventListener("pointermove", (e) => {
    showTip(e);
    if (!active) return;
    apply(calc(e));
    // 搓碟：拖动过程里持续把播放位置推到指针处
    const now = performance.now();
    if (now - lastScrub > 55) {
      lastScrub = now;
      seek();
    }
  });
  el.addEventListener("pointerup", () => {
    if (!active) return;
    active = false;
    // 用最后一次拖动的比例，不再读事件坐标（capture 释放后坐标可能是 0）
    seek();
    S.seeking = false;
    endScrub();
  });
  el.addEventListener("pointercancel", () => {
    active = false;
    S.seeking = false;
    endScrub();
    hideTip();
  });

  // 滚轮微调进度（每格 4 秒）
  el.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      if (S.index < 0) return;
      const dur = Number(audio.duration) || 0;
      if (!dur) return;
      const step = (e.deltaY > 0 ? -1 : 1) * 4;
      const next = Math.max(0, Math.min(dur, Number(audio.currentTime) + step));
      audio.currentTime = next;
      applyProgress(next / dur);
      spinScrub((step / dur) * 1440);
    },
    { passive: false },
  );
})();

/* 音量拖动 + 滚轮微调 */
(() => {
  const el = $("#volume");
  el.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const step = e.deltaY > 0 ? -0.04 : 0.04;
      setVolume(S.volume + step);
    },
    { passive: false },
  );
  let active = false;
  const value = (e) => {
    const r = el.getBoundingClientRect();
    return 1 - (e.clientY - r.top) / r.height;
  };
  el.addEventListener("pointerdown", (e) => {
    active = true;
    try { el.setPointerCapture(e.pointerId); } catch {}
    setVolume(value(e));
  });
  el.addEventListener("pointermove", (e) => active && setVolume(value(e)));
  el.addEventListener("pointerup", () => (active = false));
})();

/* 唱臂拖拽调进度（位移式，抓哪儿都不会跳） */
(() => {
  const arm = $("#tonearm");
  let dragging = false;
  let grabAngle = 0;
  let grabDeg = 0;
  let armLastP = 0;
  let armLastT = 0;
  let armScratch = false;
  let armIdleTimer = 0;
  let scratchBase = 0;
  let armWasOutside = false;

  const scratchSpeed = (v) => {
    if (!isDesktop || !window.__TAURI__ || !audio) return;
    window.__TAURI__.core.invoke("audio_scratch", { speed: v }).catch(() => {});
  };
  const scratchStopSoon = () => {
    clearTimeout(armIdleTimer);
    // 停手 140ms 后速度归零：定在那里，声音停住
    armIdleTimer = setTimeout(() => scratchSpeed(0), 140);
  };

  const angleAt = (e) => {
    const b = stage.getBoundingClientRect();
    const k = b.width / 1200;
    const x = (e.clientX - b.left) / k - 840;
    const y = (e.clientY - b.top) / k - 146;
    return (-Math.atan2(x, y) * 180) / Math.PI;
  };

  arm.addEventListener("pointerdown", (e) => {
    if (S.index < 0) return;
    dragging = true;
    S.armDragging = true;
    S.armMoved = false;
    grabAngle = angleAt(e);
    grabDeg =
      Number(String($("#armRotor").style.getPropertyValue("--arm")).replace("deg", "")) || 0;
    armWasOutside = !S.armDown || Boolean(S.armOutside) || grabDeg < ARM_MIN;
    armLastT = performance.now();
    armLastP = Number($("#progress").style.getPropertyValue("--pr")) || 0;
    scratchBase = armLastP;
    armScratch = true;
    if (S.playing) scratchSpeed(0);
    beginScrub();
    try {
      arm.setPointerCapture(e.pointerId);
    } catch {}
    $("#armRotor").classList.add("dragging");
  });

  arm.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    S.armMoved = true;
    const deg = grabDeg + (angleAt(e) - grabAngle);
    // 拖到唱片外：抬起唱臂
    if (deg < ARM_MIN - 2) {
      S.armOutside = true;
      armWasOutside = true;
      applyProgress(0, false);
      setArmAngle(Math.max(deg, -8));
      return;
    }
    S.armOutside = false;
    const d = Math.min(deg, ARM_MAX);
    const p = Math.max(0, Math.min(1, (d - ARM_MIN) / (ARM_MAX - ARM_MIN)));
    const prev = Number($("#progress").style.getPropertyValue("--pr")) || 0;
    applyProgress(p, false);
    setArmAngle(d);
    spinScrub((p - prev) * 1440);

    // ---- 搓碟：把拖动速度换算成播放倍速 ----
    if (armScratch && S.playing && S.scratch) {
      const now = performance.now();
      const dt = Math.max(8, now - armLastT) / 1000;
      const dur = Number(audio.duration) || 0;
      if (dur > 0) {
        const dps = ((p - armLastP) * dur) / dt; // 每秒移动的音频秒数
        const spd = Math.max(-3, Math.min(3, dps));
        // 大幅拖动：缓冲可能不够，直接重定位源以重建历史
        const movedSecs = Math.abs(p - scratchBase) * dur;
        if (movedSecs > 2.5) {
          scratchBase = p;
          seekTo(p);
          scratchSpeed(spd >= 0 ? 1.6 : -1.6);
        } else if (Math.abs(spd) > 0.12) {
          scratchSpeed(spd);
        } else {
          scratchSpeed(0);
        }
        scratchStopSoon();
      }
      armLastP = p;
      armLastT = now;
    }
  });

  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    S.armDragging = false;
    armScratch = false;
    endScrub();
    clearTimeout(armIdleTimer);
    scratchSpeed(1);
    $("#armRotor").classList.remove("dragging");
    if (!S.armMoved) return;             // 只是点了一下，不改变进度
    if (S.armOutside) {
      S.armOutside = false;
      stopAndPark();
      return;
    }
    const p = Number($("#progress").style.getPropertyValue("--pr")) || 0;
    applyProgress(p);
    if (p >= 0.995) {
      // 拖到结尾 → 直接切下一首
      step(1);
      return;
    }
    seekTo(p);
    // 从唱片外把唱针放回盘面：松手后自动开始播放
    if (armWasOutside && !S.playing) {
      S.armDown = true;
      renderPlayState();
      audio.play().then(() => {
        S.playing = true;
        saveLastPlay();
        renderPlayState();
      }).catch(() => {
        S.playing = false;
        renderPlayState();
      });
    }
  };
  arm.addEventListener("pointerup", endDrag);
  arm.addEventListener("pointercancel", endDrag);
})();
function setArmAngle(deg) {
  if (Math.abs(deg - (S._lastArm ?? 999)) < 0.15) return;
  S._lastArm = deg;
  $("#armRotor").style.setProperty("--arm", `${deg}deg`);
}

/* 唱臂被拖到唱片外：停止播放并让唱臂回到停放位 */
function stopAndPark() {
  audio.pause();
  try {
    audio.currentTime = 0;
  } catch {}
  S.playing = false;
  S.armDown = false;
  setProgress(0);
  setArmAngle(0);
  renderPlayState();
}


/* ---------- 拖动进度 / 唱臂：唱片跟手转动 ----------
 * 播放时 .vinyl 由 CSS 动画常转；拖动时暂停动画，由 #vinylRotor
 * 按拖动距离 / 方向叠加角度。松手后动画从暂停处继续，不会跳变。 */
function spinScrub(deg) {
  if (!Number.isFinite(deg)) return;
  S.scrubAngle = (S.scrubAngle || 0) + deg;
  const rotor = $("#vinylRotor");
  if (rotor) rotor.style.transform = `rotate(${S.scrubAngle}deg)`;
}
function beginScrub() {
  stage.classList.add("is-scrubbing");
}
function endScrub() {
  stage.classList.remove("is-scrubbing");
}


/* ---------- 点阵显示屏 ---------- */
function setDotLine(el, text) {
  if (!el) return;
  el.textContent = text || "";
  el.classList.remove("is-scrolling");
  el.removeAttribute("data-dd-text");
  el.style.removeProperty("--dd-shift");
  const mask = el.parentElement;
  if (!mask) return;
  mask.classList.remove("has-scroll");
  requestAnimationFrame(() => {
    // 动画类可能由上一帧的回调写入，测量前先还原成单份文本。
    el.classList.remove("is-scrolling");
    el.removeAttribute("data-dd-text");
    mask.classList.remove("has-scroll");
    void el.offsetWidth;
    const width = el.scrollWidth;
    const overflow = width - mask.clientWidth;
    if (overflow > 4) {
      const gap = 30;
      el.dataset.ddText = text || "";
      el.style.setProperty("--dd-shift", `-${width + gap}px`);
      el.style.setProperty("--dd-dur", `${Math.max(7, (width + gap) / 26)}s`);
      mask.classList.add("has-scroll");
      el.classList.add("is-scrolling");
    }
  });
}

function updateDotDisplay() {
  const t = S.tracks[S.index];
  // 电子显像管闪烁
  const dd = $("#dotDisplay");
  if (dd) {
    dd.classList.remove("is-flicker");
    void dd.offsetWidth;
    dd.classList.add("is-flicker");
    setTimeout(() => dd.classList.remove("is-flicker"), 400);
  }
  setDotLine($("#ddTitle"), t ? `${t.title}${t.artist ? ` - ${t.artist}` : ""}` : "未播放");
  const artistEl = $("#ddArtist");
  if (artistEl) setDotLine(artistEl, "");
}

/* ---------------- 主循环 ---------------- */
let lastTick = performance.now();
let lastUi = 0;
let lastTimeUi = 0;
function tick(now) {
  requestAnimationFrame(tick);
  if (document.hidden) return;
  const dt = Math.min(0.1, (now - lastTick) / 1000);
  lastTick = now;
  if (now - lastTimeUi >= 100) {
    lastTimeUi = now;
    updateTimeDisplay();
  }
  // 每 1 秒把进度同步给系统媒体 UI，比界面 10fps 的刷新低得多就够
  if (now - lastSmtcTimeline >= 1000) {
    lastSmtcTimeline = now;
    if (S.index >= 0) smtcPushTimeline();
  }

  // 元数据还没到时先记下进度，等时长可读再执行
  if (S.pendingSeek != null && Number.isFinite(audio.duration) && audio.duration > 0) {
    audio.currentTime = S.pendingSeek * audio.duration;
    S.pendingSeek = null;
  }

  if (S.playing && !S.seeking && !S.armDragging) {
    // 进度与唱臂 10fps 更新就够了：省掉每秒 60 次样式写入与重绘
    if (now - lastUi >= 100) {
      lastUi = now;
      updateProgress();
      // 兜底：到达结尾自动切下一首（不依赖 ended 事件）
      if (!S.endGuard) {
        const dEnd = Number(audio.duration) || 0;
        const cEnd = Number(audio.currentTime) || 0;
        if (dEnd > 0 && cEnd >= dEnd - 0.35) {
          S.endGuard = true;
          step(1, true);
          setTimeout(() => {
            S.endGuard = false;
          }, 1500);
        }
      }
    }
    accrueStats(dt);
    if (Date.now() - lastPlaySaved > 5000) saveLastPlay();
  }
  if (S.playing && S.lyrics) {
    updateLyricFan(lyricIndexAt(S.lyricLines, audio.currentTime));
  }
}

/* ---------------- 扇形歌词 ---------------- */
const LYRIC_CACHE_KEY = "stef.lyricCache";

function lyricCacheLoad() {
  try {
    const v = JSON.parse(localStorage.getItem(LYRIC_CACHE_KEY) || "{}");
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

function lyricCacheGet(track) {
  const cache = lyricCacheLoad();
  const key = `${track.artist || ""}|${track.title || ""}|${S.lyricSource}`;
  return cache[key] || null;
}

function lyricCacheSet(track, res) {
  try {
    const cache = lyricCacheLoad();
    const key = `${track.artist || ""}|${track.title || ""}|${S.lyricSource}`;
    cache[key] = { text: res.text, source: res.source, ts: Date.now() };
    const entries = Object.entries(cache).sort((a, b) => (b[1].ts || 0) - (a[1].ts || 0));
    const trimmed = Object.fromEntries(entries.slice(0, 40));
    localStorage.setItem(LYRIC_CACHE_KEY, JSON.stringify(trimmed));
  } catch {}
}

/* ---------------- 在线封面：只在曲目没有任何封面时补全 ---------------- */
const COVER_CACHE_KEY = "stef.coverCache";

function coverCacheLoad() {
  try {
    const v = JSON.parse(localStorage.getItem(COVER_CACHE_KEY) || "{}");
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

function coverCacheGet(track) {
  const cache = coverCacheLoad();
  const key = `${track.artist || ""}|${track.title || ""}`;
  return (cache[key] && cache[key].url) || null;
}

function coverCacheSet(track, url) {
  try {
    const cache = coverCacheLoad();
    const key = `${track.artist || ""}|${track.title || ""}`;
    cache[key] = { url, ts: Date.now() };
    const entries = Object.entries(cache).sort((a, b) => (b[1].ts || 0) - (a[1].ts || 0));
    localStorage.setItem(COVER_CACHE_KEY, JSON.stringify(Object.fromEntries(entries.slice(0, 200))));
  } catch {}
}

/* 国内源优先（跟随歌词源）：网易云 -> QQ音乐 -> iTunes 兜底 */
async function searchVkeysCover(platform, track) {
  const title = String(track.title || "").trim();
  const artist = String(track.artist || "").trim();
  const cleanTitle = title.replace(/\s*[\(（\[【].*?[\)）\]】]/g, "").trim() || title;
  const q = `${cleanTitle} ${artist}`.trim();
  if (!q) return null;
  const data = await fetchJson(
    `https://api.vkeys.cn/v2/music/${platform}?word=${encodeURIComponent(q)}`,
  );
  if (!data || data.code !== 200 || !Array.isArray(data.data) || !data.data.length) return null;
  const tn = normLyricKey(cleanTitle);
  const an = normLyricKey(artist);
  const rows = data.data.filter((x) => x && String(x.cover || "").trim());
  if (!rows.length) return null;
  const hit =
    rows.find((x) => normLyricKey(x.song) === tn && (!an || normLyricKey(x.singer).includes(an))) ||
    rows.find((x) => normLyricKey(x.song) === tn) ||
    rows.find((x) => normLyricKey(x.song).includes(tn)) ||
    rows[0];
  return hit ? String(hit.cover || "").trim() || null : null;
}

async function searchItunesCover(track) {
  const title = String(track.title || "").trim();
  const artist = String(track.artist || "").trim();
  const term = `${title} ${artist}`.trim();
  if (!term) return null;
  const data = await fetchJson(
    `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=song&limit=5`,
  );
  if (!data || !Array.isArray(data.results) || !data.results.length) return null;
  const tn = normLyricKey(title);
  const an = normLyricKey(artist);
  const hit =
    data.results.find((x) => normLyricKey(x.trackName) === tn && (!an || normLyricKey(x.artistName).includes(an))) ||
    data.results.find((x) => normLyricKey(x.trackName) === tn) ||
    data.results[0];
  const art = hit && hit.artworkUrl100;
  if (!art) return null;
  return String(art).replace(/\/\d+x\d+bb\.(jpg|png)$/i, "/600x600bb.jpg");
}

async function searchOnlineCover(track) {
  const src = S.lyricSource || "auto";
  if (src === "netease" || src === "tencent") return searchVkeysCover(src, track);
  const cjk = /[\u4e00-\u9fff]/.test(`${track.title || ""}${track.artist || ""}`);
  const tasks = cjk
    ? [
        () => searchVkeysCover("netease", track),
        () => searchVkeysCover("tencent", track),
        () => searchItunesCover(track),
      ]
    : [
        () => searchItunesCover(track),
        () => searchVkeysCover("netease", track),
        () => searchVkeysCover("tencent", track),
      ];
  for (const task of tasks) {
    const r = await task().catch(() => null);
    if (r) return r;
  }
  return null;
}

/* 仅在曲目完全没有封面时抓取，不覆盖内嵌封面；抓到后写本机缓存并刷新界面 */
async function maybeFetchCover(track) {
  if (!track || !track.id || track.cover || track.demo) return;
  if ((S.onlineCover || "fallback") === "off") return;
  const token = ++S.coverToken;
  let url = coverCacheGet(track);
  if (!url) {
    url = await searchOnlineCover(track).catch(() => null);
    if (!url) return;
    coverCacheSet(track, url);
  }
  if (token !== S.coverToken) return;
  const cur = S.tracks[S.index];
  if (cur !== track && (!cur || cur.id !== track.id)) return;
  if (isDesktop) {
    const got = await bridge.fetchCover(track.id, url);
    if (!got || !got.url) return;
    track.cover = got.url;
    track.coverPath = got.path || null;
  } else {
    track.cover = url;
  }
  renderNowPlaying();
  if (stage && stage.classList.contains("list-open")) renderList();
}

function lyricTextToLines(text, track) {
  const synced = parseLyricText(text);
  if (synced.length) return synced;
  const rows = String(text)
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => s && !/^\[[^\]]+\]$/.test(s));
  if (!rows.length) return [];
  const dur = Number(audio.duration) || Number(track?.duration) || Math.max(20, rows.length * 4);
  return rows.map((s, i) => ({
    t: Math.min(Math.max(0, dur - 0.1), i * (dur / Math.max(1, rows.length))),
    s,
  }));
}

async function fetchJson(url, ms = 8000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function normLyricKey(s) {
  return String(s || "")
    .toLowerCase()
    .replace(/[\s\-_/（）()\[\]【】·.,，。!！?？'"]/g, "");
}

async function fetchVkeys(platform, track) {
  const title = String(track.title || "").trim();
  const artist = String(track.artist || "").trim();
  const q = `${title} ${artist}`.trim();
  if (!q) return null;
  const search = await fetchJson(
    `https://api.vkeys.cn/v2/music/${platform}?word=${encodeURIComponent(q)}`,
  );
  if (!search || search.code !== 200 || !Array.isArray(search.data) || !search.data.length) {
    return null;
  }
  const tn = normLyricKey(title);
  const an = normLyricKey(artist);
  const rows = search.data.filter((x) => x && x.id != null);
  const hit =
    rows.find((x) => normLyricKey(x.song) === tn && (!an || normLyricKey(x.singer).includes(an))) ||
    rows.find((x) => normLyricKey(x.song) === tn) ||
    rows.find((x) => normLyricKey(x.song).includes(tn)) ||
    rows[0];
  if (!hit) return null;
  const lyric = await fetchJson(
    `https://api.vkeys.cn/v2/music/${platform}/lyric?id=${encodeURIComponent(hit.id)}`,
  );
  const lrc = lyric && lyric.data && lyric.data.lrc;
  if (!lrc) return null;
  return {
    text: lrc,
    source: platform === "netease" ? "网易云音乐" : "QQ音乐",
  };
}

async function fetchCustomLyric(track) {
  const src = (S.customLyricSources || []).find((x) => `custom:${x.id}` === S.lyricSource);
  if (!src || !src.url) return null;
  const title = String(track.title || "").trim();
  const artist = String(track.artist || "").trim();
  const url = src.url
    .replace(/\{title\}/g, encodeURIComponent(title))
    .replace(/\{artist\}/g, encodeURIComponent(artist))
    .replace(/\{query\}/g, encodeURIComponent(`${title} ${artist}`.trim()));
  if (!/^https?:\/\//i.test(url)) return null;
  const res = await fetch(url, { headers: { Accept: "application/json, text/plain, */*" } });
  if (!res.ok) return null;
  const raw = await res.text();
  let text = raw;
  if (/^\s*[{[]/.test(raw)) {
    try {
      const j = JSON.parse(raw);
      text =
        j.lrc ||
        j.lyrics ||
        j.lyric ||
        (j.data && (j.data.lrc || j.data.lyrics || j.data.lyric)) ||
        raw;
    } catch {}
  }
  return text ? { text, source: src.name || "自定义源" } : null;
}

async function fetchOnlineLyric(track) {
  const title = String(track.title || "").trim();
  const artist = String(track.artist || "").trim();
  const cleanTitle = title.replace(/\s*[\(\[].*?[\)\]]/g, "").trim() || title;
  if (!cleanTitle) return null;

  const fromLrclib = async () => {
    let url = "https://lrclib.net/api/search?";
    if (artist) url += `track_name=${encodeURIComponent(cleanTitle)}&artist_name=${encodeURIComponent(artist)}`;
    else url += `q=${encodeURIComponent(cleanTitle)}`;
    let data = await fetchJson(url);
    if (!Array.isArray(data)) return null;
    let hit = data.find((x) => x && (x.syncedLyrics || x.plainLyrics));
    if (!hit) {
      const q = await fetchJson(`https://lrclib.net/api/search?q=${encodeURIComponent(`${cleanTitle} ${artist}`.trim())}`);
      hit = Array.isArray(q) ? q.find((x) => x && (x.syncedLyrics || x.plainLyrics)) : null;
    }
    if (!hit) return null;
    return { text: hit.syncedLyrics || hit.plainLyrics, source: "LRCLIB" };
  };

  const fromOvh = async () => {
    if (!artist) return null;
    const data = await fetchJson(
      `https://api.lyrics.ovh/v1/${encodeURIComponent(artist)}/${encodeURIComponent(cleanTitle)}`,
    );
    return data && data.lyrics ? { text: data.lyrics, source: "lyrics.ovh" } : null;
  };

  const source = S.lyricSource || "auto";
  if (source.startsWith("custom:")) return fetchCustomLyric(track).catch(() => null);
  if (source === "netease" || source === "tencent") {
    return fetchVkeys(source, { ...track, title: cleanTitle }).catch(() => null);
  }
  if (source === "lrclib") return fromLrclib().catch(() => null);
  if (source === "lyricsovh") return fromOvh().catch(() => null);

  const cjk = /[\u4e00-\u9fff]/.test(`${title}${artist}`);
  const tasks = cjk
    ? [
        () => fetchVkeys("netease", { ...track, title: cleanTitle }),
        () => fetchVkeys("tencent", { ...track, title: cleanTitle }),
        fromLrclib,
        fromOvh,
      ]
    : [
        fromLrclib,
        () => fetchVkeys("netease", { ...track, title: cleanTitle }),
        () => fetchVkeys("tencent", { ...track, title: cleanTitle }),
        fromOvh,
      ];
  for (const task of tasks) {
    const res = await task().catch(() => null);
    if (res && res.text) return res;
  }
  return null;
}

function applyOnlineLyric(track, text, source) {
  if (!track) return false;
  const lines = lyricTextToLines(text, track);
  if (!lines.length) return false;
  S.lyricLines = lines;
  S.lyricActive = -2;
  renderLyrics();
  if (S.lyrics) {
    const box = $("#lyricsFan");
    if (box) {
      box.hidden = false;
      box.classList.add("on");
    }
  }
  lyricCacheSet(track, { text, source });
  return true;
}

function saveCustomLyricSources() {
  try { localStorage.setItem("stef.customLyricSources", JSON.stringify(S.customLyricSources)); } catch {}
}

function renderCustomLyricSources() {
  const sel = $("#mineLyricSource");
  if (sel) {
    [...sel.querySelectorAll('option[data-custom="1"]')].forEach((o) => o.remove());
    S.customLyricSources.forEach((src) => {
      const o = document.createElement("option");
      o.value = `custom:${src.id}`;
      o.dataset.custom = "1";
      o.textContent = src.name;
      sel.appendChild(o);
    });
    if (![...sel.options].some((o) => o.value === S.lyricSource)) S.lyricSource = "auto";
    sel.value = S.lyricSource;
  }
  const list = $("#lyricSourceList");
  if (!list) return;
  list.innerHTML = "";
  S.customLyricSources.forEach((src) => {
    const row = document.createElement("div");
    row.className = "lyric-source-item";
    const name = document.createElement("span");
    name.textContent = src.name;
    name.title = src.url;
    const del = document.createElement("button");
    del.type = "button";
    del.textContent = "删除";
    del.addEventListener("click", () => {
      S.customLyricSources = S.customLyricSources.filter((x) => x.id !== src.id);
      if (S.lyricSource === `custom:${src.id}`) S.lyricSource = "auto";
      saveCustomLyricSources();
      try { localStorage.setItem("stef.lyricSource", S.lyricSource); } catch {}
      renderCustomLyricSources();
      if (S.index >= 0) loadLyrics(S.tracks[S.index]);
      toast("已删除自定义歌词源");
    });
    row.append(name, del);
    list.appendChild(row);
  });
}

function loadLyrics(track) {
  const token = ++S.lyricToken;
  maybeFetchCover(track);
  const local = getLyrics(track);
  S.lyricLines = local;
  S.lyricActive = -2;
  renderLyrics();
  if (!track) return;

  const online = () => {
    const mode = S.onlineLyrics || "off";
    const needOnline = mode === "always" || (mode === "fallback" && !S.lyricLines.length);
    if (!needOnline) return;

    const cached = lyricCacheGet(track);
    if (cached) {
      applyOnlineLyric(track, cached.text, cached.source);
      return;
    }

    fetchOnlineLyric(track)
      .then((res) => {
        if (!res || !res.text) return;
        if (token !== S.lyricToken) return;
        if (S.tracks[S.index] !== track && S.tracks[S.index]?.id !== track.id) return;
        if (applyOnlineLyric(track, res.text, res.source) && S.lyrics) {
          toast(`已获取在线歌词（${res.source}）`);
        }
      })
      .catch(() => {});
  };

  if (local.length) {
    if ((S.onlineLyrics || "off") === "always") online();
    return;
  }

  // Local .lrc / embedded lyrics are read only when this track is played.
  if (isDesktop && track.path) {
    bridge.trackLyrics(track.path).then((text) => {
      if (token !== S.lyricToken) return;
      if (S.tracks[S.index] !== track && S.tracks[S.index]?.id !== track.id) return;
      if (text) {
        track.lyrics = text;
        S.lyricLines = getLyrics(track);
        S.lyricActive = -2;
        renderLyrics();
        if ((S.onlineLyrics || "off") === "always") online();
      } else {
        online();
      }
    });
    return;
  }

  online();
}

function renderLyrics() {
  const box = $("#lyricsFan");
  if (!box) return;
  box.classList.add("no-anim");
  box.innerHTML = "";
  S.lyricEls = [];
  if (!S.lyricLines.length) {
    const e = document.createElement("div");
    e.className = "lyrics-empty";
    e.textContent = "暂无歌词";
    box.appendChild(e);
    // 显示 1.4 秒后渐隐
    clearTimeout(S.lyricEmptyTimer);
    S.lyricEmptyTimer = setTimeout(() => e.classList.add("is-gone"), 1400);
  } else {
    S.lyricLines.forEach((l) => {
      const spoke = document.createElement("div");
      spoke.className = "lyric-spoke";
      const el = document.createElement("div");
      el.className = "lyric-line";
      el.textContent = l.s;
      spoke.appendChild(el);
      box.appendChild(spoke);
      S.lyricEls.push({ spoke, el });
    });
  }
  S.lyricActive = -2;
  updateLyricFan(lyricIndexAt(S.lyricLines, audio.currentTime));
  // 首帧先按最终位置画好，再打开过渡，避免"从中心散开"的动画
  void box.offsetWidth;
  requestAnimationFrame(() => box.classList.remove("no-anim"));
}

function updateLyricFan(active) {
  if (active === S.lyricActive) return;
  S.lyricActive = active;
  const n = S.lyricEls.length;
  if (!n) return;

  // 1) 先定字号（字号会影响折行与高度）
  for (let i = 0; i < n; i++) {
    const { el } = S.lyricEls[i];
    const ad = Math.abs(i - active);
    el.style.fontSize = `${Math.max(13, 22 - ad * 2.4)}px`;
    el.style.opacity = ad > 3 ? 0 : String(Math.max(0.05, 1 - ad * 0.26));
    el.classList.toggle("is-active", i === active);
  }
  void S.lyricEls[0].el.offsetHeight; // 强制布局，拿到真实高度

  // 2) 角度排布：整扇约 120°，每句至少 14°，折行的句子再加 9°
  const STEP = 17;
  const WRAP_EXTRA = 9;
  const h = S.lyricEls.map((x) => Math.max(18, x.el.offsetHeight));
  const stepOf = (i) => STEP + (h[i] > 30 ? WRAP_EXTRA : 0);
  const offs = new Array(n).fill(0);
  let acc = 0;
  for (let i = active + 1; i < n; i++) {
    acc += stepOf(i - 1);
    offs[i] = acc;
  }
  acc = 0;
  for (let i = active - 1; i >= 0; i--) {
    acc -= stepOf(i + 1);
    offs[i] = acc;
  }

  // 3) 直接按角度旋转
  for (let i = 0; i < n; i++) {
    const { spoke } = S.lyricEls[i];
    spoke.style.transform = `rotate(${-offs[i]}deg)`;
  }
}


/* ---------------- 次界面：字母索引 / 播放模式 / 底部按钮 ---------------- */
function initialOf(name) {
  const ch = String(name || "").trim()[0] || "#";
  return /[a-zA-Z]/.test(ch) ? ch.toUpperCase() : ch;
}

function buildRails() {
  const ra = $("#railAlbum");
  if (!ra) return;
  ra.innerHTML = "";
  const first = new Map();
  boardIndices(S.board).forEach((i) => {
    const a = S.albums[i];
    if (!a) return;
    const k = initialOf(a.name);
    if (!first.has(k)) first.set(k, i);
  });
  [...first.entries()]
    .sort((x, y) => String(x[0]).localeCompare(String(y[0])))
    .forEach(([k, idx]) => {
      const b = document.createElement("button");
      b.textContent = k;
      b.classList.toggle("is-on", idx === S.album);
      b.addEventListener("click", () => {
        S.album = idx;
        updateSleeves();
        renderList();
      });
      ra.appendChild(b);
    });

  const rt = $("#railTrack");
  if (!rt) return;
  rt.innerHTML = "";
  const cur = S.albums[S.album];
  if (!cur) return;
  const curPos = cur.tracks.indexOf(S.index);
  const firstT = new Map();
  cur.tracks.forEach((ti, pos) => {
    const k = initialOf(S.tracks[ti]?.title);
    if (!firstT.has(k)) firstT.set(k, pos);
  });
  [...firstT.entries()]
    .sort((x, y) => String(x[0]).localeCompare(String(y[0])))
    .forEach(([k, pos]) => {
      const b = document.createElement("button");
      b.textContent = k;
      b.classList.toggle("is-on", pos === curPos);
      b.addEventListener("click", () => scrollListTo(pos));
      rt.appendChild(b);
    });
}

let toastTimer = 0;
function toast(msg) {
  const el = $("#toast");
  if (!el) return;
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.hidden = true;
  }, 1600);
}



/* ---------------- 柜板模型 ----------------
   一张柜板 = 一个专辑序列。柜子的目录结构存 localStorage，
   播放列表界面只显示当前柜板里的专辑。                     */

const BOARD_KEY = "stef.boards";

/* ---- 我的喜欢：固定专辑，不可删除 ---- */
const FAV_UID = "__fav__";
const FAV_COVER_KEY = "stef.favoriteCover";
function favoriteCoverValue() {
  try {
    return localStorage.getItem(FAV_COVER_KEY) || FAV_COVER;
  } catch {
    return FAV_COVER;
  }
}
function saveFavoriteCover(cover) {
  try {
    if (!cover || cover === FAV_COVER) localStorage.removeItem(FAV_COVER_KEY);
    else localStorage.setItem(FAV_COVER_KEY, cover);
  } catch {}
}
const FAV_COVER =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400">
      <defs>
        <linearGradient id="bg" x1="0.1" y1="0" x2="0.9" y2="1">
          <stop offset="0" stop-color="#2a1220"/>
          <stop offset="0.45" stop-color="#5e1b39"/>
          <stop offset="1" stop-color="#b3245c"/>
        </linearGradient>
        <radialGradient id="glow" cx="0.3" cy="0.22" r="0.72">
          <stop offset="0" stop-color="#ff9ec4" stop-opacity="0.55"/>
          <stop offset="1" stop-color="#ff9ec4" stop-opacity="0"/>
        </radialGradient>
        <linearGradient id="glass" x1="0.2" y1="0" x2="0.8" y2="1">
          <stop offset="0" stop-color="#ffffff" stop-opacity="0.42"/>
          <stop offset="0.5" stop-color="#ffe1ee" stop-opacity="0.22"/>
          <stop offset="1" stop-color="#ffffff" stop-opacity="0.12"/>
        </linearGradient>
        <linearGradient id="rim" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#ffffff" stop-opacity="0.85"/>
          <stop offset="0.45" stop-color="#ffd0e2" stop-opacity="0.25"/>
          <stop offset="1" stop-color="#ff9ec4" stop-opacity="0.45"/>
        </linearGradient>
        <filter id="soft" x="-25%" y="-25%" width="150%" height="150%">
          <feGaussianBlur stdDeviation="7"/>
        </filter>
        <filter id="frost" x="-20%" y="-20%" width="140%" height="140%">
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="3" seed="7" result="n"/>
          <feColorMatrix in="n" type="saturate" values="0" result="mono"/>
          <feComponentTransfer in="mono" result="grain">
            <feFuncA type="linear" slope="0.16"/>
          </feComponentTransfer>
          <feComposite in="grain" in2="SourceGraphic" operator="in" result="frost"/>
          <feMerge>
            <feMergeNode in="SourceGraphic"/>
            <feMergeNode in="frost"/>
          </feMerge>
        </filter>
      </defs>

      <rect width="400" height="400" fill="url(#bg)"/>
      <rect width="400" height="400" fill="url(#glow)"/>

      <!-- 心形外发光 -->
      <path d="M200 306 C 116 244, 74 198, 74 152 C 74 114, 104 88, 138 88
               C 166 88, 186 104, 200 126 C 214 104, 234 88, 262 88
               C 296 88, 326 114, 326 152 C 326 198, 284 244, 200 306 Z"
            fill="#ff6fa5" opacity="0.55" filter="url(#soft)"/>

      <!-- 磨砂玻璃心 -->
      <g filter="url(#frost)">
        <path d="M200 300 C 120 240, 80 196, 80 152 C 80 116, 108 92, 140 92
                 C 166 92, 186 106, 200 128 C 214 106, 234 92, 260 92
                 C 292 92, 320 116, 320 152 C 320 196, 280 240, 200 300 Z"
              fill="url(#glass)"/>
      </g>

      <!-- 高光边 -->
      <path d="M200 300 C 120 240, 80 196, 80 152 C 80 116, 108 92, 140 92
               C 166 92, 186 106, 200 128 C 214 106, 234 92, 260 92
               C 292 92, 320 116, 320 152 C 320 196, 280 240, 200 300 Z"
            fill="none" stroke="url(#rim)" stroke-width="3.5"/>

      <!-- 左上玻璃反光 -->
      <path d="M150 118 C 128 128, 112 146, 106 166 C 118 142, 134 126, 156 118 Z"
            fill="#ffffff" opacity="0.6"/>

      <text x="200" y="352" text-anchor="middle" font-family="Segoe UI, sans-serif"
            font-size="19" letter-spacing="4" fill="#ffffff" opacity="0.75">MY FAVORITES</text>
    </svg>`,
  );

function ensureFavorites() {
  let idx = S.albums.findIndex((a) => a.favorite);
  if (idx < 0) {
    S.albums.push({
      name: "我的喜欢",
      artist: "StefMusic",
      cover: favoriteCoverValue(),
      tracks: [],
      favorite: true,
      uid: FAV_UID,
    });
    idx = S.albums.length - 1;
  }
  const a = S.albums[idx];
  a.favorite = true;
  a.uid = FAV_UID;
  a.cover = favoriteCoverValue();
  // 保证它出现在第一张柜板（柜板里存的是专辑名）
  const NAME = "我的喜欢";
  S.boards.forEach((b) => {
    b.albums = b.albums.filter((n) => typeof n === "string");
  });
  const anywhere = S.boards.some((b) => b.albums.includes(NAME));
  if (!anywhere) {
    if (!S.boards.length) S.boards.push({ name: "柜板 1", albums: [] });
    S.boards[0].albums.unshift(NAME);
  }
  return idx;
}

const LIKES_KEY = "stef.liked";
const EDITS_KEY = "stef.albumEdits";

function loadLikes() {
  try {
    const arr = JSON.parse(localStorage.getItem(LIKES_KEY) || "[]");
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}
function saveLikes() {
  try {
    localStorage.setItem(LIKES_KEY, JSON.stringify([...S.liked]));
  } catch {}
}

/** 收藏专辑完全由 S.liked 派生，重启后不再丢失。 */
function syncFavorites() {
  const idx = ensureFavorites();
  const a = S.albums[idx];
  a.tracks = S.tracks.map((t, i) => (S.liked.has(t.id) ? i : -1)).filter((i) => i >= 0);
  a.cover = favoriteCoverValue();
  saveBoards();
  if (stage.classList.contains("cabinet-open")) renderCabinet();
  if (stage.classList.contains("list-open")) buildSleeves();
}

function saveBoards() {
  try {
    localStorage.setItem(BOARD_KEY, JSON.stringify(S.boards));
  } catch {}
}
function saveHiddenAlbums() {
  try {
    localStorage.setItem("stef.hiddenAlbums", JSON.stringify([...S.hiddenAlbums]));
  } catch {}
}

function loadBoards() {
  try {
    const raw = localStorage.getItem(BOARD_KEY);
    if (!raw) return null;
    const arr = JSON.parse(raw);
    return Array.isArray(arr) && arr.length ? arr : null;
  } catch {
    return null;
  }
}

/* ---- 专辑编辑持久化：改过的名称 / 封面 / 唱片颜色 / 曲目顺序 ----
 * 以“原始专辑名”为 key。库内专辑改名后仍能找到同一条记录，不会每次启动还原。 */
function loadAlbumEdits() {
  try {
    const arr = JSON.parse(localStorage.getItem(EDITS_KEY) || "[]");
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}
function saveAlbumEdits(edits) {
  try {
    localStorage.setItem(EDITS_KEY, JSON.stringify(edits));
  } catch {}
}

function applyAlbumEdits() {
  for (const e of loadAlbumEdits()) {
    let tracks = (e.tracks || [])
      .map((k) => S.tracks.findIndex((t) => albumKey(t) === k))
      .filter((i) => i >= 0);
    if (!e.orderCustom) tracks = sortAlbumTracks(tracks, S.tracks);
    let ai = S.albums.findIndex(
      (a) => a.editKey === e.key || a.name === e.key || a.name === e.name,
    );
    if (ai >= 0 && S.albums[ai].favorite) continue;
    const meta = {
      name: e.name,
      artist: e.artist || "",
      cover: e.cover || "",
      color: e.color || "",
      tracks,
      orderCustom: !!e.orderCustom,
      editKey: e.key,
    };
    if (ai >= 0) Object.assign(S.albums[ai], meta);
    else S.albums.push(meta);
  }
}

function persistAlbumEdit(album) {
  const key = album.editKey || album.name;
  const edits = loadAlbumEdits();
  const rec = {
    key,
    name: album.name,
    artist: album.artist || "",
    cover: album.cover || "",
    color: album.color || "",
    tracks: album.tracks.map((i) => albumKey(S.tracks[i])).filter(Boolean),
    orderCustom: !!album.orderCustom,
  };
  const at = edits.findIndex((e) => e.key === key || e.name === album.name);
  if (at >= 0) edits[at] = rec;
  else edits.push(rec);
  saveAlbumEdits(edits);
  album.editKey = key;
}

function initBoards() {
  const names = S.albums.map((a) => a.name);
  const saved = loadBoards();
  if (saved) {
    const known = new Set(names);
    S.boards = saved.map((b) => ({
      name: String(b.name || "柜板"),
      albums: (Array.isArray(b.albums) ? b.albums : []).filter((n) => known.has(n)),
    }));
    const placed = new Set(S.boards.flatMap((b) => b.albums));
    const rest = names.filter((n) => !placed.has(n) && !S.hiddenAlbums.has(n));
    if (!S.boards.length) S.boards.push({ name: "默认", albums: [] });
    if (rest.length) {
      let def = S.boards.find((b) => b.name === "默认");
      if (!def) {
        def = { name: "默认", albums: [] };
        S.boards.push(def);
      }
      rest.forEach((n) => {
        if (!def.albums.includes(n)) def.albums.push(n);
      });
    }
  } else {
    const demoOnly = S.tracks.length > 0 && S.tracks.every((t) => t.demo);
    if (demoOnly) {
      // 首次启动的演示库：只保留一个置顶的默认柜子，三首测试音乐都在这里。
      S.boards = [{ name: "默认", albums: names }];
    } else {
      const per = Math.max(1, Math.ceil(names.length / 3) || 1);
      S.boards = [];
      for (let i = 0; i < names.length; i += per) {
        S.boards.push({ name: `柜板 ${S.boards.length + 1}`, albums: names.slice(i, i + per) });
      }
    }
    if (!S.boards.length) S.boards = [{ name: "柜板 1", albums: [] }];
  }
  S.boards.forEach((b) => {
    if (!b.uid) b.uid = `b${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  });
  if (S.board >= S.boards.length) S.board = 0;
  saveBoards();
}

/* 某张柜板里的专辑，转成 S.albums 的下标数组 */
function boardIndices(bi) {
  const b = S.boards[bi];
  if (!b) return [];
  return b.albums.map((n) => S.albums.findIndex((a) => a.name === n)).filter((i) => i >= 0);
}

/* 把专辑名从所有柜板里摘掉 */
function detachAlbum(name) {
  S.boards.forEach((b) => {
    b.albums = b.albums.filter((n) => n !== name);
  });
}

function moveAlbum(name, toBoard, beforeName) {
  detachAlbum(name);
  const b = S.boards[toBoard];
  if (!b) return;
  const at = beforeName ? b.albums.indexOf(beforeName) : -1;
  if (at >= 0) b.albums.splice(at, 0, name);
  else b.albums.push(name);
  saveBoards();
}

/* ---------------- 柜子界面 ---------------- */

/* ---------- FLIP：柜板/封面位移补间 ---------- */
function cabinetFlip(mutate) {
  const before = new Map();
  document.querySelectorAll("#cabShelves .cab-shelf").forEach((el) => {
    before.set("b" + (el.dataset.uid || el.dataset.board), el.getBoundingClientRect());
  });
  document.querySelectorAll("#cabShelves .cab-sleeve").forEach((el) => {
    before.set("a" + el.dataset.album, el.getBoundingClientRect());
  });

  mutate();

  const animate = (key, el) => {
    const b = before.get(key);
    if (!b) return;
    const a = el.getBoundingClientRect();
    const dx = b.left - a.left;
    const dy = b.top - a.top;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
    el.animate(
      [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "translate(0, 0)" }],
      { duration: 340, easing: "cubic-bezier(0.22, 0.8, 0.25, 1)" },
    );
  };
  document.querySelectorAll("#cabShelves .cab-shelf").forEach((el) => {
    animate("b" + (el.dataset.uid || el.dataset.board), el);
  });
  document.querySelectorAll("#cabShelves .cab-sleeve").forEach((el) => {
    animate("a" + el.dataset.album, el);
  });
}

function renderCabinet() {
  const box = $("#cabShelves");
  if (!box) return;
  clearCoverNodes(box);

  if (!S.albums.length) {
    const e = document.createElement("div");
    e.className = "cab-empty";
    e.textContent = "还没有专辑，先选择音乐文件夹";
    box.appendChild(e);
    return;
  }

  S.boards.forEach((board, bi) => {
    const shelf = document.createElement("div");
    shelf.className = "cab-shelf";
    shelf.dataset.board = String(bi);
    shelf.dataset.uid = board.uid || String(bi);
    shelf.classList.toggle("is-current", bi === S.board);

    const label = document.createElement("div");
    label.className = "cab-shelf-name";
    label.textContent = board.name;
    label.title = "拖动可调整柜子顺序";
    const fold = document.createElement("button");
    fold.className = "cab-fold";
    fold.textContent = "▾";
    fold.title = "折叠 / 展开";
    fold.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const uid = board.uid || String(bi);
      const at = S.folded.indexOf(uid);
      if (at >= 0) S.folded.splice(at, 1);
      else S.folded.push(uid);
      try { localStorage.setItem("stef.folded", JSON.stringify(S.folded)); } catch {}
      shelf.classList.toggle("is-folded", S.folded.includes(uid));
    });
    label.appendChild(fold);
    if (S.folded.includes(board.uid || String(bi))) shelf.classList.add("is-folded");
    shelf.appendChild(label);
    bindShelfDrag(label, bi);

    const items = document.createElement("div");
    items.className = "cab-shelf-items";
    boardIndices(bi).forEach((ai) => {
      const a = S.albums[ai];
      if (!a) return;
      const el = document.createElement("div");
      el.className = "cab-sleeve";
      el.classList.toggle("is-current", ai === S.album);
      el.dataset.album = a.name;
      el.dataset.albumIndex = String(ai);
      el.dataset.board = String(bi);
      el.title = a.name;

      const img = document.createElement("img");
      img.alt = "";
      img.draggable = false;
      img.loading = "lazy";
      img.decoding = "async";
      setCover(img, a.cover, 192, true);
      const nm = document.createElement("span");
      nm.className = "cs-name";
      nm.textContent = a.name;
      el.append(img, nm);
      if (S.organize) {
        const chk = document.createElement("span");
        chk.className = "cab-check";
        el.appendChild(chk);
        el.classList.toggle("is-org-sel", S.orgSel.includes(ai));
      }

      bindSleeve(el, a, ai, bi);
      items.appendChild(el);
    });
    shelf.appendChild(items);
    bindShelf(shelf, bi);
    box.appendChild(shelf);
  });

  const rc = $("#railCab");
  if (rc) {
    rc.innerHTML = "";
    S.boards.forEach((b, bi) => {
      const btn = document.createElement("button");
      btn.textContent = String(bi + 1);
      btn.classList.toggle("is-on", bi === S.board);
      btn.title = b.name;
      btn.addEventListener("click", () => gotoBoard(bi));
      rc.appendChild(btn);
    });
  }

  const box2 = $("#cabShelves");
  if (box2 && !box2.dataset.bound) {
    box2.dataset.bound = "1";
    box2.addEventListener("scroll", () => {
      box2.classList.toggle("is-scrolled", box2.scrollTop > 4);
    });
  }

  const sub = $("#cabSub");
  if (sub) sub.textContent = `${S.boards.length} 个柜子 · ${S.albums.length} 张专辑`;
}

function gotoBoard(bi, albumIndex) {
  const list = boardIndices(bi);
  if (!list.length) {
    toast("这张柜板是空的");
    return;
  }
  S.board = bi;
  S.album = albumIndex != null && list.includes(albumIndex) ? albumIndex : list[0];
  rebuildSleeves();
  saveBoards();
  openList(S.album);
}

function rebuildSleeves() {
  buildSleeves();
}

/* ---------- 封面：点击导航 / 拖动实时换位 / 右键 ---------- */
function bindSleeve(el, album, ai, bi) {
  if (S.organize) {
    bindOrgSleeve(el, ai);
    return;
  }
  let sx = 0;
  let sy = 0;
  let armed = false;

  el.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    sx = e.clientX;
    sy = e.clientY;
    armed = true;
  });

  el.addEventListener("pointermove", (e) => {
    if (!armed) return;
    if (Math.hypot(e.clientX - sx, e.clientY - sy) < 6) return;
    armed = false;
    startSleeveDrag(album.name, e);
  });

  el.addEventListener("pointerup", () => {
    armed = false;
  });

  el.addEventListener("pointercancel", () => {
    armed = false;
  });

  el.addEventListener("click", () => {
    if (S.dragging) return;
    S.board = bi;
    S.album = ai;
    rebuildSleeves();
    saveBoards();
    openList(ai);
  });

  el.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    e.stopPropagation();
    showCtxMenu(e.clientX, e.clientY, [
      { label: "打开这张专辑", run: () => { S.board = bi; S.album = ai; rebuildSleeves(); openList(ai); } },
      { label: "移动到上一个柜子", run: () => { if (bi > 0) { moveAlbum(album.name, bi - 1, null); renderCabinet(); } } },
      { label: "移动到下一个柜子", run: () => { if (bi < S.boards.length - 1) { moveAlbum(album.name, bi + 1, null); renderCabinet(); } } },
      {
        label: "从柜子移除",
        danger: true,
        run: () => { detachAlbum(album.name); saveBoards(); renderCabinet(); },
      },
    ]);
  });
}

function bindOrgSleeve(el, ai) {
  let sx = 0;
  let sy = 0;
  let armed = false;
  el.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    sx = e.clientX;
    sy = e.clientY;
    armed = true;
  });
  el.addEventListener("pointermove", (e) => {
    if (!armed) return;
    if (Math.hypot(e.clientX - sx, e.clientY - sy) < 6) return;
    armed = false;
    if (!S.orgSel.includes(ai)) toggleOrgSelection(ai, true);
    startOrgDrag(e);
  });
  el.addEventListener("pointerup", (e) => {
    if (!armed) return;
    armed = false;
    if (e.shiftKey && S.orgAnchor != null) selectOrgRange(S.orgAnchor, ai);
    else toggleOrgSelection(ai);
  });
  el.addEventListener("pointercancel", () => {
    armed = false;
  });
}

function orgSelectedNames() {
  return S.orgSel.map((ai) => S.albums[ai]?.name).filter(Boolean);
}

function startOrgDrag(ev) {
  const names = orgSelectedNames();
  if (!names.length) return;
  const cards = [...document.querySelectorAll(".cab-sleeve")].filter((el) =>
    names.includes(el.dataset.album),
  );
  if (!cards.length) return;
  const base = cards[0].getBoundingClientRect();
  const ghost = document.createElement("div");
  ghost.className = "org-drag-ghost";
  const w = base.width;
  const h = base.height;
  S.orgSel.forEach((ai, i) => {
    const card = document.createElement("div");
    card.className = "org-drag-card";
    card.style.width = `${w}px`;
    card.style.height = `${h}px`;
    card.style.left = `${i * 9}px`;
    card.style.top = `${i * 7}px`;
    const cover = S.albums[ai]?.cover;
    if (cover) card.style.backgroundImage = `url("${cover}")`;
    ghost.appendChild(card);
  });
  const count = document.createElement("span");
  count.className = "org-drag-count";
  count.textContent = String(S.orgSel.length);
  ghost.appendChild(count);
  ghost.style.width = `${w + (S.orgSel.length - 1) * 9}px`;
  ghost.style.height = `${h + (S.orgSel.length - 1) * 7}px`;
  document.body.appendChild(ghost);

  const gap = document.createElement("div");
  gap.className = "drop-gap";
  gap.style.width = `${w}px`;
  const boxEl = $("#cabShelves");
  let lastY = ev.clientY;
  let raf = 0;
  const autoScroll = () => {
    if (!boxEl) return;
    const r = boxEl.getBoundingClientRect();
    if (lastY < r.top + 80) boxEl.scrollTop -= 12;
    else if (lastY > r.bottom - 80) boxEl.scrollTop += 12;
    raf = requestAnimationFrame(autoScroll);
  };
  raf = requestAnimationFrame(autoScroll);

  const moveGhost = (x, y) => {
    ghost.style.transform = `translate(${x - w / 2}px, ${y - h / 2}px)`;
  };
  moveGhost(ev.clientX, ev.clientY);
  cards.forEach((el) => el.classList.add("is-org-dim"));
  document.body.classList.add("cab-dragging");

  const placeGap = (x, y) => {
    const under = document.elementFromPoint(x, y);
    const shelf = under?.closest?.(".cab-shelf");
    if (!shelf) return;
    const items = shelf.querySelector(".cab-shelf-items");
    if (!items) return;
    const covers = [...items.querySelectorAll(".cab-sleeve:not(.is-org-dim)")];
    let before = null;
    for (const c of covers) {
      const r = c.getBoundingClientRect();
      const sameRow = y < r.top + r.height / 2 + 12 && y > r.top - 20;
      if (sameRow ? x < r.left + r.width / 2 : y < r.top + r.height / 2) {
        before = c;
        break;
      }
    }
    if (before) items.insertBefore(gap, before);
    else items.appendChild(gap);
  };

  const onMove = (e) => {
    lastY = e.clientY;
    moveGhost(e.clientX, e.clientY);
    placeGap(e.clientX, e.clientY);
  };
  const onUp = () => {
    cancelAnimationFrame(raf);
    document.removeEventListener("pointermove", onMove);
    document.removeEventListener("pointerup", onUp);
    document.body.classList.remove("cab-dragging");
    ghost.remove();
    cards.forEach((el) => el.classList.remove("is-org-dim"));
    const shelf = gap.closest(".cab-shelf");
    if (shelf) {
      const bi = Number(shelf.dataset.board);
      const after = gap.nextElementSibling;
      let next = after;
      while (next && next.classList?.contains("is-org-dim")) next = next.nextElementSibling;
      const beforeName =
        next && next.classList.contains("cab-sleeve") ? next.dataset.album : null;
      gap.remove();
      cabinetFlip(() => {
        names.forEach((n) => detachAlbum(n));
        const target = S.boards[bi];
        if (!target) return;
        let at = beforeName ? target.albums.indexOf(beforeName) : -1;
        if (at < 0) at = target.albums.length;
        names.forEach((n, i) => target.albums.splice(at + i, 0, n));
        renderCabinet();
      });
    } else {
      gap.remove();
      renderCabinet();
    }
    S.dragging = null;
    saveBoards();
  };
  S.dragging = names.join("|");
  document.addEventListener("pointermove", onMove);
  document.addEventListener("pointerup", onUp);
}

function bindOrgMarquee() {
  const box = $("#cabShelves");
  if (!box || box.dataset.orgBound) return;
  box.dataset.orgBound = "1";
  let start = null;
  let marquee = null;
  let moved = false;
  const cleanup = () => {
    document.removeEventListener("pointermove", onMove);
    document.removeEventListener("pointerup", onUp);
    if (marquee) marquee.remove();
    marquee = null;
    start = null;
  };
  const onMove = (e) => {
    if (!start || !marquee) return;
    if (!moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 4) return;
    moved = true;
    const l = Math.min(start.x, e.clientX);
    const t = Math.min(start.y, e.clientY);
    Object.assign(marquee.style, {
      display: "block",
      left: `${l}px`,
      top: `${t}px`,
      width: `${Math.abs(e.clientX - start.x)}px`,
      height: `${Math.abs(e.clientY - start.y)}px`,
    });
  };
  const onUp = (e) => {
    if (marquee && moved) {
      const l = Math.min(start.x, e.clientX);
      const t = Math.min(start.y, e.clientY);
      const r = Math.max(start.x, e.clientX);
      const b = Math.max(start.y, e.clientY);
      document.querySelectorAll(".cab-sleeve").forEach((el) => {
        const cr = el.getBoundingClientRect();
        const hit = cr.left < r && cr.right > l && cr.top < b && cr.bottom > t;
        if (hit) toggleOrgSelection(Number(el.dataset.albumIndex));
      });
      S.orgAnchor = null;
    } else if (marquee && !moved) {
      clearOrgSelection();
    }
    cleanup();
  };
  box.addEventListener("pointerdown", (e) => {
    if (!S.organize || e.button !== 0) return;
    if (e.target.closest(".cab-sleeve,.cab-fold,.cab-shelf-name")) return;
    start = { x: e.clientX, y: e.clientY };
    moved = false;
    marquee = document.createElement("div");
    marquee.className = "org-marquee";
    marquee.style.display = "none";
    document.body.appendChild(marquee);
    document.addEventListener("pointermove", onMove);
    document.addEventListener("pointerup", onUp);
    e.preventDefault();
  });
}

/* 拖动：虚影严格跟随指针，其余封面闭合，落到缝隙高亮，松手插入 */
function startSleeveDrag(name, ev) {
  const src = [...document.querySelectorAll(".cab-sleeve")].find((x) => x.dataset.album === name);
  if (!src) return;
  const rect = src.getBoundingClientRect();

  const ghost = src.cloneNode(true);
  ghost.classList.add("is-ghost");
  ghost.classList.remove("is-current");
  ghost.style.width = `${rect.width}px`;
  ghost.style.height = `${rect.height}px`;
  ghost.style.left = "0";
  ghost.style.top = "0";
  document.body.appendChild(ghost);

  const gap = document.createElement("div");
  gap.className = "drop-gap";

  src.remove(); // 让出空隙，其它封面自动靠拢
  S.dragging = name;
  document.body.classList.add("cab-dragging");

  let lastY = ev.clientY;
  const boxEl = $("#cabShelves");
  let raf = 0;
  const autoScroll = () => {
    if (!boxEl) return;
    const r = boxEl.getBoundingClientRect();
    if (lastY < r.top + 80) boxEl.scrollTop -= 12;
    else if (lastY > r.bottom - 80) boxEl.scrollTop += 12;
    raf = requestAnimationFrame(autoScroll);
  };
  raf = requestAnimationFrame(autoScroll);

  const kS = stage.getBoundingClientRect().width / 1200;
  ghost.style.setProperty("--ghost-scale", String(kS));
  const moveGhost = (x, y) => {
    ghost.style.transform = `translate(${x - (rect.width * kS) / 2}px, ${y - (rect.height * kS) / 2}px) scale(${kS}) rotate(-1.5deg)`;
  };
  moveGhost(ev.clientX, ev.clientY);

  const placeGap = (x, y) => {
    const beforeRects = new Map();
    document.querySelectorAll("#cabShelves .cab-sleeve").forEach((el) => {
      beforeRects.set(el.dataset.album, el.getBoundingClientRect());
    });
    setTimeout(() => {
      document.querySelectorAll("#cabShelves .cab-sleeve").forEach((el) => {
        const b = beforeRects.get(el.dataset.album);
        if (!b) return;
        const a = el.getBoundingClientRect();
        const dx = b.left - a.left;
        const dy = b.top - a.top;
        if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
        el.animate(
          [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "translate(0,0)" }],
          { duration: 210, easing: "cubic-bezier(.22,.8,.25,1)" },
        );
      });
    }, 0);
    const under = document.elementFromPoint(x, y);
    const shelf = under?.closest?.(".cab-shelf");
    if (!shelf) return;
    const items = shelf.querySelector(".cab-shelf-items");
    if (!items) return;
    const covers = [...items.querySelectorAll(".cab-sleeve")];
    let before = null;
    for (const c of covers) {
      const r = c.getBoundingClientRect();
      const midY = r.top + r.height / 2;
      const sameRow = y < midY + r.height / 2 && y > r.top - 20;
      if (sameRow ? x < r.left + r.width / 2 : y < r.top + r.height / 2) {
        before = c;
        break;
      }
    }
    if (before) items.insertBefore(gap, before);
    else items.appendChild(gap);
  };

  const onMove = (e) => {
    lastY = e.clientY;
    moveGhost(e.clientX, e.clientY);
    placeGap(e.clientX, e.clientY);
  };

  const onUp = () => {
    cancelAnimationFrame(raf);
    document.removeEventListener("pointermove", onMove);
    document.removeEventListener("pointerup", onUp);
    document.body.classList.remove("cab-dragging");
    ghost.remove();

    const shelf = gap.closest(".cab-shelf");
    if (shelf) {
      const bi = Number(shelf.dataset.board);
      const items = gap.parentElement;
      const after = gap.nextElementSibling;
      const beforeName = after && after.classList.contains("cab-sleeve") ? after.dataset.album : null;
      gap.remove();
      cabinetFlip(() => {
        moveAlbum(name, bi, beforeName);
        renderCabinet();
      });
    } else {
      renderCabinet();
    }
    S.dragging = null;
    saveBoards();
  };

  document.addEventListener("pointermove", onMove);
  document.addEventListener("pointerup", onUp);
}

/* ---------- 柜板标题：整板拖动（跟随指针 + 缝隙占位） ---------- */
function bindShelfDrag(label, bi) {
  let sx = 0;
  let sy = 0;
  let armed = false;

  label.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    sx = e.clientX;
    sy = e.clientY;
    armed = true;
    const onMove = (ev) => {
      if (!armed) return;
      if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) return;
      armed = false;
      document.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerup", onUp);
      startBoardDrag(bi, ev);
    };
    const onUp = () => {
      armed = false;
      document.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerup", onUp);
    };
    document.addEventListener("pointermove", onMove);
    document.addEventListener("pointerup", onUp);
  });
}

function startBoardDrag(bi, ev) {
  const box = $("#cabShelves");
  const shelf = box?.querySelector(`.cab-shelf[data-board="${bi}"]`);
  if (!shelf) return;
  const rect = shelf.getBoundingClientRect();

  const ghost = shelf.cloneNode(true);
  ghost.classList.add("is-ghost-board");
  const kBoard = stage.getBoundingClientRect().width / 1200;
  ghost.style.width = `${rect.width / kBoard}px`;
  ghost.style.height = `${rect.height / kBoard}px`;
  ghost.style.left = "0";
  ghost.style.top = "0";
  ghost.style.setProperty("--ghost-scale", String(kBoard));
  document.body.appendChild(ghost);

  const gap = document.createElement("div");
  gap.className = "drop-gap-board";

  box.insertBefore(gap, shelf);
  shelf.remove();
  document.body.classList.add("cab-dragging");

  const kScale = stage.getBoundingClientRect().width / 1200;
  ghost.style.setProperty("--ghost-scale", String(kScale));
  const moveGhost = (x, y) => {
    ghost.style.left = `${x - (rect.width * kScale) / 2}px`;
    ghost.style.top = `${y - (rect.height * kScale) / 2}px`;
  };
  moveGhost(ev.clientX, ev.clientY);

  let lastPlace = 0;
  const placeGap = (x, y) => {
    const beforeRects = new Map();
    document.querySelectorAll("#cabShelves .cab-sleeve").forEach((el) => {
      beforeRects.set(el.dataset.album, el.getBoundingClientRect());
    });
    setTimeout(() => {
      document.querySelectorAll("#cabShelves .cab-sleeve").forEach((el) => {
        const b = beforeRects.get(el.dataset.album);
        if (!b) return;
        const a = el.getBoundingClientRect();
        const dx = b.left - a.left;
        const dy = b.top - a.top;
        if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
        el.animate(
          [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "translate(0,0)" }],
          { duration: 210, easing: "cubic-bezier(.22,.8,.25,1)" },
        );
      });
    }, 0);
    const nowT = performance.now();
    if (nowT - lastPlace < 90) return;
    lastPlace = nowT;
    const under = document.elementFromPoint(x, y);
    const target = under?.closest?.(".cab-shelf");
    if (target && target !== ghost) {
      const r = target.getBoundingClientRect();
      if (y < r.top + r.height / 2) box.insertBefore(gap, target);
      else box.insertBefore(gap, target.nextSibling);
    } else if (!target) {
      box.appendChild(gap);
    }
  };

  let lastY = ev.clientY;
  let raf2 = 0;
  const autoScroll2 = () => {
    const r = box.getBoundingClientRect();
    if (lastY < r.top + 80) box.scrollTop -= 12;
    else if (lastY > r.bottom - 80) box.scrollTop += 12;
    raf2 = requestAnimationFrame(autoScroll2);
  };
  raf2 = requestAnimationFrame(autoScroll2);

  const onMove = (e) => {
    lastY = e.clientY;
    moveGhost(e.clientX, e.clientY);
    placeGap(e.clientX, e.clientY);
  };

  const onUp = () => {
    cancelAnimationFrame(raf2);
    document.removeEventListener("pointermove", onMove);
    document.removeEventListener("pointerup", onUp);
    document.body.classList.remove("cab-dragging");
    ghost.remove();

    const kids = [...box.children];
    const targetIdx = kids.indexOf(gap);
    gap.remove();

    cabinetFlip(() => {
      const [moved] = S.boards.splice(bi, 1);
      const idx = Math.max(0, Math.min(targetIdx, S.boards.length));
      S.boards.splice(idx, 0, moved);
      if (S.board === bi) S.board = idx;
      saveBoards();
      renderCabinet();
    });
  };

  document.addEventListener("pointermove", onMove);
  document.addEventListener("pointerup", onUp);
}

/* ---------- 柜板：点空白进入 / 右键管理 ---------- */
function deleteBoard(bi) {
  if (S.boards.length <= 1) {
    toast("至少要保留一张柜板");
    return;
  }
  const b = S.boards[bi];
  if (!b) return;
  const count = b.albums.length;
  const ok = confirm(
    `确定删除「${b.name}」吗？\n其中 ${count} 张专辑会被移到相邻柜板，不会丢失。`,
  );
  if (!ok) return;
  cabinetFlip(() => {
    const [gone] = S.boards.splice(bi, 1);
    const to = S.boards[Math.min(bi, S.boards.length - 1)];
    if (to) to.albums.push(...gone.albums);
    if (S.board >= S.boards.length) S.board = S.boards.length - 1;
    S.orgSel = [];
    S.orgAnchor = null;
    saveBoards();
    renderCabinet();
  });
  toast(`已删除「${b.name}」，${count} 张专辑已移到相邻柜板`);
}

function bindShelf(shelf, bi) {
  shelf.addEventListener("click", (e) => {
    if (S.organize) return;
    if (e.target.closest(".cab-sleeve") || e.target.closest(".cab-shelf-name")) return;
    gotoBoard(bi);
  });

  shelf.addEventListener("contextmenu", (e) => {
    if (e.target.closest(".cab-sleeve")) return;
    e.preventDefault();
    e.stopPropagation();
    if (S.organize) {
      showCtxMenu(e.clientX, e.clientY, [
        { label: "进入这个柜子", run: () => { setOrganize(false); gotoBoard(bi); } },
        {
          label: "重命名柜子",
          run: () => {
            const n = prompt("柜板名称", S.boards[bi].name);
            if (n != null && n.trim()) {
              S.boards[bi].name = n.trim();
              saveBoards();
              renderCabinet();
            }
          },
        },
        { label: "删除这个柜子", danger: true, run: () => deleteBoard(bi) },
      ]);
      return;
    }
    showCtxMenu(e.clientX, e.clientY, [
      { label: "整理柜子", run: () => setOrganize(true) },
      { label: "进入这个柜子", run: () => gotoBoard(bi) },
      {
        label: "在底部新建柜子",
        run: () => {
          cabinetFlip(() => {
            S.boards.push({ uid: `b${Date.now().toString(36)}`, name: `柜板 ${S.boards.length + 1}`, albums: [] });
            saveBoards();
            renderCabinet();
          });
          setTimeout(() => {
            const box = $("#cabShelves");
            box.scrollTop = box.scrollHeight;
          }, 40);
        },
      },
      {
        label: "重命名柜子",
        run: () => {
          const n = prompt("柜板名称", S.boards[bi].name);
          if (n != null && n.trim()) {
            S.boards[bi].name = n.trim();
            saveBoards();
            renderCabinet();
          }
        },
      },
      { label: "删除这个柜子", danger: true, run: () => deleteBoard(bi) },
    ]);
  });
}

/* ---------- 右键菜单 ---------- */
let ctxEl = null;
function showCtxMenu(x, y, items) {
  hideCtxMenu();
  ctxEl = document.createElement("div");
  ctxEl.className = "ctx-menu";
  items.forEach((it) => {
    const b = document.createElement("button");
    b.textContent = it.label;
    if (it.danger) b.classList.add("is-danger");
    b.addEventListener("click", () => {
      hideCtxMenu();
      it.run();
    });
    ctxEl.appendChild(b);
  });
  document.body.appendChild(ctxEl);
  const r = ctxEl.getBoundingClientRect();
  const vv = window.visualViewport;
  const vw = vv?.width || window.innerWidth;
  const vh = vv?.height || window.innerHeight;
  ctxEl.style.left = `${Math.max(8, Math.min(x, vw - r.width - 8))}px`;
  ctxEl.style.top = `${Math.max(8, Math.min(y, vh - r.height - 8))}px`;
}
function hideCtxMenu() {
  if (ctxEl) {
    ctxEl.remove();
    ctxEl = null;
  }
}

function playerContextMenuItems() {
  const en = S.lang === "en";
  return [
    { label: en ? "Previous" : "上一首", run: () => step(-1) },
    {
      label: en ? (S.playing ? "Pause" : "Play") : (S.playing ? "暂停" : "播放"),
      run: () => togglePlay(),
    },
    { label: en ? "Next" : "下一首", run: () => step(1) },
    { label: en ? "Search" : "搜索", run: () => openSearchFromContextMenu() },
    {
      label: en ? "Like" : "喜欢",
      run: () => {
        if (S.tracks.length) $("#btnLike")?.click();
      },
    },
    {
      label: en ? "Settings" : "设置",
      run: () => {
        openMine();
        setMinePage("settings");
      },
    },
    {
      label: en ? "Support" : "支持",
      run: () => {
        openMine();
        setMinePage("support");
      },
    },
  ];
}

function openSearchFromContextMenu() {
  if (S.searchOpen) {
    $("#searchInput")?.focus();
    return;
  }
  if (stage.classList.contains("mine-open")) closeMine();
  if (stage.classList.contains("edit-open")) closeEditPanel();
  if (stage.classList.contains("synth-open")) closeSynthPanel();
  if (stage.classList.contains("orn-open")) closeOrnPanel();
  if (!stage.classList.contains("list-open")) {
    openList(S.album >= 0 ? S.album : undefined);
  }
  setTimeout(() => {
    if (!S.searchOpen) openSearch();
  }, 30);
}

/* 左上角导航键：面板打开时是返回，关闭时显示上次进入的界面 */
function setNavButton(open) {
  const btn = $("#btnList");
  if (!btn) return;
  const ico = btn.querySelector(".ico");
  if (open) {
    btn.classList.add("is-active");
    btn.title = "返回 (Tab)";
    if (ico) ico.innerHTML = icons.back;
  } else {
    btn.classList.remove("is-active");
    btn.title = "播放列表 (Tab)";
    if (ico) ico.innerHTML = icons.list;
  }
}

/** 专辑序列下方的按钮：列表里编辑当前专辑，柜子里新建专辑 */
function setAlbumActionButton() {
  const btn = $("#btnNewAlbum");
  if (!btn) return;
  const inCabinet = stage.classList.contains("cabinet-open");
  const ico = btn.querySelector(".ico");
  btn.title = inCabinet ? "新建专辑 (V)" : "编辑当前专辑 (V)";
  btn.dataset.mode = inCabinet ? "new" : "edit";
  if (ico) ico.innerHTML = inCabinet ? icons.plus : icons.pencil;
}

function editCurrentAlbum() {
  const a = S.albums[S.album];
  if (!a) {
    toast("无可编辑专辑");
    return;
  }
  openEditPanel("edit", S.album);
}

function searchAllCabinetTracks() {
  const seen = new Set();
  const out = [];
  S.boards.forEach((board) => {
    board.albums.forEach((name) => {
      const ai = S.albums.findIndex((a) => a.name === name);
      if (ai < 0) return;
      S.albums[ai].tracks.forEach((ti) => {
        const t = S.tracks[ti];
        if (!t || seen.has(t.id)) return;
        seen.add(t.id);
        out.push({
          track: t,
          trackIndex: ti,
          albumIndex: ai,
          album: S.albums[ai].name,
        });
      });
    });
  });
  return out;
}

function searchRecentTop(limit = 8) {
  const pool = searchAllCabinetTracks();
  const looking = new Map();
  for (const item of pool) {
    for (const album of [item.track.album, item.album, ""]) {
      looking.set(`${album || ""}|${item.track.title}`, item);
    }
  }
  const plays = (S.stats || loadStats()).plays || {};
  const used = new Set();
  const out = [];
  Object.entries(plays)
    .sort((a, b) => b[1] - a[1])
    .forEach(([key, count]) => {
      const title = key.split("|")[1] || key;
      const item = looking.get(key) || pool.find((x) => x.track.title === title && !used.has(x.track.id));
      if (!item || used.has(item.track.id)) return;
      used.add(item.track.id);
      out.push({ ...item, plays: count });
    });
  for (const item of pool) {
    if (out.length >= limit) break;
    if (used.has(item.track.id)) continue;
    used.add(item.track.id);
    out.push({ ...item, plays: 0 });
  }
  return out.slice(0, limit);
}

function renderSearch() {
  const box = $("#searchResults");
  const count = $("#searchCount");
  const input = $("#searchInput");
  if (!box || !input) return;
  const q = input.value.trim().toLowerCase();
  S.searchResults = q
    ? S.searchPool.filter((x) =>
        `${x.track.title || ""} ${x.track.artist || ""} ${x.album || ""}`
          .toLowerCase()
          .includes(q),
      )
    : searchRecentTop(8);
  if (S.searchIndex >= S.searchResults.length) S.searchIndex = Math.max(0, S.searchResults.length - 1);
  S.searchLimit = Math.max(250, Math.min(S.searchResults.length, S.searchLimit || 250));
  const shownResults = S.searchResults.slice(0, S.searchLimit);
  if (count) count.textContent = q ? `${S.searchResults.length} 首` : `最近常听 · ${S.searchResults.length} 首`;
  box.innerHTML = "";
  if (!S.searchResults.length) {
    const empty = document.createElement("li");
    empty.className = "search-empty";
    empty.textContent = q ? "没有找到匹配的歌曲" : "柜子里还没有歌曲";
    box.appendChild(empty);
    return;
  }
  shownResults.forEach((item, index) => {
    const li = document.createElement("li");
    li.className = "search-result" + (index === S.searchIndex ? " is-on" : "");
    const main = document.createElement("div");
    main.className = "search-result-main";
    const title = document.createElement("div");
    title.className = "search-result-title";
    title.textContent = item.track.title || "未知歌曲";
    const meta = document.createElement("div");
    meta.className = "search-result-meta";
    const suffix = item.plays == null ? "" : ` · ${item.plays} 次`;
    meta.textContent = `${item.track.artist || "未知歌手"} · ${item.album || "未知专辑"}${suffix}`;
    main.append(title, meta);
    li.appendChild(main);
    li.addEventListener("click", () => {
      S.searchIndex = index;
      playSearchItem(index);
    });
    box.appendChild(li);
  });
  if (S.searchResults.length > shownResults.length) {
    const more = document.createElement("li");
    more.className = "search-more";
    const btn = document.createElement("button");
    btn.textContent = S.lang === "en"
      ? `Show more (${S.searchResults.length - shownResults.length} remaining)`
      : `显示更多（剩余 ${S.searchResults.length - shownResults.length} 首）`;
    btn.addEventListener("click", () => {
      S.searchLimit += 250;
      renderSearch();
    });
    more.appendChild(btn);
    box.appendChild(more);
  }
  if (S.searchIndex >= shownResults.length) S.searchIndex = Math.max(0, shownResults.length - 1);
  const selected = box.children[S.searchIndex];
  if (selected) {
    const top = selected.offsetTop;
    const bottom = top + selected.offsetHeight;
    if (top < box.scrollTop) box.scrollTop = top;
    else if (bottom > box.scrollTop + box.clientHeight) box.scrollTop = bottom - box.clientHeight;
  }
}

function isSearchEntryView() {
  return stage.classList.contains("list-open") || stage.classList.contains("cabinet-open");
}

function syncSearchEntry() {
  const btn = $("#btnMe");
  if (!btn) return;
  const searchView = isSearchEntryView();
  btn.classList.toggle("is-search", searchView);
  btn.classList.toggle("is-active", S.searchOpen || stage.classList.contains("mine-open"));
  btn.title = searchView ? "全局搜索 (Z)" : "我的 (Z)";
  btn.setAttribute("aria-label", searchView ? "全局搜索" : "我的");
}

function openSearch() {
  const panel = $("#searchPanel");
  const input = $("#searchInput");
  if (!panel || !input) return;
  if (!isSearchEntryView()) return;
  if (stage.classList.contains("edit-open") ||
      stage.classList.contains("mine-open") ||
      stage.classList.contains("synth-open")) return;
  clearTimeout(S.searchCloseTimer);
  panel.hidden = false;
  void panel.offsetWidth;
  stage.classList.add("search-open");
  S.searchOpen = true;
  S.searchPool = searchAllCabinetTracks();
  S.searchIndex = 0;
  S.searchLimit = 250;
  input.value = "";
  syncSearchEntry();
  navHide();
  renderSearch();
  requestAnimationFrame(() => {
    input.focus();
    input.select();
  });
}

function closeSearch() {
  const panel = $("#searchPanel");
  const input = $("#searchInput");
  if (!panel) return;
  S.searchOpen = false;
  stage.classList.remove("search-open");
  syncSearchEntry();
  input?.blur();
  clearTimeout(S.searchCloseTimer);
  afterPanelTransition(panel, () => {
    if (!S.searchOpen) {
      panel.hidden = true;
      const box = $("#searchResults");
      if (box) box.innerHTML = "";
      S.searchResults = [];
      S.searchPool = [];
    }
  }, 560);
}

function playSearchItem(index = 0) {
  const item = S.searchResults[index];
  if (!item) return;
  closeSearch();
  playAt(item.trackIndex, { album: item.albumIndex, dir: 1 });
}

function playFirstSearchResult() {
  playSearchItem(0);
}

function bindSearch() {
  const btn = $("#btnMe");
  const input = $("#searchInput");
  const panel = $("#searchPanel");
  if (!btn || !input || !panel) return;

  $("#searchScrim")?.addEventListener("click", closeSearch);
  input.addEventListener("input", () => {
    S.searchIndex = 0;
    S.searchLimit = 250;
    renderSearch();
  });

  document.addEventListener("pointerdown", (e) => {
    if (!S.searchOpen) return;
    if (panel.contains(e.target) || btn.contains(e.target)) return;
    closeSearch();
  }, true);

  document.addEventListener("keydown", (e) => {
    if (!S.searchOpen) return;

    if (e.code === "Escape") {
      e.preventDefault();
      e.stopImmediatePropagation();
      closeSearch();
      return;
    }
    if (e.code === "Enter") {
      e.preventDefault();
      e.stopImmediatePropagation();
      playFirstSearchResult();
      return;
    }
    if (e.code === "ArrowUp") {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (S.searchResults.length) {
        S.searchIndex = (S.searchIndex - 1 + S.searchResults.length) % S.searchResults.length;
        renderSearch();
      }
      return;
    }
    if (e.code === "ArrowDown") {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (S.searchResults.length) {
        S.searchIndex = (S.searchIndex + 1) % S.searchResults.length;
        renderSearch();
      }
      return;
    }
  }, true);
}

function updateCurrentButton() {
  const btn = $("#btnCurrent");
  if (!btn) return;
  const inCabinet = stage.classList.contains("cabinet-open");
  const ico = btn.querySelector(".ico");
  if (ico) ico.innerHTML = inCabinet ? icons.hand : icons.current;
  btn.title = inCabinet ? "整理柜子 (C)" : "回到当前播放 (C)";
  btn.classList.toggle("is-organizing", inCabinet && S.organize);
  if (!inCabinet && S.organize) {
    S.organize = false;
    S.orgSel = [];
    S.orgAnchor = null;
    document.body.classList.remove("org-mode");
  }
}

function setOrganize(on) {
  if (on && !stage.classList.contains("cabinet-open")) return;
  S.organize = !!on;
  S.orgSel = [];
  S.orgAnchor = null;
  if (stage.classList.contains("cabinet-open")) {
    navHide();
    renderCabinet();
  }
  document.body.classList.toggle("org-mode", S.organize);
  updateCurrentButton();
}

function toggleOrgSelection(ai, force) {
  const at = S.orgSel.indexOf(ai);
  const want = force == null ? at < 0 : !!force;
  if (want && at < 0) S.orgSel.push(ai);
  else if (!want && at >= 0) S.orgSel.splice(at, 1);
  if (want) S.orgAnchor = ai;
  const card = [...document.querySelectorAll(".cab-sleeve")].find(
    (el) => Number(el.dataset.albumIndex) === ai,
  );
  if (card) card.classList.toggle("is-org-sel", S.orgSel.includes(ai));
  const btn = $("#btnCurrent");
  if (btn && S.organize) {
    btn.title = S.orgSel.length ? `整理柜子 (C) · 已选 ${S.orgSel.length}` : "整理柜子 (C)";
  }
}

function selectOrgRange(fromAi, toAi) {
  const cards = [...document.querySelectorAll(".cab-sleeve")];
  const a = cards.findIndex((el) => Number(el.dataset.albumIndex) === fromAi);
  const b = cards.findIndex((el) => Number(el.dataset.albumIndex) === toAi);
  if (a < 0 || b < 0) return;
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  S.orgSel = cards.slice(lo, hi + 1).map((el) => Number(el.dataset.albumIndex));
  cards.forEach((el) => el.classList.toggle("is-org-sel", S.orgSel.includes(Number(el.dataset.albumIndex))));
  const btn = $("#btnCurrent");
  if (btn) btn.title = `整理柜子 (C) · 已选 ${S.orgSel.length}`;
}

function clearOrgSelection() {
  S.orgSel = [];
  S.orgAnchor = null;
  document.querySelectorAll(".cab-sleeve.is-org-sel").forEach((el) => el.classList.remove("is-org-sel"));
  const btn = $("#btnCurrent");
  if (btn && S.organize) btn.title = "整理柜子 (C)";
}

function moveOrgSelectionToBoard(targetBi) {
  const names = orgSelectedNames();
  if (!names.length) return;
  if (targetBi < 0 || targetBi >= S.boards.length) {
    toast("那个方向没有柜子");
    return;
  }
  cabinetFlip(() => {
    names.forEach((n) => detachAlbum(n));
    const target = S.boards[targetBi];
    names.forEach((n) => {
      if (!target.albums.includes(n)) target.albums.push(n);
    });
    S.board = targetBi;
    saveBoards();
    renderCabinet();
  });
  clearOrgSelection();
}

function moveOrgSelectionToNewBoard() {
  const names = orgSelectedNames();
  if (!names.length) return;
  cabinetFlip(() => {
    S.boards.push({
      uid: `b${Date.now().toString(36)}`,
      name: `柜子 ${S.boards.length + 1}`,
      albums: names.slice(),
    });
    names.forEach((n) => {
      S.boards.slice(0, -1).forEach((b) => {
        b.albums = b.albums.filter((x) => x !== n);
      });
    });
    S.board = S.boards.length - 1;
    saveBoards();
    renderCabinet();
  });
  clearOrgSelection();
}

function deleteOrgSelection() {
  const names = orgSelectedNames();
  if (!names.length) return;
  showConfirm(`从柜子中移除 ${names.length} 张专辑？曲目不会被删除，可以再从“导入乐库中全部音乐”加回来。`, () => {
    names.forEach((n) => detachAlbum(n));
    names.forEach((n) => S.hiddenAlbums.add(n));
    saveHiddenAlbums();
    clearOrgSelection();
    saveBoards();
    renderCabinet();
    toast("已从柜子移除所选专辑");
  });
}

function selectAllCurrentCabinet() {
  const list = boardIndices(S.board);
  if (!list.length) {
    toast("这个柜子还没有专辑");
    return;
  }
  S.orgSel = list.slice();
  S.orgAnchor = list[0];
  document.querySelectorAll(".cab-sleeve").forEach((el) => {
    el.classList.toggle("is-org-sel", S.orgSel.includes(Number(el.dataset.albumIndex)));
  });
  const btn = $("#btnCurrent");
  if (btn) btn.title = `整理柜子 (C) · 已选 ${S.orgSel.length}`;
}

function importAllAlbumsToCabinet() {
  const placed = new Set(S.boards.flatMap((b) => b.albums));
  const missing = S.albums.map((a) => a.name).filter((n) => !placed.has(n));
  if (!missing.length) {
    toast("乐库中的专辑都已在柜子里");
    return;
  }
  const target = S.boards[S.board];
  if (!target) return;
  missing.forEach((n) => target.albums.push(n));
  missing.forEach((n) => S.hiddenAlbums.delete(n));
  saveHiddenAlbums();
  saveBoards();
  renderCabinet();
  toast(`已导入 ${missing.length} 张专辑`);
}

function addNewCabinetAndScroll() {
  cabinetFlip(() => {
    S.boards.push({
      uid: `b${Date.now().toString(36)}`,
      name: `柜子 ${S.boards.length + 1}`,
      albums: [],
    });
    S.board = S.boards.length - 1;
    saveBoards();
    renderCabinet();
  });
  setTimeout(() => {
    const box = $("#cabShelves");
    if (box) box.scrollTop = box.scrollHeight;
  }, 40);
}

/* ---------------- 柜子开合 ---------------- */
function openCabinet() {
  if (S.searchOpen) closeSearch();
  navHide();
  clearTimeout(closeTimer);
  const list = $("#viewList");
  if (list.hidden) {
    list.hidden = false;
    list.style.display = "flex";
  }
  if (!$("#sleeves")?.children.length) {
    buildSleeves();
    updateSleeves();
    renderList();
  }
  if (!stage.classList.contains("list-open")) {
    void list.offsetWidth;
    stage.classList.add("list-open");
  }
  const view = $("#viewCabinet");
  view.hidden = false;
  view.style.display = "flex";
  renderCabinet();
  void view.offsetWidth;
  stage.classList.add("cabinet-open");
  setNavButton(true);
  setAlbumActionButton();
  updateCurrentButton();
  $("#btnGoCabinet")?.classList.add("is-active");
}

/* 柜子 -> 回到播放列表（只撤柜子这一层） */
function cabinetOff() {
  navHide();
  stage.classList.remove("cabinet-open");
  S.organize = false;
  S.orgSel = [];
  document.body.classList.remove("org-mode");
  updateCurrentButton();
  const na = $("#albumName");
  if (na) na.textContent = S.albums[S.album]?.name ?? "播放列表";
  if (stage.classList.contains("list-open")) {
    updateSleeves();
    renderList();
  }
  setAlbumActionButton();
  setNavButton(true);
  $("#btnGoCabinet")?.classList.remove("is-active");
  const view = $("#viewCabinet");
  afterPanelTransition(view?.querySelector(".cabinet-panel"), () => {
    if (!stage.classList.contains("cabinet-open")) {
      view.hidden = true;
      view.style.display = "none";
      const box = $("#cabShelves");
      if (box) clearCoverNodes(box);
    }
  }, 760);
}

/* 柜子 -> 主界面 */
function closeCabinet() {
  navHide();
  stage.classList.remove("cabinet-open", "list-open");
  S.organize = false;
  S.orgSel = [];
  document.body.classList.remove("org-mode");
  updateCurrentButton();
  setAlbumActionButton();
  setNavButton(false);
  $("#btnGoCabinet")?.classList.remove("is-active");
  const view = $("#viewCabinet");
  afterPanelTransition(view?.querySelector(".cabinet-panel"), () => {
    if (!stage.classList.contains("list-open")) {
      const list = $("#viewList");
      view.hidden = true;
      view.style.display = "none";
      list.hidden = true;
      list.style.display = "none";
      const box = $("#cabShelves");
      if (box) clearCoverNodes(box);
      const tl = $("#trackList");
      if (tl) tl.innerHTML = "";
      const sleeves = $("#sleeves");
      if (sleeves) clearCoverNodes(sleeves);
      S.sleeveEls = [];
      S.sleeveList = [];
    }
  }, 760);
}


/* ---------------- 编辑 / 新建专辑 ---------------- */
function loadColors() {
  // 七种胶片颜色固定由 VINYL_COLORS 提供（旧存档的颜色会在专辑里自动迁移）
  return VINYL_COLORS.map(({ id, name, hex }) => ({ id, name, hex }));
}

function albumKey(t) {
  return `${t.album || ""}|${t.title}`;
}

let epState = null;

function openEditPanel(mode, albumIndex) {
  if (S.searchOpen) closeSearch();
  const p = $("#editPanel");
  if (!p) return;
  if (S.organize) setOrganize(false);
  const isNew = mode === "new";
  const a = !isNew && albumIndex != null ? S.albums[albumIndex] : null;
  navHide();
  $("#btnNewAlbum")?.classList.add("is-active");
  const first = VINYL_COLORS[0].id;

  epState = {
    mode: isNew ? "new" : "edit",
    albumIndex,
    name: a ? a.name : "",
    artist: a ? a.artist || "" : "",
    cover: a ? a.cover || "" : "",
    color: normalizeVinyl((a && a.color) || first),
    tracks: a ? a.tracks.map((i) => albumKey(S.tracks[i])).filter(Boolean) : [],
    orderCustom: !!(a && a.orderCustom),
    selAlbum: new Set(),
    selLib: new Set(),
    filter: "",
    sortAlbum: null,
    sortLib: null,
  };

  $("#epTitle").textContent = isNew ? "新建专辑" : "编辑专辑";
  $("#epName").value = epState.name;
  $("#epArtist").value = epState.artist;
  $("#epSearch").value = "";
  renderEditPanel();

  p.hidden = false;
  void p.offsetWidth;
  stage.classList.add("edit-open");
}

function closeEditPanel() {
  const p = $("#editPanel");
  stage.classList.remove("edit-open");
  navHide();
  $("#btnNewAlbum")?.classList.remove("is-active");
  epState = null;
  // 还原主唱盘颜色（新建专辑时颜色只是预览）
  renderNowPlaying();
  setTimeout(() => {
    if (!stage.classList.contains("edit-open") && p) p.hidden = true;
    if (!stage.classList.contains("edit-open")) {
      ["#epCovers", "#epTracks", "#epLib"].forEach((id) => {
        const box = $(id);
        if (box) box.innerHTML = "";
      });
      const cov = $("#epCover");
      if (cov) cov.style.backgroundImage = "";
    }
  }, 460);
}

/** 点一下选中，再点一下取消；不再使用 Shift/Ctrl 多选 */
function toggleSelected(set, key, li) {
  const on = !set.has(key);
  if (on) set.add(key);
  else set.delete(key);
  if (li) {
    li.classList.toggle("is-sel", on);
    const cb = li.querySelector('input[type="checkbox"]');
    if (cb) cb.checked = on;
  }
  return on;
}

function compareTitle(a, b) {
  return String(a || "").localeCompare(String(b || ""), "zh-Hans-CN", { sensitivity: "base" });
}

function paintEditCover() {
  const cov = $("#epCover");
  if (!cov || !epState) return;
  if (epState.cover) {
    cov.style.backgroundImage = `url("${epState.cover}")`;
    cov.style.backgroundSize = "contain";
    cov.style.backgroundPosition = "center";
    cov.style.backgroundRepeat = "no-repeat";
    cov.style.backgroundColor = "#22242a";
    const src = epState.cover;
    dominantColor(src).then((c) => {
      if (c && epState && epState.cover === src) cov.style.backgroundColor = c;
    });
  } else {
    const disc = vinylById(epState.color);
    cov.style.backgroundImage = `radial-gradient(circle at 38% 30%, rgba(255,255,255,.35), transparent 45%), linear-gradient(160deg, ${disc.hex}, #101114)`;
    cov.style.backgroundSize = "cover";
    cov.style.backgroundPosition = "center";
    cov.style.backgroundRepeat = "no-repeat";
    cov.style.backgroundColor = "#22242a";
  }
}

function renderEditPanel() {
  if (!epState) return;
  paintEditCover();

  const colors = $("#epColors");
  if (colors) {
    colors.innerHTML = "";
    const current = normalizeVinyl(epState.color);
    let customBtn = null;
    const applyColor = (id, silent = false) => {
      epState.color = id;
      const disc = vinylById(id);
      colors.querySelectorAll(".ep-swatch").forEach((x) => {
        x.classList.toggle("is-on", x.dataset.color === id);
      });
      if (customBtn) {
        customBtn.dataset.color = id;
        customBtn.classList.toggle("is-on", id.startsWith("custom:"));
      }
      const nameEl = $("#epColorName");
      if (nameEl) {
        nameEl.textContent = id.startsWith("custom:") ? `自定义 · ${disc.hex}` : disc.name;
      }
      paintEditCover();

      // 预览立即作用到主唱盘
      applyRecordColor(id);

      // 已存在的专辑直接写入并刷新封套里的唱片颜色
      const album = epState.mode === "edit" ? S.albums[epState.albumIndex] : null;
      if (album) {
        album.color = id;
        if (!album.favorite) persistAlbumEdit(album);
        if (S.sleeveList) {
          const k = S.sleeveList.indexOf(epState.albumIndex);
          if (k >= 0) paintVinyl(S.sleeveEls[k]?.querySelector(".sleeve-vinyl"), id);
        }
      }
      if (!silent) toast(id.startsWith("custom:") ? `自定义颜色 ${disc.hex}` : `唱片颜色：${disc.name}`);
    };

    S.colors.forEach((c) => {
      const b = document.createElement("button");
      b.className = "ep-swatch" + (c.id === current ? " is-on" : "");
      b.dataset.color = c.id;
      b.style.background = vinylById(c.id).bg;
      b.title = c.name;
      b.setAttribute("aria-label", c.name);
      b.addEventListener("click", () => applyColor(c.id));
      colors.appendChild(b);
    });

    // 自定义颜色：色盘 + 原生取色器
    const wrap = document.createElement("div");
    wrap.className = "ep-custom-wrap";
    customBtn = document.createElement("button");
    customBtn.className = "ep-swatch ep-swatch-custom" + (current.startsWith("custom:") ? " is-on" : "");
    customBtn.dataset.color = current;
    customBtn.title = "自定义颜色";
    customBtn.setAttribute("aria-label", "自定义颜色");
    customBtn.style.background =
      "conic-gradient(from 20deg, #ff5a69, #ffd23f, #4ade80, #38bdf8, #a78bfa, #ff5a69)";
    const pop = document.createElement("div");
    pop.className = "ep-color-pop";
    pop.hidden = true;
    const wheel = document.createElement("div");
    wheel.className = "ep-color-wheel";
    wheel.title = "色盘";
    const input = document.createElement("input");
    input.type = "color";
    input.className = "ep-color-input";
    input.value = current.startsWith("custom:") ? current.slice(7) : "#ff5a69";
    input.title = "打开系统色盘";
    const eye = document.createElement("button");
    eye.type = "button";
    eye.className = "ep-color-eye";
    eye.textContent = "取色器";
    eye.title = "从屏幕取色";
    pop.append(wheel, input, eye);
    wrap.append(customBtn, pop);
    colors.appendChild(wrap);

    customBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      pop.hidden = !pop.hidden;
    });
    input.addEventListener("input", () => {
      applyColor(`custom:${input.value.toLowerCase()}`, true);
    });
    wheel.addEventListener("click", (e) => {
      const r = wheel.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width / 2);
      const dy = e.clientY - (r.top + r.height / 2);
      const hue = (Math.atan2(dy, dx) * 180 / Math.PI + 90 + 360) % 360;
      const hex = hslToHex(hue, 72, 55);
      input.value = hex;
      applyColor(`custom:${hex}`, true);
    });
    eye.addEventListener("click", async (e) => {
      e.stopPropagation();
      if (window.EyeDropper) {
        try {
          const r = await new EyeDropper().open();
          const hex = String(r.sRGBHex || "").toLowerCase();
          if (/^#[0-9a-f]{6}$/.test(hex)) {
            input.value = hex;
            applyColor(`custom:${hex}`, true);
            toast(`取色：${hex}`);
            return;
          }
        } catch {}
      }
      const hex = await pickScreenColor();
      if (hex) {
        input.value = hex;
        applyColor(`custom:${hex}`, true);
        toast(`取色：${hex}`);
      } else {
        input.click();
        toast("已打开系统色盘");
      }
    });
    pop.addEventListener("click", (e) => e.stopPropagation());

    const nameEl = $("#epColorName");
    if (nameEl) {
      const disc = vinylById(current);
      nameEl.textContent = current.startsWith("custom:") ? `自定义 · ${disc.hex}` : disc.name;
    }
  }

  const covers = $("#epCovers");
  if (covers) {
    covers.innerHTML = "";
    const editingFav =
      epState.mode === "edit" && !!S.albums[epState.albumIndex]?.favorite;
    const favHint = $("#epFavHint");
    if (favHint) favHint.hidden = !editingFav;
    const all = Array.from({ length: 12 }, (_, i) =>
      new URL(`../assets/demo/covers/${String(i + 1).padStart(2, "0")}.webp`, import.meta.url).href,
    );
    all.forEach((src) => {
      const b = document.createElement("button");
      b.className = "ep-thumb" + (src === epState.cover ? " is-on" : "");
      b.style.backgroundImage = `url("${src}")`;
      b.addEventListener("click", () => {
        epState.cover = src;
        renderEditPanel();
      });
      covers.appendChild(b);
    });
    const firstTrack = S.tracks.find((t) => albumKey(t) === epState.tracks[0]);
    const firstCover = firstTrack && firstTrack.cover ? firstTrack.cover : "";
    const b = document.createElement("button");
    b.className = "ep-thumb ep-thumb-song" + (firstCover && firstCover === epState.cover ? " is-on" : "");
    if (firstCover) b.style.backgroundImage = `url("${firstCover}")`;
    b.title = "使用专辑第一首歌曲的封面";
    const tag = document.createElement("span");
    tag.textContent = "首曲";
    b.appendChild(tag);
    b.addEventListener("click", () => {
      if (!firstCover) {
        toast("第一首歌曲没有内嵌封面");
        return;
      }
      epState.cover = firstCover;
      renderEditPanel();
      toast("已使用专辑首曲封面");
    });
    covers.appendChild(b);

    if (editingFav) {
      const fav = document.createElement("button");
      fav.className = "ep-thumb ep-thumb-song" + (epState.cover === FAV_COVER ? " is-on" : "");
      fav.style.backgroundImage = `url("${FAV_COVER}")`;
      fav.title = "恢复默认爱心封面";
      const tag = document.createElement("span");
      tag.textContent = "爱心";
      fav.appendChild(tag);
      fav.addEventListener("click", () => {
        epState.cover = FAV_COVER;
        renderEditPanel();
        toast("已恢复默认爱心封面");
      });
      covers.appendChild(fav);
    }
  }

  // 左：本专辑曲目
  const cnt = $("#epCount");
  if (cnt) cnt.textContent = String(epState.tracks.length);
  if (epState.sortAlbum) {
    const dir = epState.sortAlbum === "za" ? -1 : 1;
    epState.tracks.sort((a, b) => {
      const ta = S.tracks.find((t) => albumKey(t) === a)?.title || "";
      const tb = S.tracks.find((t) => albumKey(t) === b)?.title || "";
      return dir * compareTitle(ta, tb);
    });
  }
  const sortA = $("#epSortAlbum");
  if (sortA) {
    sortA.textContent = epState.sortAlbum === "za" ? "Z–A" : epState.sortAlbum === "az" ? "A–Z" : "排序";
  }

  const list = $("#epTracks");
  if (list) {
    list.innerHTML = "";
    if (!epState.tracks.length) {
      const li = document.createElement("li");
      li.style.color = "#65696f";
      li.textContent = "还没有曲目，从右侧加入";
      list.appendChild(li);
    }
    epState.tracks.forEach((key) => {
      const t = S.tracks.find((x) => albumKey(x) === key);
      const li = document.createElement("li");
      li.dataset.key = key;
      li.classList.toggle("is-sel", epState.selAlbum.has(key));
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = epState.selAlbum.has(key);
      const span = document.createElement("span");
      span.textContent = t ? `${t.title} · ${t.artist || ""}` : key.split("|")[1] || key;
      const grip = document.createElement("i");
      grip.className = "ep-grip";
      grip.textContent = "⠿";
      grip.title = "按住拖动排序";
      li.append(cb, span, grip);
      li.addEventListener("click", () => toggleSelected(epState.selAlbum, key, li));
      bindTrackDrag(grip, li, key);
      list.appendChild(li);
    });
  }

  // 右：曲库（含检索）
  const lib = $("#epLib");
  if (lib) {
    lib.innerHTML = "";
    const q = epState.filter.trim().toLowerCase();
    const pool = S.tracks
      .map((t, i) => ({ t, key: albumKey(t), i }))
      .filter(({ t }) => {
        if (epState.tracks.includes(albumKey(t))) return false;
        if (!q) return true;
        return `${t.title} ${t.artist || ""}`.toLowerCase().includes(q);
      });
    if (epState.sortLib) {
      const dir = epState.sortLib === "za" ? -1 : 1;
      pool.sort((a, b) => dir * compareTitle(a.t.title, b.t.title));
    }
    const sortL = $("#epSortLib");
    if (sortL) {
      sortL.textContent = epState.sortLib === "za" ? "Z–A" : epState.sortLib === "az" ? "A–Z" : "排序";
    }

    if (!pool.length) {
      const li = document.createElement("li");
      li.style.color = "#65696f";
      li.textContent = "没有匹配的曲目";
      lib.appendChild(li);
    }
    pool.forEach(({ t, key }) => {
      const li = document.createElement("li");
      li.dataset.key = key;
      li.classList.toggle("is-sel", epState.selLib.has(key));
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = epState.selLib.has(key);
      const span = document.createElement("span");
      span.textContent = `${t.title} · ${t.artist || ""}`;
      li.append(cb, span);
      li.addEventListener("click", () => toggleSelected(epState.selLib, key, li));
      lib.appendChild(li);
    });
  }
}


/* 本专辑曲目：按住尾部拖动图标排序 */
function bindTrackDrag(handle, li, key) {
  handle.addEventListener("click", (e) => e.stopPropagation());

  handle.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const sy = e.clientY;

    const onDetect = (ev) => {
      if (Math.abs(ev.clientY - sy) < 5) return;
      cleanupDetect();
      beginDrag();
    };
    const onCancel = () => cleanupDetect();
    const cleanupDetect = () => {
      document.removeEventListener("pointermove", onDetect);
      document.removeEventListener("pointerup", onCancel);
    };
    document.addEventListener("pointermove", onDetect);
    document.addEventListener("pointerup", onCancel);

    const beginDrag = () => {
      if (!epState) return;
      li.classList.add("is-dragging");
      const onMove = (ev) => {
        document.querySelectorAll("#epTracks li").forEach((x) => x.classList.remove("is-drop-target"));
        const over = ev.target.closest?.("#epTracks li");
        if (over && over !== li) over.classList.add("is-drop-target");
      };
      const onUp = (ev) => {
        document.removeEventListener("pointermove", onMove);
        document.removeEventListener("pointerup", onUp);
        document.querySelectorAll("#epTracks li").forEach((x) => x.classList.remove("is-drop-target"));
        li.classList.remove("is-dragging");
        const over = ev.target.closest?.("#epTracks li");
        if (over && over !== li && over.dataset.key) {
          const from = epState.tracks.indexOf(key);
          const toKey = over.dataset.key;
          if (from >= 0) {
            const [moved] = epState.tracks.splice(from, 1);
            const to = epState.tracks.indexOf(toKey);
            epState.tracks.splice(to < 0 ? epState.tracks.length : to, 0, moved);
          }
          epState.sortAlbum = null; // 手动顺序优先
          epState.orderCustom = true;
        }
        renderEditPanel();
      };
      document.addEventListener("pointermove", onMove);
      document.addEventListener("pointerup", onUp);
    };
  });
}

function commitEdit() {
  if (!epState) return;
  const name = ($("#epName").value || "").trim() || "未命名专辑";
  const artist = ($("#epArtist").value || "").trim();
  const tracks = epState.tracks
    .map((k) => S.tracks.findIndex((t) => albumKey(t) === k))
    .filter((i) => i >= 0);
  const wasNew = epState.mode === "new";
  let album;

  if (wasNew) {
    const exist = S.albums.findIndex((a) => a.name === name && !a.favorite);
    if (exist >= 0) {
      album = S.albums[exist];
    } else {
      album = { name, artist, cover: epState.cover, color: epState.color, tracks, orderCustom: epState.orderCustom };
      S.albums.push(album);
    }
    Object.assign(album, { name, artist, cover: epState.cover, color: epState.color, tracks, orderCustom: epState.orderCustom });
    const b = S.boards[S.board] || S.boards[0];
    if (b && !b.albums.includes(name)) b.albums.unshift(name);
    S.album = S.albums.indexOf(album);
    S.hiddenAlbums.delete(name);
    saveHiddenAlbums();
  } else {
    album = S.albums[epState.albumIndex];
    if (!album) {
      closeEditPanel();
      return;
    }
    if (album.favorite) {
      saveFavoriteCover(epState.cover || FAV_COVER);
      album.cover = favoriteCoverValue();
      if (epState.color) album.color = epState.color;
      S.album = S.albums.indexOf(album);
      saveBoards();
      syncFavorites();
      renderNowPlaying();
      if (stage.classList.contains("list-open")) renderList();
      closeEditPanel();
      toast("已更新「我的喜欢」封面");
      return;
    }
    const oldName = album.name;
    Object.assign(album, { name, artist, cover: epState.cover, color: epState.color, tracks, orderCustom: epState.orderCustom });
    if (oldName !== name) {
      S.boards.forEach((bd) => {
        bd.albums = bd.albums.map((n) => (n === oldName ? name : n));
      });
    }
    S.album = S.albums.indexOf(album);
  }

  persistAlbumEdit(album);
  saveBoards();
  if (stage.classList.contains("list-open")) {
    buildSleeves();
    updateSleeves();
    renderList();
  }
  renderNowPlaying();
  if (stage.classList.contains("cabinet-open")) renderCabinet();
  closeEditPanel();
  toast(wasNew ? "已新建专辑" : "已保存");
}


/* ---------------- 我的界面 ---------------- */
const STATS_KEY = "stef.stats";

function loadStats() {
  try {
    const raw = localStorage.getItem(STATS_KEY);
    const o = raw ? JSON.parse(raw) : null;
    if (o && o.days) return o;
  } catch {}
  return { days: {}, plays: {} };
}
function saveStats() {
  try {
    localStorage.setItem(STATS_KEY, JSON.stringify(S.stats));
  } catch {}
}
function dayKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/* 播放中累计时长 */
let statSaved = 0;
function accrueStats(dt) {
  if (!S.stats) S.stats = loadStats();
  const k = dayKey();
  S.stats.days[k] = (S.stats.days[k] || 0) + dt;
  const now = Date.now();
  if (now - statSaved > 5000) {
    statSaved = now;
    saveStats();
  }
}

function formatStatDuration(seconds) {
  const sec = Math.max(0, Number(seconds) || 0);
  if (sec <= 0) return "0 分钟";
  if (sec < 60) return `${Math.round(sec)} 秒`;
  const min = sec / 60;
  if (min < 60) return `${Math.round(min)} 分钟`;
  const hour = min / 60;
  return `${hour.toFixed(1).replace(/\.0$/, "")} 小时`;
}

function renderMine() {
  if (!S.stats) S.stats = loadStats();
  const days = S.stats.days || {};
  const now = new Date();
  const sum = (arr) => arr.reduce((a, k) => a + (days[k] || 0), 0);

  const today = days[dayKey(now)] || 0;
  const weekArr = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(now.getDate() - i);
    weekArr.push(dayKey(d));
  }
  const week = sum(weekArr);
  const monthArr = [];
  for (let i = 0; i < now.getDate(); i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), i + 1);
    monthArr.push(dayKey(d));
  }
  const month = sum(monthArr);
  const yearArr = monthArr.slice();
  for (let m = 0; m < now.getMonth(); m++) {
    const last = new Date(now.getFullYear(), m + 1, 0).getDate();
    for (let i = 1; i <= last; i++) yearArr.push(dayKey(new Date(now.getFullYear(), m, i)));
  }
  const year = sum(yearArr);

  const setNum = (id, sec) => {
    const el = $(id);
    if (!el) return;
    const minutes = sec / 60;
    el.textContent =
      minutes >= 60
        ? `${(minutes / 60).toFixed(1).replace(/\.0$/, "")}h`
        : String(Math.round(minutes));
  };
  setNum("#stToday", today);
  setNum("#stWeek", week);
  setNum("#stMonth", month);
  setNum("#stYear", year);

  const bars = $("#stBars");
  if (bars) {
    bars.innerHTML = "";
    const tip = $("#statTip");
    if (tip) tip.hidden = true;
    let range = S.statsRange || "week";
    if (range === "month") range = "week";
    const rangeSel = $("#stRange");
    if (rangeSel && rangeSel.value !== range) rangeSel.value = range;
    let items = [];
    if (range === "years") {
      const yearNow = now.getFullYear();
      for (let i = 6; i >= 0; i--) {
        const year = yearNow - i;
        const prefix = `${year}-`;
        const value = Object.keys(days)
          .filter((k) => k.startsWith(prefix))
          .reduce((a, k) => a + (days[k] || 0), 0);
        items.push({
          label: String(year),
          value,
          tip: `${year} 年 · ${formatStatDuration(value)}`,
        });
      }
    } else if (range === "year") {
      for (let m = 0; m < 12; m++) {
        const prefix = `${now.getFullYear()}-${String(m + 1).padStart(2, "0")}`;
        const value = Object.keys(days).filter((k) => k.startsWith(prefix)).reduce((a, k) => a + (days[k] || 0), 0);
        items.push({
          label: `${m + 1}月`,
          value,
          tip: `${now.getFullYear()} 年 ${m + 1} 月 · ${formatStatDuration(value)}`,
        });
      }
    } else {
      items = weekArr.map((k) => {
        const value = days[k] || 0;
        return {
          label: k.slice(5),
          value,
          tip: `${k} · ${formatStatDuration(value)}`,
        };
      });
    }
    const max = Math.max(60, ...items.map((x) => x.value));
    items.forEach((it) => {
      const col = document.createElement("div");
      col.className = "mine-bar";
      col.dataset.tip = it.tip;
      const bar = document.createElement("i");
      bar.style.height = `${max > 0 ? Math.max(3, (it.value / max) * 74) : 3}px`;
      const lab = document.createElement("span");
      lab.textContent = it.label;
      const showTip = (e) => {
        const tipEl = $("#statTip");
        if (!tipEl) return;
        tipEl.textContent = it.tip;
        tipEl.hidden = false;
        const x = Math.max(72, Math.min(window.innerWidth - 72, e.clientX));
        const y = Math.max(42, e.clientY - 10);
        tipEl.style.left = `${x}px`;
        tipEl.style.top = `${y}px`;
      };
      const hideTip = () => {
        const tipEl = $("#statTip");
        if (tipEl) tipEl.hidden = true;
      };
      col.addEventListener("pointerenter", showTip);
      col.addEventListener("pointermove", showTip);
      col.addEventListener("pointerleave", hideTip);
      col.append(bar, lab);
      bars.appendChild(col);
    });
  }

  const rank = $("#stRank");
  if (rank) {
    rank.innerHTML = "";
    const top = Object.entries(S.stats.plays || {})
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8);
    if (!top.length) {
      const li = document.createElement("li");
      li.style.color = "#65696f";
      li.textContent = "还没有播放记录";
      rank.appendChild(li);
    }
    top.forEach(([k, n], i) => {
      const li = document.createElement("li");
      const b = document.createElement("b");
      b.textContent = String(i + 1);
      const sp = document.createElement("span");
      sp.textContent = k.split("|")[1] || k;
      const em = document.createElement("em");
      em.textContent = `${n} 次`;
      li.append(b, sp, em);
      rank.appendChild(li);
    });
  }

  renderMusicDirs();
}

function currentMusicDirs() {
  const s = S.settings || {};
  const arr = Array.isArray(s.music_dirs) ? s.music_dirs : [];
  const clean = arr.filter((d) => typeof d === "string" && d.trim());
  if (clean.length) return [...new Set(clean)];
  return typeof s.music_dir === "string" && s.music_dir.trim() ? [s.music_dir] : [];
}

function renderMusicDirs() {
  const box = $("#mineDir");
  if (!box) return;
  box.innerHTML = "";
  const dirs = currentMusicDirs();
  if (!dirs.length) {
    const empty = document.createElement("div");
    empty.className = "mine-dir-empty";
    empty.textContent = "未选择";
    box.appendChild(empty);
    return;
  }
  dirs.forEach((dir) => {
    const row = document.createElement("div");
    row.className = "mine-dir-item";
    const path = document.createElement("span");
    path.className = "mine-dir-path";
    path.textContent = dir;
    path.title = dir;
    const del = document.createElement("button");
    del.className = "mine-dir-del";
    del.type = "button";
    del.title = "移除这个音乐文件夹";
    del.textContent = "×";
    del.addEventListener("click", async (e) => {
      e.stopPropagation();
      const cur = currentMusicDirs();
      if (cur.length <= 1) {
        toast("至少保留一个音乐文件夹");
        return;
      }
      await applyMusicDirs(cur.filter((d) => d !== dir));
      toast("已移除音乐文件夹");
    });
    row.append(path, del);
    box.appendChild(row);
  });
}

async function applyMusicDirs(dirs) {
  const clean = [...new Set(dirs.filter((d) => typeof d === "string" && d.trim()))];
  await bridge.saveSettings({ music_dirs: clean, music_dir: clean[0] || "" });
  S.settings = { ...(S.settings || {}), music_dirs: clean, music_dir: clean[0] || "" };
  renderMusicDirs();
  await reloadLibraryFromDirs();
}

async function reloadLibraryFromDirs() {
  const oldId = S.tracks[S.index]?.id;
  const oldAlbumName = S.albums[S.album]?.name;
  const tracks = await bridge.library();
  S.tracks = reorderByAlbum(tracks || []);
  S.albums = buildAlbums(S.tracks);
  applyAlbumEdits();
  initBoards();
  ensureFavorites();
  syncFavorites();
  S.board = Math.max(0, Math.min(S.board, S.boards.length - 1));
  const found = oldId ? S.tracks.findIndex((t) => t.id === oldId) : -1;
  if (found >= 0) {
    S.index = found;
    S.playingAlbum = S.albums.findIndex((a) => a.tracks.includes(found));
  } else {
    if (S.index >= 0) {
      try { audio.pause(); } catch {}
      S.playing = false;
      try { audio.removeAttribute("src"); audio.load(); } catch {}
    }
    S.index = -1;
    S.playingAlbum = -1;
  }
  const albumAt = oldAlbumName ? S.albums.findIndex((a) => a.name === oldAlbumName) : -1;
  const first = boardIndices(S.board)[0];
  S.album = albumAt >= 0 ? albumAt : first != null ? first : 0;
  if (stage.classList.contains("list-open")) {
    buildSleeves();
    updateSleeves();
    renderList();
  }
  if (stage.classList.contains("cabinet-open")) renderCabinet();
  renderNowPlaying();
  if (!S.tracks.length) toast("这些音乐文件夹里没有可播放的音乐");
}

let confirmAction = null;
function showConfirm(text, action) {
  const modal = $("#confirmModal");
  const msg = $("#confirmText");
  if (!modal || !msg) return;
  msg.textContent = text;
  confirmAction = action;
  modal.hidden = false;
}
function hideConfirm() {
  const modal = $("#confirmModal");
  if (modal) modal.hidden = true;
  confirmAction = null;
}

function collectUserData() {
  const ls = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith("stef.")) ls[key] = localStorage.getItem(key);
    }
  } catch {}
  return {
    app: "StefMusic",
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: { ...(S.settings || {}) },
    localStorage: ls,
  };
}

async function downloadUserData() {
  const data = collectUserData();
  const json = JSON.stringify(data, null, 2);
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}-${String(d.getHours()).padStart(2, "0")}${String(d.getMinutes()).padStart(2, "0")}`;
  const filename = `StefMusic-userdata-${stamp}.json`;
  if (isDesktop) {
    const path = await bridge.saveUserData?.(json, filename);
    toast(path ? `用户数据已导出：${path}` : "已取消导出");
    return;
  }
  const blob = new Blob([json], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 600);
  toast("用户数据已导出");
}

async function applyImportedUserData(data) {
  if (!data || typeof data !== "object" || !data.localStorage || typeof data.localStorage !== "object") {
    toast("文件格式不正确");
    return;
  }
  const entries = Object.entries(data.localStorage).filter(
    ([k, v]) => k.startsWith("stef.") && typeof v === "string",
  );
  try {
    const old = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith("stef.")) old.push(k);
    }
    old.forEach((k) => localStorage.removeItem(k));
    entries.forEach(([k, v]) => localStorage.setItem(k, v));
  } catch {
    toast("导入失败：本地存储不可用");
    return;
  }
  const dir = data.settings && typeof data.settings.music_dir === "string" ? data.settings.music_dir : "";
  const importedDirs = data.settings && Array.isArray(data.settings.music_dirs)
    ? data.settings.music_dirs.filter((x) => typeof x === "string" && x.trim())
    : dir
      ? [dir]
      : [];
  const patch = { music_dir: importedDirs[0] || "", music_dirs: importedDirs };
  if (data.settings) {
    if (typeof data.settings.signature === "string" || data.settings.signature === null) {
      patch.signature = data.settings.signature;
    }
    if (typeof data.settings.skin === "string" || data.settings.skin === null) {
      patch.skin = data.settings.skin;
    }
    if (typeof data.settings.volume === "number" || data.settings.volume === null) {
      patch.volume = data.settings.volume;
    }
  }
  try {
    await bridge.saveSettings(patch);
  } catch {}
  toast("用户数据已导入，正在重新载入");
  setTimeout(() => location.reload(), 500);
}

async function clearAllUserData() {
  try {
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith("stef.")) keys.push(k);
    }
    keys.forEach((k) => localStorage.removeItem(k));
    await bridge.saveSettings({ music_dir: "", music_dirs: [], signature: null, skin: null, volume: null });
  } catch {}
  toast("用户数据已清空，正在恢复初始状态");
  setTimeout(() => location.reload(), 500);
}

function setMinePage(page) {
  S.minePage = page;
  const swIdx = { stats: 0, settings: 1, support: 2 }[page] ?? 0;  const sw = $("#mineSwitch");
  if (sw) sw.style.setProperty("--idx", String(swIdx));
  document.querySelectorAll(".mine-page").forEach((el) => {
    el.classList.toggle("is-on", el.dataset.page === page);
  });
  const botones = [...document.querySelectorAll(".mine-switch button")];
  botones.forEach((b) => b.classList.toggle("is-on", b.dataset.page === page));
  const idx = Math.max(0, botones.findIndex((b) => b.dataset.page === page));
  const knob = $("#mineKnob");
  if (knob) knob.style.transform = `translateX(${idx * 100}%)`;
  if (page === "stats") renderMine();
}

function openMine() {
  if (S.searchOpen) closeSearch();
  navHide();
  const p = $("#minePanel");
  if (!p) return;
  if (!S.stats) S.stats = loadStats();
  p.hidden = false;
  renderMine();
  void p.offsetWidth;
  stage.classList.add("mine-open");
  $("#btnMe")?.classList.add("is-active");
  setMinePage(S.minePage || "stats");
}

function closeMine() {
  navHide();
  const p = $("#minePanel");
  stage.classList.remove("mine-open");
  $("#btnMe")?.classList.remove("is-active");
  afterPanelTransition(p?.querySelector?.(".mine-panel") || p, () => {
    if (!stage.classList.contains("mine-open") && p) p.hidden = true;
  }, 620);
}


/* ---------------- 饰品 ---------------- */
const ORN_KEY = "stef.ornaments";
const ORN_KINDS = [
  { id: "fish", art: "🐠", name: "小鱼缸", w: 1, h: 1, painting: false },
  { id: "plant", art: "🪴", name: "小盆栽", w: 1, h: 1, painting: false },
  { id: "cat", art: "🐈", name: "小猫摆件", w: 1, h: 1, painting: false },
  { id: "paint1", art: "🖼️", name: "油画·海", w: 2, h: 2, painting: true },
  { id: "paint2", art: "🎨", name: "油画·抽象", w: 2, h: 2, painting: true },
  { id: "lamp", art: "🏮", name: "小提灯", w: 1, h: 1, painting: false },
];

function loadOrnaments() {
  try {
    const raw = localStorage.getItem(ORN_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}
function saveOrnaments() {
  try {
    localStorage.setItem(ORN_KEY, JSON.stringify(S.ornaments));
  } catch {}
}

function renderOrnTiles() {
  const box = $("#ornGrid");
  if (!box) return;
  box.innerHTML = "";
  ORN_KINDS.forEach((k) => {
    const el = document.createElement("div");
    el.className = "orn-tile";
    el.innerHTML = `<span class="orn-art">${k.art}</span><span class="orn-name">${k.name}</span>`;
    el.addEventListener("pointerdown", (e) => startOrnDrag(k, e));
    box.appendChild(el);
  });
}

function startOrnDrag(kind, ev) {
  if (ev.button !== 0) return;
  const ghost = document.createElement("div");
  ghost.className = "orn-ghost";
  ghost.textContent = kind.art;
  document.body.appendChild(ghost);
  const move = (x, y) => {
    ghost.style.transform = `translate(${x - 20}px, ${y - 24}px)`;
  };
  move(ev.clientX, ev.clientY);

  const onMove = (e) => {
    move(e.clientX, e.clientY);
    const under = document.elementFromPoint(e.clientX, e.clientY);
    document.querySelectorAll(".cab-shelf.is-drop").forEach((x) => x.classList.remove("is-drop"));
    const sh = under?.closest?.(".cab-shelf");
    if (sh) sh.classList.add("is-drop");
  };
  const onUp = (e) => {
    document.removeEventListener("pointermove", onMove);
    document.removeEventListener("pointerup", onUp);
    ghost.remove();
    document.querySelectorAll(".cab-shelf.is-drop").forEach((x) => x.classList.remove("is-drop"));
    const under = document.elementFromPoint(e.clientX, e.clientY);
    const shelf = under?.closest?.(".cab-shelf");
    if (!shelf) return;
    const bi = Number(shelf.dataset.board);
    const board = S.boards[bi];
    if (!board) return;
    const r = shelf.getBoundingClientRect();
    const cellW = r.width / 8;
    const cellH = r.height / 2;
    const gx = Math.max(0, Math.min(7 - (kind.w - 1), Math.floor((e.clientX - r.left) / cellW)));
    const gy = Math.max(0, Math.min(1, Math.floor((e.clientY - r.top) / cellH)));
    S.ornaments.push({
      uid: `o${Date.now().toString(36)}`,
      kind: kind.id,
      art: kind.art,
      painting: kind.painting,
      w: kind.w,
      h: kind.h,
      board: board.uid,
      x: gx,
      y: gy,
    });
    saveOrnaments();
    renderCabinet();
    toast(`已放置「${kind.name}」`);
  };
  document.addEventListener("pointermove", onMove);
  document.addEventListener("pointerup", onUp);
}

function renderOrnaments(shelf, board) {
  const layer = document.createElement("div");
  layer.className = "orn-layer";
  S.ornaments
    .filter((o) => o.board === board.uid)
    .forEach((o) => {
      const el = document.createElement("div");
      el.className = "orn-item" + (o.painting ? " is-painting" : "");
      el.textContent = o.art;
      el.style.left = `calc(${(o.x / 8) * 100}% + 4px)`;
      el.style.top = `calc(${(o.y / 2) * 100}% + 4px)`;
      el.style.width = `calc(${(o.w / 8) * 100}% - 8px)`;
      el.style.height = `calc(${(o.h / 2) * 100}% - 8px)`;
      el.title = "点击移除";
      el.addEventListener("click", (ev) => {
        ev.stopPropagation();
        S.ornaments = S.ornaments.filter((x) => x.uid !== o.uid);
        saveOrnaments();
        renderCabinet();
        toast("已移除饰品");
      });
      layer.appendChild(el);
    });
  shelf.appendChild(layer);
}

function openOrnPanel() {
  navHide();
  const p = $("#ornPanel");
  if (!p) return;
  renderOrnTiles();
  p.hidden = false;
  void p.offsetWidth;
  stage.classList.add("orn-open");
}
function closeOrnPanel() {
  const p = $("#ornPanel");
  stage.classList.remove("orn-open");
  setTimeout(() => {
    if (!stage.classList.contains("orn-open") && p) p.hidden = true;
  }, 470);
}


/* ---------------- 均衡器：旋钮四档 + 预设面板 ---------------- */
// 最右灯 = 0 档（无效果），顺时针依次 1/2/3
// 0=最右灯(无效果)，顺时针 1/2/3；红线基准朝上，+180 指向下方灯组
const SYNTH_ROT = [132, 159.5, 194.5, 228];
const DOT_POS = [3, 2, 1, 0];
const SYNTH_PRESETS = [
  { id: "off", name: "直通", desc: "不启用任何效果" },
  { id: "warm", name: "温暖", desc: "低通 + 轻微饱和，人声更近" },
  { id: "wide", name: "宽阔", desc: "立体声加宽 + 短混响" },
  { id: "punch", name: "力度", desc: "低频增强 + 压缩，鼓点更实" },
];

function setSynth(i, silent) {
  const n = ((i % 4) + 4) % 4;
  S.synth = n;
  try { localStorage.setItem("stef.synth", String(n)); } catch {}
  const knob = $("#knob");
  if (knob) knob.style.setProperty("--knob-rot", `${SYNTH_ROT[n]}deg`);
  const dots = [...document.querySelectorAll(".knob-dots i")];
  dots.forEach((d, k) => {
    d.classList.toggle("is-on", DOT_POS[k] === n);
    d.classList.toggle("is-green", n !== 0);
  });
  try {
    const cfg = eq.getCfg();
    const g = n === 0 ? [0, 0, 0, 0, 0, 0, 0, 0] : cfg[n].gains;
    audio.setEq(g);
  } catch {}
  if (!silent) {
    if (n === 0) {
      toast("均衡器：平直");
    } else {
      const c = eq.getCfg()[n];
      const key = c && c.preset !== "custom" ? c.preset : null;
      const nm = key ? eq.EQ_PRESETS[key].name : "自定义";
      toast(`预设${n}：${nm}`);
    }
  }
}

function renderSynthPresets() {
  const box = $("#synthPresets");
  if (!box) return;
  box.innerHTML = "";

  const tabs = document.createElement("div");
  tabs.className = "eq-tabs";
  ["0 直通", "1", "2", "3"].forEach((label, i) => {
    const b = document.createElement("button");
    b.textContent = label;
    b.className = "eq-tab" + (S.synth === i ? " is-on" : "");
    b.addEventListener("click", () => {
      setSynth(i);
      renderSynthPresets();
    });
    tabs.appendChild(b);
  });
  box.appendChild(tabs);

  const cfg = eq.getCfg();
  const cur = S.synth === 0 ? 1 : S.synth;
  const slot = cfg[cur];
  const isCustom = slot.preset === "custom";

  // 预设下拉：自带预设 + 自定义
  const sel = document.createElement("select");
  sel.className = "eq-select";
  sel.innerHTML =
    Object.entries(eq.EQ_PRESETS)
      .map(([k, v]) => `<option value="${k}">${v.name}</option>`)
      .join("") + `<option value="custom">自定义</option>`;
  sel.value = S.synth === 0 ? "flat" : isCustom ? "custom" : slot.preset;
  sel.disabled = S.synth === 0;
  sel.addEventListener("change", () => {
    if (sel.value === "custom") {
      // 进入自定义：保留当前参数，解锁推子
      if (!isCustom) {
        slot.base = isCustom ? slot.base : slot.preset;
        slot.preset = "custom";
        eq.save();
      }
    } else {
      // 选择自带预设：套用曲线并锁定
      slot.preset = sel.value;
      slot.gains = eq.EQ_PRESETS[sel.value].gains.slice();
      eq.save();
    }
    applyEqToPlayer(cur);
    renderSynthPresets();
  });
  box.appendChild(sel);

  // 推子
  const wrap = document.createElement("div");
  wrap.className = "eq-band";
  eq.BANDS.forEach((f, i) => {
    const col = document.createElement("div");
    col.className = "eq-col";
    const val = S.synth === 0 ? 0 : slot.gains[i] || 0;
    col.innerHTML = `
      <span class="eq-db">${val > 0 ? "+" : ""}${val}</span>
      <input type="range" min="-12" max="12" step="1" value="${val}" />
      <span class="eq-hz">${f >= 1000 ? f / 1000 + "k" : f}</span>`;
    const input = col.querySelector("input");
    input.disabled = S.synth === 0 || !isCustom;
    input.addEventListener("input", () => {
      const v = Number(input.value);
      col.querySelector(".eq-db").textContent = (v > 0 ? "+" : "") + v;
      slot.gains[i] = v;
      eq.save();
      applyEqToPlayer(cur);
    });
    wrap.appendChild(col);
  });
  box.appendChild(wrap);

  const tip = document.createElement("p");
  tip.className = "eq-tip";
  tip.textContent = S.synth === 0
    ? "0 档为直通，调高档位后可编辑。"
    : isCustom
      ? "自定义模式：推子可调，该档位将使用当前曲线。"
      : "使用自带预设（只读）。选择「自定义」后可拖动推子。";
  box.appendChild(tip);
}

function applyEqToPlayer(slotIndex) {
  try {
    const cfg = eq.getCfg();
    const g = cfg[slotIndex]?.gains || [0, 0, 0, 0, 0, 0, 0, 0];
    audio.setEq(g);
  } catch {}
}

function openSynthPanel() {
  navHide();
  const p = $("#synthPanel");
  if (!p) return;
  renderSynthPresets();
  p.hidden = false;
  void p.offsetWidth;
  stage.classList.add("synth-open");
}
function closeSynthPanel() {
  const p = $("#synthPanel");
  stage.classList.remove("synth-open");
  setTimeout(() => {
    if (!stage.classList.contains("synth-open") && p) p.hidden = true;
  }, 470);
}

/* ---------------- 次界面开合 ---------------- */
let closeTimer = 0;

// Run after the panel's slide-out really finishes. The old fixed 660ms
// timers could clear the panel while the last few percent of a slow frame
// was still on screen, which looked like a stutter/flash near the end.
function afterPanelTransition(panel, fn, fallback = 780) {
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    if (panel) panel.removeEventListener("transitionend", onEnd);
    fn();
  };
  const onEnd = (e) => {
    if (e.target === panel && e.propertyName === "transform") finish();
  };
  if (panel) panel.addEventListener("transitionend", onEnd);
  setTimeout(finish, fallback);
}
function openList(targetAlbum) {
  if (S.searchOpen) closeSearch();
  navHide();
  if (S.organize) {
    S.organize = false;
    S.orgSel = [];
    document.body.classList.remove("org-mode");
  }
  $("#btnGoCabinet")?.classList.remove("is-active");
  const cab = $("#viewCabinet");
  if (cab && stage.classList.contains("cabinet-open")) {
    stage.classList.remove("cabinet-open");
    afterPanelTransition(cab.querySelector(".cabinet-panel"), () => {
      if (!stage.classList.contains("cabinet-open")) {
        cab.hidden = true;
        cab.style.display = "none";
      }
    }, 760);
  } else if (cab) {
    cab.hidden = true;
    cab.style.display = "none";
  }
  if (targetAlbum != null) {
    S.album = targetAlbum;
  } else {
    const cur = S.tracks[S.index];
    if (cur) {
      const k = S.playingAlbum >= 0 ? S.playingAlbum : S.albums.findIndex((a) => a.tracks.includes(S.index));
      if (k >= 0) S.album = k;
    }
  }
  const target = S.albums[S.album];
  const bi = target ? S.boards.findIndex((b) => b.albums.includes(target.name)) : -1;
  if (bi >= 0) S.board = bi;
  clearTimeout(closeTimer);
  const view = $("#viewList");
  view.hidden = false;
  view.style.display = "flex";
  $("#albumName").textContent = S.albums[S.album]?.name ?? "播放列表";
  if (!$("#sleeves")?.children.length) buildSleeves();
  buildRails();
  updateSleeves();
  renderList();
  // 强制回流，让面板的初始位移生效后再开启过渡
  void view.offsetWidth;
  stage.classList.add("list-open");
  setNavButton(true);
  setAlbumActionButton();
  updateCurrentButton();
}

function closeList() {
  navHide();
  stage.classList.remove("list-open", "cabinet-open");
  setNavButton(false);
  setAlbumActionButton();
  $("#btnGoCabinet")?.classList.remove("is-active");
  closeTimer = 0;
  const viewList = $("#viewList");
  afterPanelTransition(viewList?.querySelector(".list-panel"), () => {
    if (!stage.classList.contains("list-open")) {
      viewList.hidden = true;
      viewList.style.display = "none";
      const tl = $("#trackList");
      if (tl) tl.innerHTML = "";
      const sleeves = $("#sleeves");
      if (sleeves) clearCoverNodes(sleeves);
      S.sleeveEls = [];
      S.sleeveList = [];
    }
  }, 760);
}

/* ---------------- 事件 ---------------- */
function bind() {
  bindSearch();
  $("#btnPlay").addEventListener("click", togglePlay);
  $("#btnPrev").addEventListener("click", () => step(-1));
  $("#btnNext").addEventListener("click", () => step(1));

  $("#btnLike").addEventListener("click", () => {
    const t = S.tracks[S.index];
    if (!t) return;
    if (S.liked.has(t.id)) {
      S.liked.delete(t.id);
      toast("已取消喜欢");
    } else {
      S.liked.add(t.id);
      toast("已喜欢");
    }
    saveLikes();
    syncFavorites();
    $("#btnLike").classList.toggle("is-on", S.liked.has(t.id));
    // 收藏专辑的顺序会变，封套和列表同步刷新
    if (stage.classList.contains("list-open")) {
      updateSleeves();
      renderList();
    }
  });

  for (const sw of $$(".sw")) {
    const key = sw.dataset.sw;
    sw.classList.toggle("on", Boolean(S[key]));
    sw.querySelector(".toggle").addEventListener("click", () => {
      if (key === "repeat") {
        // 循环开关只管开 / 关，循环方式由箭头决定
        const on = setRepeat(!sw.classList.contains("on"));
        toast(on ? `循环已开（${REPEAT_LABELS[repeatMode()]}）` : "循环已关");
        return;
      }
      const on = !sw.classList.contains("on");
      sw.classList.toggle("on", on);
      S[key] = on;
      try { localStorage.setItem(`stef.${key}`, on ? "1" : "0"); } catch {}
      if (key === "lyrics") {
        const box = $("#lyricsFan");
        box.hidden = false;
        box.classList.toggle("on", on);
        if (on) renderLyrics();
      }
    });
    if (key === "repeat") {
      // 箭头只管循环方式：单曲 ⇄ 列表，开关的开 / 关不受影响
      const ico = sw.querySelector(".ico-btn");
      ico?.addEventListener("click", (e) => {
        e.stopPropagation();
        const mode = setRepeatMode(repeatMode() === "one" ? "list" : "one");
        toast(
          S.repeat
            ? `循环方式：${REPEAT_LABELS[mode]}`
            : `循环方式：${REPEAT_LABELS[mode]}（循环已关，拨开关才生效）`,
        );
      });
    }
  }

  $("#btnList").addEventListener("click", () => {
    if (stage.classList.contains("cabinet-open")) closeCabinet();
    else if (stage.classList.contains("list-open")) closeList();
    else openList();
  });

  $$(".album-mode .mode-btn").forEach((b) => {
    b.addEventListener("click", () => {
      const target = b.dataset.mode;
      if (!target) return;
      // C 档就是「循环开 + 列表循环」；U / P 档是「循环关 + 播完下一张 / 停止」
      if (target === "loop") {
        setRepeatMode("list");
        setRepeat(true);
      } else {
        setRepeat(false);
        S.albumMode = target;
        try { localStorage.setItem("stef.albumMode", target); } catch {}
        syncLoopUI();
      }
      const label = {
        next: "播完此专辑，按播放范围播下一张",
        loop: "列表循环：此专辑播完从头再来",
        stop: "播完此专辑停止",
      }[target];
      if (label) toast(label);
    });
  });
  $("#btnAddLibrary")?.addEventListener("click", (e) => {
    e.stopPropagation();
    openMine();
    setMinePage("settings");
    setTimeout(() => $("#btnPickDir")?.click(), 320);
  });

  $("#btnGoCabinet")?.addEventListener("click", () => {
    if (stage.classList.contains("cabinet-open")) cabinetOff();
    else openCabinet();
  });

  $("#btnCurrent")?.addEventListener("click", () => {
    if (stage.classList.contains("cabinet-open")) {
      setOrganize(!S.organize);
      return;
    }
    pulseCurrentButton();
    if (S.index < 0) {
      toast("还没有播放中的歌曲");
      return;
    }
    const k = S.playingAlbum >= 0 ? S.playingAlbum : S.albums.findIndex((a) => a.tracks.includes(S.index));
    if (k >= 0) {
      S.album = k;
      const bi = S.boards.findIndex((b) => b.albums.includes(S.albums[k].name));
      if (bi >= 0 && bi !== S.board) {
        S.board = bi;
        buildSleeves();
      }
    }
    if (stage.classList.contains("cabinet-open")) {
      renderCabinet();
    } else if (stage.classList.contains("list-open")) {
      updateSleeves();
      renderList();
      scrollToCurrent();
    } else {
      openList();
    }
    toast("已定位到正在播放的专辑");
  });
  $("#btnNewAlbum")?.addEventListener("click", () => {
    closeOrnPanel();
    if (stage.classList.contains("edit-open")) {
      closeEditPanel();
      return;
    }
    if (stage.classList.contains("cabinet-open")) {
      // 不退出柜子，直接叠一层新建专辑
      openEditPanel("new");
      return;
    }
    editCurrentAlbum();
  });
  $("#btnEditCancel")?.addEventListener("click", () => closeEditPanel());
  $("#btnEditDone")?.addEventListener("click", () => commitEdit());
  $("#epSearch")?.addEventListener("input", (e) => {
    if (!epState) return;
    epState.filter = e.target.value || "";
    renderEditPanel();
  });
  $("#epSortAlbum")?.addEventListener("click", () => {
    if (!epState) return;
    epState.sortAlbum = epState.sortAlbum === "az" ? "za" : "az";
    epState.orderCustom = true;
    renderEditPanel();
  });
  $("#epSortLib")?.addEventListener("click", () => {
    if (!epState) return;
    epState.sortLib = epState.sortLib === "az" ? "za" : "az";
    renderEditPanel();
  });

  // 曲库：拖动框选；框内未选的选中、已选的取消。点一下仍然只是切换单曲。
  (() => {
    const lib = $("#epLib");
    if (!lib) return;
    let start = null;
    let box = null;
    let moved = false;
    let suppressClick = false;

    const cleanup = () => {
      document.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerup", onUp);
      if (box) box.remove();
      box = null;
      start = null;
    };
    const onMove = (e) => {
      if (!start || !box) return;
      if (!moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 4) return;
      moved = true;
      const left = Math.min(start.x, e.clientX);
      const top = Math.min(start.y, e.clientY);
      const right = Math.max(start.x, e.clientX);
      const bottom = Math.max(start.y, e.clientY);
      Object.assign(box.style, {
        display: "block",
        left: `${left}px`,
        top: `${top}px`,
        width: `${right - left}px`,
        height: `${bottom - top}px`,
      });
    };
    const onUp = (e) => {
      if (box && start && moved) {
        suppressClick = true;
        setTimeout(() => {
          suppressClick = false;
        }, 0);
        const left = Math.min(start.x, e.clientX);
        const top = Math.min(start.y, e.clientY);
        const right = Math.max(start.x, e.clientX);
        const bottom = Math.max(start.y, e.clientY);
        [...lib.querySelectorAll("li")].forEach((li) => {
          const key = li.dataset.key;
          if (!key || !epState) return;
          const r = li.getBoundingClientRect();
          const hit = r.left < right && r.right > left && r.top < bottom && r.bottom > top;
          if (hit) toggleSelected(epState.selLib, key, li);
        });
      }
      cleanup();
    };

    // 拖动结束后紧跟的 click 会被这里吞掉，避免多切换一次
    lib.addEventListener(
      "click",
      (e) => {
        if (!suppressClick) return;
        suppressClick = false;
        e.preventDefault();
        e.stopPropagation();
      },
      true,
    );

    lib.addEventListener("pointerdown", (e) => {
      if (!epState || e.button !== 0) return;
      const r = lib.getBoundingClientRect();
      if (e.clientX > r.right - 12) return; // 滚动条
      start = { x: e.clientX, y: e.clientY };
      moved = false;
      box = document.createElement("div");
      box.className = "ep-marquee";
      document.body.appendChild(box);
      document.addEventListener("pointermove", onMove);
      document.addEventListener("pointerup", onUp);
      e.preventDefault();
    });
  })();
  $("#epAdd")?.addEventListener("click", () => {
    if (!epState) return;
    epState.selLib.forEach((k) => {
      if (!epState.tracks.includes(k)) epState.tracks.push(k);
    });
    epState.selLib.clear();
    renderEditPanel();
  });
  $("#epRemove")?.addEventListener("click", () => {
    if (!epState) return;
    epState.tracks = epState.tracks.filter((k) => !epState.selAlbum.has(k));
    epState.selAlbum.clear();
    renderEditPanel();
  });
  $("#btnLocalCover")?.addEventListener("click", () => $("#epFile")?.click());
  $("#epFile")?.addEventListener("change", (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f || !epState) return;
    const fr = new FileReader();
    fr.onload = () => {
      if (!epState) return;
      epState.cover = String(fr.result || "");
      renderEditPanel();
    };
    fr.readAsDataURL(f);
    e.target.value = "";
  });
  // 滚动条：滚动时短暂显形
  (() => {
    const tl = $("#trackList");
    if (!tl) return;
    let timer = 0;
    tl.addEventListener("scroll", () => {
      tl.classList.add("is-scrolling");
      clearTimeout(timer);
      timer = setTimeout(() => tl.classList.remove("is-scrolling"), 650);
    });
  })();

  // 长标题悬停滚动：距离按实际溢出量算，限制在自身格子内
  (() => {
    const tl = $("#trackList");
    if (!tl) return;
    tl.addEventListener("mouseover", (e) => {
      const li = e.target.closest("li");
      if (!li) return;
      const box = li.querySelector(".tl-title");
      const txt = li.querySelector(".tl-t");
      if (!box || !txt) return;
      const over = txt.scrollWidth - box.clientWidth;
      box.style.setProperty("--tl-shift", over > 4 ? `-${over + 4}px` : "0px");
    });
  })();

  $("#listSearch")?.addEventListener("input", (e) => {
    const q = (e.target.value || "").trim().toLowerCase();
    [...$("#trackList").children].forEach((li) => {
      const hit = !q || li.textContent.toLowerCase().includes(q);
      li.style.display = hit ? "" : "none";
    });
  });
  $("#editCloseZone")?.addEventListener("click", () => closeEditPanel());
  $("#panelCloseZone")?.addEventListener("click", () => closeSynthPanel());
  $("#btnSynthClose")?.addEventListener("click", () => closeSynthPanel());
  $("#btnSynthBtn")?.addEventListener("click", () => openSynthPanel());
  bindOrgMarquee();
  $("#cabShelves")?.addEventListener("contextmenu", (e) => {
    if (!S.organize) return;
    e.preventDefault();
    e.stopPropagation();
    if (S.orgSel.length) {
      showCtxMenu(e.clientX, e.clientY, [
        {
          label: "移动到上一个柜子",
          run: () => moveOrgSelectionToBoard(S.board - 1),
        },
        {
          label: "移动到下一个柜子",
          run: () => moveOrgSelectionToBoard(S.board + 1),
        },
        { label: "移动到新柜子", run: moveOrgSelectionToNewBoard },
        { label: "批量删除专辑", danger: true, run: deleteOrgSelection },
      ]);
      return;
    }
    showCtxMenu(e.clientX, e.clientY, [
      { label: "新建柜子", run: addNewCabinetAndScroll },
      { label: "全选当前柜子", run: selectAllCurrentCabinet },
      { label: "导入乐库中全部音乐", run: importAllAlbumsToCabinet },
      {
        label: S.organize ? "退出整理柜子" : "整理柜子",
        run: () => setOrganize(!S.organize),
      },
    ]);
  });
  // 旋钮活区：下方 120 均分四份对应四档，其余区域顺时针切换
  [...document.querySelectorAll(".knob-sec")].forEach((el) => {
    el.style.pointerEvents = "none";
  });
  $("#knob")?.addEventListener("click", (e) => {
    const r = $("#knob").getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    let ang = (Math.atan2(e.clientX - cx, -(e.clientY - cy)) * 180) / Math.PI;
    if (ang < 0) ang += 360;
    if (ang >= 120 && ang < 240) {
      const seg = Math.floor((ang - 120) / 30);
      setSynth([0, 1, 2, 3][seg]);
      return;
    }
    setSynth((S.synth + 1) % 4);
  });
  [...document.querySelectorAll(".knob-dots i")].forEach((d, i) => {
    d.style.pointerEvents = "auto";
    d.style.cursor = "pointer";
    d.addEventListener("click", (e) => {
      e.stopPropagation();
      setSynth(DOT_POS[i]);
    });
  });
  document.addEventListener("pointerdown", (e) => {
    if (ctxEl && !e.target.closest(".ctx-menu")) hideCtxMenu();
  });

  // Anywhere the page has no custom context menu, replace WebView2's
  // refresh/save-as/print menu with the player menu.
  document.addEventListener("contextmenu", (e) => {
    if (e.defaultPrevented) return;
    e.preventDefault();
    showCtxMenu(e.clientX, e.clientY, playerContextMenuItems());
  });
  window.addEventListener("blur", hideCtxMenu);
  window.addEventListener("beforeunload", saveLastPlay);

  $("#backZone")?.addEventListener("click", () => {
    if (stage.classList.contains("cabinet-open")) closeCabinet();
    else if (stage.classList.contains("list-open")) closeList();
  });
  $("#btnMe")?.addEventListener("click", () => {
    if (S.searchOpen) {
      closeSearch();
      return;
    }
    if (isSearchEntryView()) {
      openSearch();
      return;
    }
    if (stage.classList.contains("mine-open")) closeMine();
    else openMine();
  });
  $("#mineSwitch")?.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-page]");
    if (b) setMinePage(b.dataset.page);
  });
  $("#btnPickDir")?.addEventListener("click", () => document.dispatchEvent(new Event("stef:pick")));
  $("#mineCloseZone")?.addEventListener("click", () => closeMine());
  const qrToggle = $("#supportQrToggle");
  const qrWrap = $("#supportQrWrap");
  if (qrToggle && qrWrap) {
    qrToggle.addEventListener("click", () => {
      const open = qrWrap.hidden;
      qrWrap.hidden = !open;
      qrToggle.classList.toggle("is-open", open);
      qrToggle.setAttribute("aria-expanded", String(open));
      const label = qrToggle.querySelector("span");
      if (label) label.textContent = open ? "收起赞赏码" : "展开赞赏码";
    });
  }
  document.addEventListener("click", (e) => {
    const link = e.target.closest?.("[data-external]");
    if (!link) return;
    e.preventDefault();
    e.stopPropagation();
    const url = link.dataset.external;
    if (!url) return;
    // Direct native invoke is the most reliable path inside WebView2.
    const native = globalThis.__TAURI_INTERNALS__;
    if (native?.invoke) {
      native.invoke("open_url", { url }).catch(() => {
        toast(S.lang === "en" ? "Could not open the browser. Use Copy link." : "浏览器没有打开，请使用“复制链接”。");
      });
    } else {
      bridge.openUrl(url);
    }
  }, true);
  $("#supportCopyLink")?.addEventListener("click", async () => {
    const url = "https://github.com/Stefaniio";
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = url;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    toast(S.lang === "en" ? "GitHub link copied" : "GitHub 链接已复制");
  });
  const sh = $("#mineShuffle");
  if (sh) {
    sh.value = S.shuffleScope;
    sh.addEventListener("change", () => {
      S.shuffleScope = sh.value;
      try { localStorage.setItem("stef.shuffleScope", S.shuffleScope); } catch {}
      const label = { album: "当前专辑内", board: "当前柜板内", all: "整个音乐库" }[S.shuffleScope];
      toast(`随机范围：${label}`);
    });
  }
  const SCOPE_NAMES = {
    cabinet: "同柜循环（不出本柜）",
    cabinetNext: "跨柜顺序播放",
    library: "全部专辑顺序",
  };
  const scopeSel = $("#mineAlbumScope");
  if (scopeSel) {
    scopeSel.value = S.albumScope;
    scopeSel.addEventListener("change", () => {
      toast(`专辑播放范围：${SCOPE_NAMES[setAlbumScope(scopeSel.value)]}`);
    });
  }
  const SKIN_NAMES = { dark: "曜石黑", white: "烤漆白", walnut: "胡桃木", silver: "银灰" };
  const skinSel = $("#mineSkin");
  if (skinSel) {
    skinSel.value = S.skin;
    skinSel.addEventListener("change", () => {
      S.skin = skinSel.value;
      try { localStorage.setItem("stef.skin", S.skin); } catch {}
      applyTheme();
      toast(`已切换到${SKIN_NAMES[S.skin] || S.skin}`);
    });
  }
  const langSel = $("#mineLang");
  if (langSel) {
    langSel.value = S.lang;
    langSel.addEventListener("change", () => setLanguage(langSel.value));
  }
  $("#mineGpuAccel")?.addEventListener("click", () => {
    S.gpuAccel = !S.gpuAccel;
    try { localStorage.setItem("stef.gpuAccel", S.gpuAccel ? "1" : "0"); } catch {}
    bridge.saveSettings?.({ gpu_accel: S.gpuAccel });
    updateGpuAccelButton();
    toast(S.lang === "en"
      ? "GPU setting saved; restart the app to apply it"
      : "GPU 加速设置已保存，重启应用后生效");
  });

  const accentRow = $("#accentRow");
  if (accentRow) {
    ACCENTS.forEach((c) => {
      const b = document.createElement("button");
      b.className = "accent-dot" + (S.accent === c ? " is-on" : "");
      b.style.background = c;
      b.title = c;
      b.addEventListener("click", () => {
        S.accent = c;
        try { localStorage.setItem("stef.accent", c); } catch {}
        applyTheme();
        [...accentRow.children].forEach((x) => x.classList.toggle("is-on", x === b));
      });
      accentRow.appendChild(b);
    });
  }

  const scratchBtn = $("#mineScratch");
  if (scratchBtn) {
    const syncScratch = () => {
      scratchBtn.textContent = S.scratch ? "已开启" : "已关闭";
      scratchBtn.classList.toggle("is-on", S.scratch);
    };
    syncScratch();
    scratchBtn.addEventListener("click", () => {
      S.scratch = !S.scratch;
      try { localStorage.setItem("stef.scratch", S.scratch ? "1" : "0"); } catch {}
      syncScratch();
      toast(S.scratch ? "搓碟音效已开启" : "搓碟音效已关闭");
    });
  }
  const topSel = $("#mineTop");
  const rangeSel = $("#stRange");
  if (rangeSel) {
    rangeSel.value = S.statsRange || "week";
    rangeSel.addEventListener("change", () => {
      S.statsRange = rangeSel.value;
      try { localStorage.setItem("stef.statsRange", S.statsRange); } catch {}
      renderMine();
    });
  }
  const onlineSel = $("#mineOnlineLyrics");
  if (onlineSel) {
    onlineSel.value = S.onlineLyrics || "off";
    onlineSel.addEventListener("change", () => {
      S.onlineLyrics = onlineSel.value;
      try { localStorage.setItem("stef.onlineLyrics", S.onlineLyrics); } catch {}
      if (S.index >= 0) loadLyrics(S.tracks[S.index]);
      toast(
        S.onlineLyrics === "off"
          ? "在线歌词已关闭"
          : S.onlineLyrics === "always"
            ? "将优先使用在线歌词"
            : "无内置歌词时使用在线歌词",
      );
    });
  }
  const coverSel = $("#mineOnlineCover");
  if (coverSel) {
    coverSel.value = S.onlineCover || "fallback";
    coverSel.addEventListener("change", () => {
      S.onlineCover = coverSel.value;
      try { localStorage.setItem("stef.onlineCover", S.onlineCover); } catch {}
      if (S.onlineCover !== "off" && S.index >= 0) maybeFetchCover(S.tracks[S.index]);
      toast(S.onlineCover === "off" ? "在线封面已关闭" : "缺失封面时将自动补全");
    });
  }
  const coverDirEl = $("#mineCoverDir");
  const coverDirBtn = $("#btnCoverDirPick");
  const refreshCoverDir = async () => {
    if (!coverDirEl) return;
    const p = (await bridge.coverCachePath?.()) || "";
    coverDirEl.textContent = p || "仅桌面端可用";
  };
  refreshCoverDir();
  if (coverDirBtn) {
    coverDirBtn.disabled = !isDesktop;
    coverDirBtn.addEventListener("click", async () => {
      const dir = await bridge.pickCoverDir?.();
      if (!dir) return;
      await bridge.saveSettings?.({ cover_cache_dir: dir });
      S.settings = { ...(S.settings || {}), cover_cache_dir: dir };
      refreshCoverDir();
      toast("封面缓存目录已更新，新封面会存到这里");
    });
  }
  const coverDirReset = $("#btnCoverDirReset");
  if (coverDirReset) {
    coverDirReset.disabled = !isDesktop;
    coverDirReset.addEventListener("click", async () => {
      await bridge.saveSettings?.({ cover_cache_dir: null });
      S.settings = { ...(S.settings || {}), cover_cache_dir: null };
      refreshCoverDir();
      toast("已恢复为安装目录内的 cover-cache");
    });
  }
  if (coverDirEl && isDesktop) {
    coverDirEl.style.cursor = "pointer";
    coverDirEl.title = "点击打开封面缓存目录";
    coverDirEl.addEventListener("click", () => bridge.openCoverDir?.());
  }
  const lyricSrcSel = $("#mineLyricSource");
  if (lyricSrcSel) {
    lyricSrcSel.value = S.lyricSource || "auto";
    lyricSrcSel.addEventListener("change", () => {
      S.lyricSource = lyricSrcSel.value;
      try { localStorage.setItem("stef.lyricSource", S.lyricSource); } catch {}
      if (S.index >= 0) loadLyrics(S.tracks[S.index]);
      toast("歌词源已切换");
    });
  }
  renderCustomLyricSources();
  const lyricForm = $("#lyricSourceForm");
  $("#btnAddLyricSource")?.addEventListener("click", () => {
    if (lyricForm) lyricForm.hidden = !lyricForm.hidden;
  });
  $("#lyricSrcCancel")?.addEventListener("click", () => {
    if (lyricForm) lyricForm.hidden = true;
  });
  $("#lyricSrcSave")?.addEventListener("click", () => {
    const name = ($("#lyricSrcName")?.value || "").trim();
    const url = ($("#lyricSrcUrl")?.value || "").trim();
    if (!name || !/^https?:\/\//i.test(url)) {
      toast("请填写名称和 http(s) 歌词地址");
      return;
    }
    const src = { id: `c${Date.now().toString(36)}`, name, url };
    S.customLyricSources.push(src);
    S.lyricSource = `custom:${src.id}`;
    saveCustomLyricSources();
    try { localStorage.setItem("stef.lyricSource", S.lyricSource); } catch {}
    if (lyricForm) lyricForm.hidden = true;
    if ($("#lyricSrcName")) $("#lyricSrcName").value = "";
    if ($("#lyricSrcUrl")) $("#lyricSrcUrl").value = "";
    renderCustomLyricSources();
    if (S.index >= 0) loadLyrics(S.tracks[S.index]);
    toast("已添加自定义歌词源");
  });
  const simpleBtn = $("#mineSimpleCover");
  if (simpleBtn) {
    const syncSimple = () => {
      simpleBtn.textContent = S.simpleCover ? "已开启" : "已关闭";
      simpleBtn.classList.toggle("is-on", S.simpleCover);
    };
    syncSimple();
    simpleBtn.addEventListener("click", () => {
      S.simpleCover = !S.simpleCover;
      try { localStorage.setItem("stef.simpleCover", S.simpleCover ? "1" : "0"); } catch {}
      syncSimple();
      renderNowPlaying();
      toast(S.simpleCover ? "已改用简化唱片封面" : "已恢复专辑封面");
    });
  }
  const fadeBtn = $("#mineFade");
  if (fadeBtn) {
    const syncFade = () => {
      fadeBtn.textContent = S.fade ? "已开启" : "已关闭";
      fadeBtn.classList.toggle("is-on", S.fade);
    };
    syncFade();
    fadeBtn.addEventListener("click", () => {
      S.fade = !S.fade;
      try { localStorage.setItem("stef.fade", S.fade ? "1" : "0"); } catch {}
      if (!S.fade) {
        stopVolumeFade();
        audio.volume = S.volume;
        if (!S.playing) audio.pause();
      }
      syncFade();
      toast(S.fade ? "播放淡入淡出已开启" : "播放淡入淡出已关闭");
    });
  }
  const bgBtn = $("#mineAlbumBg");
  if (bgBtn) {
    const syncBg = () => {
      bgBtn.textContent = S.albumBg ? "已开启" : "已关闭";
      bgBtn.classList.toggle("is-on", S.albumBg);
    };
    syncBg();
    bgBtn.addEventListener("click", () => {
      S.albumBg = !S.albumBg;
      try { localStorage.setItem("stef.albumBg", S.albumBg ? "1" : "0"); } catch {}
      syncBg();
      applyListBackground();
      toast(S.albumBg ? "次界面专辑背景已开启" : "次界面专辑背景已关闭");
    });
  }
  const cabNamesBtn = $("#mineCabNames");
  if (cabNamesBtn) {
    const syncCabNames = () => {
      cabNamesBtn.textContent = S.showCabNames ? "已开启" : "已关闭";
      cabNamesBtn.classList.toggle("is-on", S.showCabNames);
    };
    syncCabNames();
    applyCabNameSetting();
    cabNamesBtn.addEventListener("click", () => {
      S.showCabNames = !S.showCabNames;
      try { localStorage.setItem("stef.showCabNames", S.showCabNames ? "1" : "0"); } catch {}
      syncCabNames();
      applyCabNameSetting();
      toast(S.showCabNames ? "已显示柜子专辑名称" : "已隐藏柜子专辑名称");
    });
  }
  $("#btnExportData")?.addEventListener("click", downloadUserData);
  $("#btnImportData")?.addEventListener("click", () => $("#importDataFile")?.click());
  $("#importDataFile")?.addEventListener("change", async (e) => {
    const input = e.target;
    const file = input.files && input.files[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      input.value = "";
      showConfirm("导入会覆盖当前所有偏好、专辑编辑、点赞、统计、歌词缓存和音乐库位置，是否继续？", () => {
        applyImportedUserData(data);
      });
    } catch {
      input.value = "";
      toast("无法读取这个备份文件");
    }
  });
  $("#btnClearData")?.addEventListener("click", () => {
    showConfirm("确定清空所有用户数据吗？这会清除偏好设置、专辑编辑、点赞、统计、下载的歌词和音乐库位置，并恢复到初始状态。", clearAllUserData);
  });
  $("#confirmNo")?.addEventListener("click", hideConfirm);
  $("#confirmYes")?.addEventListener("click", () => {
    const action = confirmAction;
    hideConfirm();
    if (action) action();
  });
  $("#confirmModal")?.addEventListener("click", (e) => {
    if (e.target && e.target.id === "confirmModal") hideConfirm();
  });
  $("#dotDisplay")?.addEventListener("dblclick", (e) => {
    e.preventDefault();
    openDotColorEditor();
  });
  $("#dotTitleColor")?.addEventListener("input", (e) => {
    S.dotColors.title = e.target.value;
    saveDotColors();
  });
  $("#dotTimeColor")?.addEventListener("input", (e) => {
    S.dotColors.time = e.target.value;
    saveDotColors();
  });
  $("#dotColorReset")?.addEventListener("click", () => {
    S.dotColors = { title: "", time: "" };
    saveDotColors();
    openDotColorEditor();
  });
  $("#dotColorClose")?.addEventListener("click", () => {
    const modal = $("#dotColorModal");
    if (modal) modal.hidden = true;
  });
  $("#dotColorModal")?.addEventListener("click", (e) => {
    if (e.target && e.target.id === "dotColorModal") e.currentTarget.hidden = true;
  });
  if (topSel) {
    topSel.value = localStorage.getItem("stef.topmost") === "1" ? "1" : "0";
    topSel.addEventListener("change", () => {
      const on = topSel.value === "1";
      try { localStorage.setItem("stef.topmost", on ? "1" : "0"); } catch {}
      bridge.setTopmost(on);
      toast(on ? "窗口已置顶" : "窗口已取消置顶");
    });
  }


  $("#btnFullscreen").addEventListener("click", toggleFullscreen);

  $("#btnQueue").addEventListener("click", openList);

  // 滚轮切专辑：不重建 DOM，只改 --i
  let wheelAccum = 0;
  let wheelLockUntil = 0;

  $("#sleeves").addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      if (!S.albums.length) return;
      // 阻尼：累积滚轮位移，每积累 90 才换一张，且换完有 180ms 冷却
      const now = performance.now();
      if (now < wheelLockUntil) return;
      wheelAccum += e.deltaY;
      if (Math.abs(wheelAccum) < 62) return;
      const dir = wheelAccum > 0 ? 1 : -1;
      wheelAccum = 0;
      wheelLockUntil = now + 120;
      // 只在当前柜板内循环，否则封套序号会对不上、动画失效
      const list = S.sleeveList && S.sleeveList.length ? S.sleeveList : boardIndices(S.board);
      if (!list.length) return;
      const pos = Math.max(0, list.indexOf(S.album));
      S.album = list[(pos + dir + list.length) % list.length];
      $("#albumName").textContent = S.albums[S.album].name;
      updateSleeves();
      renderList();
    },
    { passive: false }
  );

  $("#signature").addEventListener("dblclick", () => {
    const v = prompt("自定义个性签名", $("#signature").textContent);
    if (v) $("#signature").textContent = v.slice(0, 20);
  });

  $$("[data-win]").forEach((b) => b.addEventListener("click", async () => {
    try {
      await bridge.window(b.dataset.win);
    } catch (err) {
      toast(String(err || "操作失败"));
    }
  }));

  $(".titlebar").addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || e.target.closest("button")) return;
    bridge.drag();
  });
  // 顶栏不再走系统 drag 区，双击也不最大化
  $(".titlebar").addEventListener("dblclick", (e) => e.preventDefault());

  document.addEventListener("stef:pick", async () => {
    const dir = await bridge.pickFolder();
    if (!dir) return;
    const dirs = currentMusicDirs();
    if (dirs.includes(dir)) {
      toast("这个文件夹已经在乐库里了");
      return;
    }
    await applyMusicDirs([...dirs, dir]);
    toast(`已添加音乐文件夹 · 共 ${S.tracks.length} 首`);
  });

  const flipSwitch = (name) => {
    document.querySelector(`.sw[data-sw="${name}"] .toggle`)?.click();
  };

  window.addEventListener("keydown", (e) => {
    const dotModal = $("#dotColorModal");
    if (dotModal && !dotModal.hidden) {
      if (e.code === "Escape") dotModal.hidden = true;
      e.preventDefault();
      return;
    }
    if ($("#confirmModal") && !$("#confirmModal").hidden) {
      if (e.code === "Escape") hideConfirm();
      e.preventDefault();
      return;
    }
    if (ctxEl) {
      if (e.code === "Escape") {
        e.preventDefault();
        hideCtxMenu();
        return;
      }
      hideCtxMenu();
    }
    // Esc in the global handler must respect the open search panel. This is a
    // fallback for IME/focus situations where the search key handler may not
    // receive the event. Search always closes back to the list, never straight
    // to the main deck.
    if (S.searchOpen && e.code === "Escape") {
      e.preventDefault();
      closeSearch();
      return;
    }
    const tag = e.target?.tagName;
    const typing =
      tag === "INPUT" ||
      tag === "TEXTAREA" ||
      tag === "SELECT" ||
      e.target?.isContentEditable;
    const modOnly = [
      "ShiftLeft", "ShiftRight", "ControlLeft", "ControlRight",
      "AltLeft", "AltRight", "MetaLeft", "MetaRight", "CapsLock",
    ].includes(e.code);

    // Esc 随时可用：优先退出沉浸全屏，再关最上层面板
    if (e.code === "Escape") {
      if (document.body.classList.contains("is-fs")) {
        if (isDesktop) bridge.setFullscreen(false);
        else document.exitFullscreen?.();
        setFsMode(false);
        return;
      }
      document.activeElement?.blur?.();
      if (stage.classList.contains("edit-open")) closeEditPanel();
      else if (stage.classList.contains("synth-open")) closeSynthPanel();
      else if (stage.classList.contains("orn-open")) closeOrnPanel();
      else if (stage.classList.contains("mine-open")) closeMine();
      else if (stage.classList.contains("cabinet-open")) cabinetOff();
      else if (stage.classList.contains("list-open")) closeList();
      return;
    }
    if (typing || e.altKey || e.ctrlKey || e.metaKey) return;

    // 合成器页面：任意按键直接退出
    if (stage.classList.contains("synth-open")) {
      if (!modOnly) {
        e.preventDefault();
        closeSynthPanel();
      }
      return;
    }

    // 编辑 / 新建页：除输入框内正常打字外，任意键取消
    if (stage.classList.contains("edit-open")) {
      if (modOnly) return;
      e.preventDefault();
      closeEditPanel();
      return;
    }

    // 我的界面：X / C / V 切页，其余任意键退出
    if (stage.classList.contains("mine-open")) {
      if (e.code === "KeyX") {
        e.preventDefault();
        setMinePage("stats");
        return;
      }
      if (e.code === "KeyC") {
        e.preventDefault();
        setMinePage("settings");
        return;
      }
      if (e.code === "KeyV") {
        e.preventDefault();
        setMinePage("support");
        return;
      }
      if (modOnly) return;
      e.preventDefault();
      closeMine();
      return;
    }

    // 柜子：只保留快捷键；任意其他键退出柜子
    if (stage.classList.contains("cabinet-open")) {
      const allowed = new Set([
        "KeyW", "KeyA", "KeyS", "KeyD", "Space",
        "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight",
        "PageUp", "PageDown", "KeyQ", "KeyE", "Tab", "KeyB",
        "KeyR", "KeyF", "KeyG", "Backquote", "IntlBackslash", "Backslash",
        "Digit1", "Digit2", "Digit3", "Digit4",
        "KeyZ", "KeyX", "KeyC", "KeyV",
        "ShiftLeft", "ShiftRight",
      ]);
      if (!allowed.has(e.code)) {
        e.preventDefault();
        cabinetOff();
        return;
      }
    }

    const inList = stage.classList.contains("list-open");
    const inCabinet = stage.classList.contains("cabinet-open");
    const overlay = stage.classList.contains("synth-open") || stage.classList.contains("orn-open");
    const stop = () => e.preventDefault();

    if (e.code === "Space") {
      if (e.repeat) return;
      stop();
      if (!e.shiftKey && !overlay && S.navActive && (inList || inCabinet)) {
        if (inCabinet && S.navSide === "albums") {
          navEnterTracks();
        } else {
          navPlaySelected();
        }
      } else {
        togglePlay();
        setTimeout(() => toast(S.playing ? "播放" : "暂停"), 40);
      }
      return;
    }

    // 非主界面的 WASD：通用移动 / 选择（Shift 组合仍走原功能）
    if (
      !e.shiftKey &&
      !overlay &&
      (inList || inCabinet) &&
      ["KeyW", "KeyA", "KeyS", "KeyD"].includes(e.code)
    ) {
      stop();
      handleNavKey(e.code);
      return;
    }

    switch (e.code) {
      case "ArrowUp":
      case "KeyW":
        stop();
        setVolume(S.volume + 0.05);
        toast("音量 +5");
        break;
      case "ArrowDown":
      case "KeyS":
        stop();
        setVolume(S.volume - 0.05);
        toast("音量 -5");
        break;
      case "ArrowRight":
      case "KeyD":
        stop();
        seekBy(5);
        toast("进度 +5s");
        break;
      case "ArrowLeft":
      case "KeyA":
        stop();
        seekBy(-5);
        toast("进度 -5s");
        break;
      case "PageUp":
      case "KeyQ":
        if (e.repeat) return;
        stop();
        shortcutStep(-1);
        break;
      case "PageDown":
      case "KeyE":
        if (e.repeat) return;
        stop();
        shortcutStep(1);
        break;
      case "Tab":
        stop();
        if (inList) {
          closeList();
        } else {
          if (stage.classList.contains("mine-open")) closeMine();
          if (stage.classList.contains("synth-open")) closeSynthPanel();
          if (stage.classList.contains("orn-open")) closeOrnPanel();
          if (stage.classList.contains("edit-open")) closeEditPanel();
          openList();
        }
        break;
      case "KeyB":
        if (e.repeat) return;
        stop();
        $("#btnLike").click();
        break;
      case "Backquote":
      case "IntlBackslash":
      case "Backslash":
        if (e.repeat) return;
        stop();
        setSynth(0);
        break;
      case "Digit1":
      case "Digit2":
      case "Digit3":
        if (e.repeat) return;
        stop();
        setSynth(Number(e.code.slice(-1)));
        break;
      case "Digit4":
        if (e.repeat) return;
        stop();
        $("#btnSynthBtn").click();
        break;
      case "KeyR":
        if (e.repeat) return;
        stop();
        flipSwitch("shuffle");
        toast(S.shuffle ? "随机播放已开" : "随机播放已关");
        break;
      case "KeyF":
        if (e.repeat) return;
        stop();
        flipSwitch("lyrics");
        toast(S.lyrics ? "歌词已开" : "歌词已关");
        break;
      case "KeyG":
        if (e.repeat) return;
        stop();
        toast(
          setRepeat(!S.repeat)
            ? `循环已开（${REPEAT_LABELS[repeatMode()]}）`
            : "循环已关",
        );
        break;
      case "KeyZ":
        if (e.repeat) return;
        stop();
        $("#btnMe").click();
        break;
      case "KeyX":
        if (e.repeat) return;
        stop();
        $("#btnGoCabinet").click();
        break;
      case "KeyC":
        if (e.repeat) return;
        stop();
        $("#btnCurrent").click();
        break;
      case "KeyV":
        if (e.repeat) return;
        stop();
        if (stage.classList.contains("cabinet-open")) {
          openEditPanel("new");
        } else if (!stage.classList.contains("list-open") && S.index < 0) {
          toast("无可编辑专辑");
        } else {
          editCurrentAlbum();
        }
        break;
      default:
        break;
    }
  });
}

/* ---------------- 启动 ---------------- */
async function boot() {
  mountIcons();
  fitStage();
  try {
    for (const key of ["shuffle", "repeat", "lyrics"]) {
      const v = localStorage.getItem(`stef.${key}`);
      if (v != null) S[key] = v === "1";
    }
    S.repeatMode = localStorage.getItem("stef.repeatMode") === "list" ? "list" : "one";
    const am = localStorage.getItem("stef.albumMode");
    if (am === "next" || am === "loop" || am === "stop") S.albumMode = am;
    S.albumScope = normalizeAlbumScope(localStorage.getItem("stef.albumScope"));
    applyRepeatToAlbumMode(); // 开关关着时不能残留“列表循环”，开关开着时要把列表循环落实
    const sr = localStorage.getItem("stef.statsRange") || "week";
    S.statsRange = sr === "month" ? "week" : ["week", "year", "years"].includes(sr) ? sr : "week";
    const fadePref = localStorage.getItem("stef.fade");
    if (fadePref != null) S.fade = fadePref === "1";
    const bgPref = localStorage.getItem("stef.albumBg");
    if (bgPref != null) S.albumBg = bgPref === "1";
    const cabNamesPref = localStorage.getItem("stef.showCabNames");
    if (cabNamesPref != null) S.showCabNames = cabNamesPref === "1";
    try {
      const dc = JSON.parse(localStorage.getItem("stef.dotColors") || "null");
      if (dc && typeof dc === "object") {
        S.dotColors = {
          title: typeof dc.title === "string" ? dc.title : "",
          time: typeof dc.time === "string" ? dc.time : "",
        };
      }
    } catch {}
    S.onlineLyrics = localStorage.getItem("stef.onlineLyrics") || "off";
    S.onlineCover = localStorage.getItem("stef.onlineCover") || "fallback";
    S.lyricSource = localStorage.getItem("stef.lyricSource") || "auto";
    try {
      const raw = JSON.parse(localStorage.getItem("stef.customLyricSources") || "[]");
      if (Array.isArray(raw)) {
        S.customLyricSources = raw.filter((x) => x && x.id && x.name && x.url);
      }
    } catch {}
    try {
      const hidden = JSON.parse(localStorage.getItem("stef.hiddenAlbums") || "[]");
      if (Array.isArray(hidden)) S.hiddenAlbums = new Set(hidden.filter((x) => typeof x === "string"));
    } catch {}
    if (S.lyricSource.startsWith("custom:") && !S.customLyricSources.some((x) => `custom:${x.id}` === S.lyricSource)) {
      S.lyricSource = "auto";
    }
  } catch {}
  bind();
  syncLoopUI();
  setAlbumScope(S.albumScope);
  // 系统媒体键接入：交给与界面按钮完全相同的一套逻辑执行
  bridge.onSmtcControl((cmd) => {
    if (cmd === "next") { step(1); return; }
    if (cmd === "prev") { step(-1); return; }
    if (cmd === "play") { if (!S.playing) togglePlay(); return; }
    if (S.playing) togglePlay(); // pause / stop
  });
new MutationObserver(syncSearchEntry).observe(stage, { attributes: true, attributeFilter: ["class"] });
syncSearchEntry();
setLanguage(S.lang, { silent: true });
  setAlbumActionButton();
  updateCurrentButton();
  applyCabNameSetting();

  S.tracks = reorderByAlbum((await bridge.library()) ?? []);
  S.albums = buildAlbums(S.tracks);
  S.colors = loadColors();
  try {
    const sc = localStorage.getItem("stef.shuffleScope");
    if (sc) S.shuffleScope = sc;
    const fd = localStorage.getItem("stef.folded");
    if (fd) S.folded = JSON.parse(fd) || [];
  } catch {}
  S.stats = loadStats();
  S.ornaments = loadOrnaments();
  try {
    const sc2 = localStorage.getItem("stef.scratch");
    if (sc2 != null) S.scratch = sc2 === "1";
    const sc4 = localStorage.getItem("stef.simpleCover");
    if (sc4 != null) S.simpleCover = sc4 === "1";
    const sk = localStorage.getItem("stef.skin");
    if (sk) S.skin = sk;
    const ac = localStorage.getItem("stef.accent");
    if (ac) S.accent = ac;
    const sv = localStorage.getItem("stef.synth");
    if (sv != null) S.synth = Number(sv) || 0;
  } catch {}
  applyTheme();
  S.settings = (await bridge.settings?.()) || {};
  S.gpuAccel = S.settings.gpu_accel !== false;
  updateGpuAccelButton();

  applyAlbumEdits(); // 名称 / 封面 / 唱片颜色 / 曲目顺序
  initBoards();
  ensureFavorites();
  S.liked = loadLikes();
  syncFavorites(); // 收藏专辑由点赞集合派生

  restoreLastPlay();
  if (localStorage.getItem("stef.topmost") === "1") bridge.setTopmost(true);
  setVolume(S.volume);
  setSynth(S.synth, true);
  renderNowPlaying();
  renderPlayState();
  applyListBackground();
  if (S.lyrics) {
    if (S.index >= 0) loadLyrics(S.tracks[S.index]);
    const box = $("#lyricsFan");
    if (box) {
      box.hidden = false;
      box.classList.add("on");
      renderLyrics();
    }
  }
  tick();

  // 启动时强制回到主界面（避免任何残留状态让面板处于打开态）
  stage.classList.remove("list-open", "cabinet-open");
  ["#viewList", "#viewCabinet"].forEach((sel) => {
    const v = $(sel);
    if (v) {
      v.hidden = true;
      v.style.display = "none";
    }
  });

  // 调试/截图入口：?skin=white&view=list&nofx（nofx 关闭所有过渡，方便截图）
  const qs = new URLSearchParams(location.search);
  if (qs.has("nofx")) document.body.classList.add("nofx");
  if (qs.get("skin")) {
    S.skin = qs.get("skin");
    applyTheme();
  }
  if (qs.get("accent")) {
    S.accent = "#" + qs.get("accent");
    applyTheme();
  }
  const view = qs.get("view");
  if (qs.get("minePage")) S.minePage = qs.get("minePage");
  if (view === "list") openList();
  else if (view === "cabinet") openCabinet();
  else if (view === "mine") openMine();
  else if (view === "synth") openSynthPanel();
  else if (view === "orn") {
    openCabinet();
    openOrnPanel();
  } else if (view === "edit") openEditPanel("new");
  if (qs.has("fs")) setFsMode(true);
}

boot();


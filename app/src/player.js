/* ===================== 播放器 =====================
 * 真实曲库：Rust 原生引擎（symphonia 解码 + EQ/搓碟），前端只发命令、读状态。
 * 演示曲目：打包在应用里的 http(s) 资源，直接交给 <audio>，
 *           不把几十 MB 的 WAV 读成 Blob（旧实现的内存黑洞）。
 * 对外接口与 HTMLAudioElement 基本一致，main.js 无需感知两种模式。
 */

const hasTauri = () => !!(window.__TAURI__ && window.__TAURI__.core);
const invoke = (cmd, args) => window.__TAURI__.core.invoke(cmd, args);

const isLocalPath = (v) => /^[a-zA-Z]:[\\/]/.test(v) || v.startsWith("\\\\");

/* stefmedia://audio?p=<encoded path> → 真实文件路径 */
function urlToPath(u) {
  try {
    const s = String(u || "");
    const q = s.indexOf("?");
    if (q < 0) return null;
    return new URLSearchParams(s.slice(q + 1)).get("p") || null;
  } catch {
    return null;
  }
}

const finite = (n) => (Number.isFinite(n) ? n : 0);

export function createPlayer() {
  const listeners = new Map();
  const emit = (ev) => {
    (listeners.get(ev) || new Set()).forEach((fn) => {
      try {
        fn({ type: ev, target: api });
      } catch (err) {
        console.warn(err);
      }
    });
  };

  const native = new Audio();
  native.preload = "metadata";

  let mode = "rust"; // "rust" | "native"
  let path = null;
  let pos = 0;
  let dur = 0;
  let playing = false;
  let seekAt = 0;
  let timer = 0;
  let endFired = false;
  let volume = 1;
  let gains = [0, 0, 0, 0, 0, 0, 0, 0];

  /* ---- 原生 <audio> 事件转发（仅演示曲目） ---- */
  native.addEventListener("timeupdate", () => {
    if (mode !== "native") return;
    pos = native.currentTime;
    emit("timeupdate");
  });
  const nativeMeta = () => {
    if (mode !== "native") return;
    dur = finite(native.duration);
    emit("loadedmetadata");
    emit("durationchange");
  };
  native.addEventListener("loadedmetadata", nativeMeta);
  native.addEventListener("durationchange", nativeMeta);
  native.addEventListener("play", () => {
    if (mode === "native") playing = true;
  });
  native.addEventListener("pause", () => {
    if (mode !== "native") return;
    playing = false;
    if (!native.ended) emit("pause");
  });
  native.addEventListener("ended", () => {
    if (mode !== "native") return;
    playing = false;
    endFired = true;
    emit("ended");
  });
  native.addEventListener("error", () => {
    if (mode === "native") console.warn("[player] 演示音频加载失败", native.src);
  });

  /* ---- Rust 引擎状态轮询 ---- */
  function poll() {
    if (timer) return;
    timer = setInterval(async () => {
      if (!hasTauri() || mode !== "rust") return;
      try {
        const st = await invoke("audio_status");
        if (Date.now() - seekAt > 500) pos = st.pos || 0;
        dur = st.dur || 0;
        playing = !!st.playing;
        emit("timeupdate");
        if (dur > 0 && pos >= dur - 0.6 && !playing && !endFired) {
          endFired = true;
          emit("ended");
          emit("pause");
        }
      } catch {
        /* 窗口关闭或命令注册失败时静默 */
      }
    }, 250);
  }

  function stopNative() {
    if (!native.src) return;
    native.pause();
    native.removeAttribute("src");
    native.load();
  }

  const api = {
    get src() {
      return mode === "native" ? native.src : path;
    },
    set src(v) {
      const local = urlToPath(v) || (isLocalPath(String(v)) ? String(v) : null);
      if (local) {
        mode = "rust";
        stopNative();
        path = local;
      } else {
        mode = "native";
        path = null;
        native.src = String(v || "");
        native.load();
      }
      pos = 0;
      dur = 0;
      playing = false;
      endFired = false;
    },
    get duration() {
      return mode === "native" ? finite(native.duration) : dur;
    },
    get currentTime() {
      return mode === "native" ? native.currentTime : pos;
    },
    set currentTime(v) {
      const t = Number(v) || 0;
      if (mode === "native") {
        try {
          native.currentTime = t;
        } catch {}
        return;
      }
      pos = t;
      seekAt = Date.now();
      if (hasTauri()) invoke("audio_seek", { t: pos }).catch(() => {});
    },
    get volume() {
      return volume;
    },
    set volume(v) {
      volume = Math.max(0, Math.min(1, Number(v) || 0));
      native.volume = volume;
      if (hasTauri() && mode === "rust") {
        invoke("audio_volume", { v: volume }).catch(() => {});
      }
    },
    muted: false,

    play() {
      if (mode === "native") {
        const p = native.play();
        return p && p.catch ? p.catch((err) => console.warn("[player] 播放失败", err)) : Promise.resolve();
      }
      if (!hasTauri() || !path) return Promise.resolve();
      poll();
      const startAt = pos;
      return invoke("audio_play", { path })
        .then(() => {
          playing = true;
          emit("loadedmetadata");
          if (startAt > 0.2) {
            setTimeout(() => {
              seekAt = Date.now();
              invoke("audio_seek", { t: startAt }).catch(() => {});
            }, 150);
          }
        })
        .catch((e) => console.warn("[player] 播放失败", e));
    },
    pause() {
      if (mode === "native") {
        native.pause();
        return;
      }
      if (hasTauri()) invoke("audio_pause").catch(() => {});
      playing = false;
      emit("pause");
    },
    addEventListener(ev, fn) {
      if (!listeners.has(ev)) listeners.set(ev, new Set());
      listeners.get(ev).add(fn);
    },
    removeEventListener(ev, fn) {
      listeners.get(ev)?.delete(fn);
    },
    setEq(g) {
      gains = g.slice();
      if (!hasTauri() || mode !== "rust") return;
      invoke("audio_eq", { gains: gains.map((v) => Number(v) || 0) }).catch(() => {});
    },
  };

  return api;
}

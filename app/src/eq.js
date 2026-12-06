/* ===================== 8 段图示均衡器配置 =====================
 * 只负责预设与持久化；实际的 biquad 滤波在 Rust 的 eqsource.rs 里，
 * 通过 audio.setEq(gains) 下发音色参数。
 */

const EQ_KEY = "stef.eqCfg";

export const BANDS = [62, 125, 250, 500, 1000, 2000, 4000, 8000];

export const EQ_PRESETS = {
  flat: { name: "平直", gains: [0, 0, 0, 0, 0, 0, 0, 0] },
  pop: { name: "流行", gains: [-1, 2, 4, 3, 0, -1, 1, 2] },
  classical: { name: "古典", gains: [4, 3, 1, 0, 0, 1, 3, 4] },
  live: { name: "现场", gains: [3, 2, 0, -1, 0, 2, 3, 4] },
  vocal: { name: "清澈人声", gains: [-3, -1, 1, 4, 5, 4, 1, -2] },
  bass: { name: "低音增强", gains: [7, 5, 3, 0, -1, -1, 0, 1] },
};

const DEFAULTS = {
  1: { preset: "vocal", gains: EQ_PRESETS.vocal.gains.slice() },
  2: { preset: "live", gains: EQ_PRESETS.live.gains.slice() },
  3: { preset: "bass", gains: EQ_PRESETS.bass.gains.slice() },
};

let cfg = null;

function load() {
  try {
    const raw = localStorage.getItem(EQ_KEY);
    if (raw) {
      const o = JSON.parse(raw);
      if (o && o[1] && o[2] && o[3]) return o;
    }
  } catch {}
  return JSON.parse(JSON.stringify(DEFAULTS));
}

export function getCfg() {
  if (!cfg) cfg = load();
  for (const i of [1, 2, 3]) {
    if (!cfg[i].preset) cfg[i].preset = "vocal";
    if (!cfg[i].base) cfg[i].base = cfg[i].preset;
  }
  return cfg;
}

export function save() {
  try {
    localStorage.setItem(EQ_KEY, JSON.stringify(cfg));
  } catch {}
}

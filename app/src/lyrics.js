/**
 * 歌词：LRC 解析 + 内置演示歌词。
 * 真实曲库后续从音频旁边的同名 .lrc 读取（接口保持一致）。
 */

const DEMO = {
  "Neon Lake": [
    [0.0, "霓虹落在湖面"],
    [3.2, "把整座城市泡软"],
    [6.4, "我沿着光走"],
    [9.6, "像走在一条慢镜头的河"],
    [13.2, "风把影子吹斜"],
    [16.4, "又轻轻扶正"],
    [19.6, "这一夜没有目的地"],
    [22.4, "只有唱针还在走"],
  ],
  "Paper Moon": [
    [0.0, "纸做的月亮挂在天花板"],
    [3.6, "随风扇轻轻摇晃"],
    [7.0, "你说这样也很好"],
    [10.4, "不用真的发光"],
    [13.8, "我把音量调小一点"],
    [17.2, "让房间安静下来"],
    [20.6, "只剩黑胶在转"],
    [23.4, "和一点点回声"],
  ],
  "Static Bloom": [
    [0.0, "电流在空气里开花"],
    [3.0, "沙沙声是它的颜色"],
    [6.2, "调频到某个空白频道"],
    [9.4, "那里什么也没有"],
    [12.6, "只有我们听过的夏天"],
    [15.8, "在一格一格地重播"],
    [19.0, "再把音量调大一点"],
  ],
};

/** 解析 "[mm:ss.xx] 文本" 形式的 LRC，返回按时间排序的行 */
export function parseLrc(text) {
  const out = [];
  for (const raw of String(text).split(/\r?\n/)) {
    const m = raw.match(/^\[(\d{1,2}):(\d{1,2})(?:[.:](\d{1,3}))?\](.*)$/);
    if (!m) continue;
    const t = Number(m[1]) * 60 + Number(m[2]) + (m[3] ? Number(`0.${m[3]}`) : 0);
    const s = m[4].trim();
    if (s) out.push({ t, s });
  }
  out.sort((a, b) => a.t - b.t);
  return out;
}

/** 取某首歌的歌词行；没有则返回空数组 */
export function getLyrics(track) {
  if (!track) return [];
  const title = track.title || "";
  const demo = DEMO[title];
  if (demo) return demo.map(([t, s]) => ({ t, s }));
  if (typeof track.lyrics === "string" && track.lyrics.includes("[")) {
    return parseLrc(track.lyrics);
  }
  return [];
}

/** 当前时间对应的歌词下标，-1 表示还没开始 */
export function lyricIndexAt(lines, time) {
  if (!lines.length) return -1;
  let lo = 0;
  let hi = lines.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].t <= time + 0.05) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans;
}

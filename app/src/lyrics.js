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

/* ---------------- LRC 解析 ---------------- */

// 时间标签： [mm:ss] / [mm:ss.xx] / [mm:ss.xxx] / [mm:ss:xx]，分钟允许 1~3 位
const RE_TIME = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/;
const RE_TIME_G = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
// yrc 行首：[绝对毫秒, 行时长毫秒]
const RE_YRC_HEAD = /^\[(\d{10,13}),\d{1,6}\]/;
// yrc 正文中残留的毫秒头
const RE_YRC_INLINE = /\[\d{10,13},\d{1,6}\]/g;
// yrc 逐字时长标记：(起始,时长[,标志])，只吃纯数字，避免误伤 (Live) 这类文字括号
const RE_YRC_MARK = /\(\s*\d+\s*(?:,\s*\d+\s*){1,2}\)/g;
// [ti:]/[ar:]/[al:]/[by:]/[offset:] 等整行元信息
const RE_META = /^\s*\[[a-zA-Z]+:[^\]]*\]\s*$/;
// 句末标点，合并时据此断句
const RE_ENDS = /[。！？!?…]\s*$/;

/** 时间标签 → 秒 */
function tagToSeconds(min, sec, frac) {
  let ms = 0;
  if (frac) {
    ms =
      frac.length === 3
        ? Number(frac) / 1000
        : frac.length === 1
          ? Number(frac) / 10
          : Number(frac) / 100;
  }
  return Number(min) * 60 + Number(sec) + ms;
}

/** 字符数（忽略空白），用于判断"逐字行" */
function charLen(s) {
  return String(s || "").replace(/\s+/g, "").length;
}

/**
 * 剥离逐字 / yrc 歌词里的残留标记，只留文字。
 * 逐行处理、保留换行，可用来清洗已经缓存过的歌词文本。
 */
export function stripYrcMarks(text) {
  return String(text)
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(RE_YRC_INLINE, "") // [1634217107693,2290]
        .replace(RE_TIME_G, "") // [01:34.10]
        .replace(RE_YRC_MARK, "") // (0,300)
        .replace(/[ \t]+/g, " ")
        .trim(),
    )
    .join("\n");
}

/**
 * 解析 LRC，返回按时间排序的 [{t, s}]。
 * 相比原版：① 行首支持连续多个时间标签（重复副歌会展开成多条）；
 * ② 剥离正文里残留的逐字时间标签与 yrc 时长标记；
 * ③ 兼容 [mm:ss:xx] 与 yrc 绝对毫秒头。
 */
export function parseLrc(text) {
  const lines = String(text).split(/\r?\n/);

  // yrc 用的是绝对毫秒，先找出整首最早值当零点，避免出现十几亿秒
  let baseMs = Infinity;
  for (const raw of lines) {
    const h = raw.trim().match(RE_YRC_HEAD);
    if (h) baseMs = Math.min(baseMs, Number(h[1]));
  }
  if (!Number.isFinite(baseMs)) baseMs = 0;

  const out = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || RE_META.test(line)) continue;

    const stamps = [];
    let rest = line;

    // ① yrc 行首 [绝对毫秒, 行时长]
    const yh = rest.match(RE_YRC_HEAD);
    if (yh) {
      stamps.push((Number(yh[1]) - baseMs) / 1000);
      rest = rest.slice(yh[0].length);
    }

    // ② 常规行首时间标签，可以连续多个：[00:12.00][01:20.50]副歌
    let m;
    while ((m = rest.match(RE_TIME)) && m.index === 0) {
      stamps.push(tagToSeconds(m[1], m[2], m[3]));
      rest = rest.slice(m[0].length);
    }
    if (!stamps.length) continue;

    // ③ 剥掉正文里剩余的标记，只留文字
    const s = stripYrcMarks(rest).replace(/\s+/g, " ").trim();
    if (!s) continue;

    for (const t of stamps) if (Number.isFinite(t) && t >= 0) out.push({ t, s });
  }
  out.sort((a, b) => a.t - b.t);
  return out;
}

/**
 * 逐字歌词合并：整首以"一行一两个字"为主时，按间隔把字并回整句。
 * 普通逐行歌词（短行占比不足一半）原样返回，不受影响。
 * opts:
 *   maxChars   判定逐字行的字数上限，默认 3
 *   maxGap     与上一行的最大合并间隔（秒），默认 1.0
 *   maxLineLen 合并后单句字数上限，超出即断句，默认 18（0 表示不限）
 *   keepWords  为每句保留 words:[{t,s}]，供逐字高亮使用，默认 false
 */
export function mergeCharLines(lines, opts = {}) {
  const { maxChars = 3, maxGap = 1.0, maxLineLen = 18, keepWords = false } = opts;
  const src = Array.isArray(lines) ? lines : [];
  if (src.length < 4) return src.map((l) => ({ ...l }));

  const shortCount = src.filter((l) => charLen(l.s) <= maxChars).length;
  if (shortCount / src.length < 0.5) return src.map((l) => ({ ...l })); // 不是逐字型

  const out = [];
  let lastT = -Infinity;
  for (const ln of src) {
    const prev = out[out.length - 1];
    const gap = ln.t - lastT;
    const tooLong = maxLineLen > 0 && prev && charLen(prev.s) >= maxLineLen;
    const canMerge =
      !!prev &&
      charLen(ln.s) <= maxChars &&
      gap <= maxGap &&
      !RE_ENDS.test(prev.s) &&
      !tooLong;

    if (canMerge) {
      prev.s += ln.s;
      if (keepWords && prev.words) prev.words.push({ t: ln.t, s: ln.s });
    } else {
      const item = { t: ln.t, s: ln.s };
      if (keepWords) item.words = [{ t: ln.t, s: ln.s }];
      out.push(item);
    }
    lastT = ln.t;
  }
  return out;
}

/** 解析 + 逐字合并的一站式入口，渲染端用它即可 */
export function parseLyricText(text) {
  return mergeCharLines(parseLrc(text));
}

/** 取某首歌的歌词行；没有则返回空数组 */
export function getLyrics(track) {
  if (!track) return [];
  const title = track.title || "";
  const demo = DEMO[title];
  if (demo) return demo.map(([t, s]) => ({ t, s }));
  if (typeof track.lyrics === "string" && track.lyrics.includes("[")) {
    return parseLyricText(track.lyrics);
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

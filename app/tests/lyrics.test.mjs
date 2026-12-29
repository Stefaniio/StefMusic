/**
 * 歌词解析的回归测试，零依赖，直接用 `node --test app/tests/` 运行。
 * 重点守住两件事：① 逐字 / yrc 的时间标签绝不能漏进正文；
 * ② 行首多个时间标签（重复副歌）要展开成多条。
 */
import test from "node:test";
import assert from "node:assert/strict";

import {
  parseLrc,
  parseLyricText,
  stripYrcMarks,
  lyricIndexAt,
} from "../src/lyrics.js";

test("parseLrc: 行首多个时间标签展开成多条", () => {
  const out = parseLrc("[00:01.00][00:10.00]重复副歌");
  assert.deepEqual(out, [
    { t: 1, s: "重复副歌" },
    { t: 10, s: "重复副歌" },
  ]);
});

test("parseLrc: 行内残留的时间标签被剥离，不进入正文", () => {
  const out = parseLrc("[00:05.00]前奏[00:05.00]海边");
  assert.equal(out.length, 1);
  assert.equal(out[0].t, 5);
  assert.equal(out[0].s, "前奏海边");
  assert.ok(!out[0].s.includes("["), "正文里不应残留时间标签");
});

test("parseLrc: 剥离 yrc 毫秒头与逐字标记", () => {
  const out = parseLrc("[1634217107693,2290]霓虹落在湖面(0,300)(300,300)");
  assert.equal(out.length, 1);
  assert.equal(out[0].s, "霓虹落在湖面");
  assert.equal(out[0].t, 0); // 绝对毫秒按最早值归零
});

test("parseLrc: 跳过 [ti:]/[ar:] 等元信息行", () => {
  const out = parseLrc("[ti:某某]\n[ar:某某]\n[00:01.00]正文");
  assert.deepEqual(out, [{ t: 1, s: "正文" }]);
});

test("parseLrc: 兼容 [mm:ss:xx] 与 [mm:ss.xxx]", () => {
  const out = parseLrc("[00:01:50]甲\n[00:02.500]乙");
  assert.deepEqual(out, [
    { t: 1.5, s: "甲" },
    { t: 2.5, s: "乙" },
  ]);
});

test("parseLyricText: 逐字型歌词按间隔合并成整句", () => {
  const text = [
    "[00:00.00]霓",
    "[00:00.30]虹",
    "[00:00.60]落",
    "[00:00.90]在",
    "[00:01.20]湖",
    "[00:01.50]面",
    "[00:02.00]下",
  ].join("\n");
  const out = parseLyricText(text);
  assert.deepEqual(out, [{ t: 0, s: "霓虹落在湖面下" }]);
});

test("parseLyricText: 普通逐行歌词原样保留，不被误合并", () => {
  const text = [
    "[00:00.00]第一句完整歌词",
    "[00:03.00]第二句完整歌词",
    "[00:06.00]第三句完整歌词",
    "[00:09.00]第四句完整歌词",
  ].join("\n");
  const out = parseLyricText(text);
  assert.equal(out.length, 4);
  assert.equal(out[2].s, "第三句完整歌词");
});

test("stripYrcMarks: 单行清洗只留文字", () => {
  assert.equal(stripYrcMarks("[1634217107693,2290]你好(0,300)"), "你好");
  assert.equal(stripYrcMarks("[01:34.10]你好"), "你好");
});

test("lyricIndexAt: 二分定位当前行", () => {
  const lines = [
    { t: 0, s: "a" },
    { t: 5, s: "b" },
    { t: 10, s: "c" },
  ];
  assert.equal(lyricIndexAt(lines, -1), -1);
  assert.equal(lyricIndexAt(lines, 0), 0);
  assert.equal(lyricIndexAt(lines, 6), 1);
  assert.equal(lyricIndexAt(lines, 99), 2);
});

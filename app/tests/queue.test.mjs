/**
 * 专辑续播范围（柜子内顺序 / 跨柜顺序 / 全库顺序）的回归测试。
 * 零依赖，`node --test app/tests/` 即可运行。
 */
import test from "node:test";
import assert from "node:assert/strict";

import {
  ALBUM_SCOPES,
  normalizeAlbumScope,
  cabinetIndexFor,
  albumsOfCabinet,
  nextAlbumIndex,
} from "../src/queue.js";

const albums = (names) => names.map((name, i) => ({ name, tracks: [i] }));
const emptyAlbum = (name) => ({ name, tracks: [] });
const boards = (...shelves) =>
  shelves.map((list, i) => ({ name: `柜${i + 1}`, albums: list }));

// 柜1: A B C；柜2: D E；柜3: F
const AL = albums(["A", "B", "C", "D", "E", "F"]);
const BD = boards(["A", "B", "C"], ["D", "E"], ["F"]);
const next = (current, scope, extra = {}) =>
  nextAlbumIndex({ boards: BD, albums: AL, current, scope, ...extra });

test("normalizeAlbumScope: 未知值回落到同柜模式", () => {
  assert.equal(normalizeAlbumScope("cabinetNext"), "cabinetNext");
  assert.equal(normalizeAlbumScope("library"), "library");
  assert.equal(normalizeAlbumScope(undefined), "cabinet");
  assert.equal(normalizeAlbumScope("nonsense"), "cabinet");
  assert.deepEqual(ALBUM_SCOPES, ["cabinet", "cabinetNext", "library"]);
});

test("cabinetIndexFor / albumsOfCabinet: 定位柜子与柜内顺序", () => {
  assert.equal(cabinetIndexFor(BD, AL, 0), 0);
  assert.equal(cabinetIndexFor(BD, AL, 3), 1);
  assert.deepEqual(albumsOfCabinet(BD, AL, 0), [0, 1, 2]);
  assert.deepEqual(albumsOfCabinet(BD, AL, 9), []);
});

test("同柜模式：柜内顺序往下走，不出本柜", () => {
  assert.equal(next(0, "cabinet"), 1);
  assert.equal(next(1, "cabinet"), 2);
});

test("同柜模式：本柜播完回到本柜第一张", () => {
  assert.equal(next(2, "cabinet"), 0);
});

test("跨柜模式：本柜播完进下一个柜子的第一张", () => {
  assert.equal(next(2, "cabinetNext"), 3);
  assert.equal(next(4, "cabinetNext"), 5);
});

test("跨柜模式：最后一个柜子播完绕回第一个柜子", () => {
  assert.equal(next(5, "cabinetNext"), 0);
});

test("全库模式：保持旧行为，按专辑下标顺序", () => {
  assert.equal(next(2, "library"), 3);
  assert.equal(next(5, "library"), 0);
});

test("空柜子被跳过", () => {
  const bd = boards(["A"], [], ["B"]);
  const al = albums(["A", "B"]);
  assert.equal(
    nextAlbumIndex({ boards: bd, albums: al, current: 0, scope: "cabinetNext" }),
    1,
  );
});

test("同一张专辑的柜子只有它自己时：同柜 / 跨柜都不会掉进别的柜子", () => {
  const bd = boards(["A"]);
  assert.equal(
    nextAlbumIndex({ boards: bd, albums: albums(["A", "B"]), current: 0, scope: "cabinet" }),
    0,
  );
});

test("空专辑（如“我的喜欢”还没收藏）被跳过，不会卡在柜子开头", () => {
  // 柜1 头部被 app 塞了空的“我的喜欢”，实际只有 A 可播
  const al = [emptyAlbum("我的喜欢"), ...albums(["A", "B"])];
  const bd = boards(["我的喜欢", "A"]);
  assert.deepEqual(albumsOfCabinet(bd, al, 0), [1]);
  assert.equal(nextAlbumIndex({ boards: bd, albums: al, current: 1, scope: "cabinet" }), 1);
  assert.equal(
    nextAlbumIndex({ boards: bd, albums: al, current: 1, scope: "cabinetNext" }),
    1,
  );
  assert.equal(nextAlbumIndex({ boards: bd, albums: al, current: 1, scope: "library" }), 2);
});

test("专辑不属于任何柜子：退回全库顺序", () => {
  const bd = boards(["A"]);
  const al = albums(["A", "B"]);
  assert.equal(
    nextAlbumIndex({ boards: bd, albums: al, current: 1, scope: "cabinet" }),
    0,
  );
});

test("边界：空音乐库返回 -1，越界下标按第一张处理", () => {
  assert.equal(nextAlbumIndex({ boards: [], albums: [], current: 0 }), -1);
  assert.equal(
    nextAlbumIndex({ boards: BD, albums: AL, current: 99, scope: "library" }),
    1,
  );
});

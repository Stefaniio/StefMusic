/**
 * 专辑级续播决策（纯函数，零依赖，便于 node --test 直接跑）。
 *
 * 现状：一张专辑播完后，`albumMode` 决定「下一张 / 本专辑循环 / 停止」。
 * 这里再补一层「下一张是谁」：
 *   cabinet     —— 只在本柜子里按专辑顺序走，本柜播完回到本柜第一张；
 *   cabinetNext —— 本柜播完进下一个柜子的第一张，最后一个柜子回到第一个；
 *   library     —— 按整个音乐库的专辑顺序（旧行为）。
 */

export const ALBUM_SCOPES = ["cabinet", "cabinetNext", "library"];

export function normalizeAlbumScope(scope) {
  return ALBUM_SCOPES.includes(scope) ? scope : "cabinet";
}

/* 专辑名 → 专辑下标（同名只认第一张，与界面 findIndex 的行为一致） */
function nameIndex(albums) {
  const map = new Map();
  albums.forEach((a, i) => {
    if (a && a.name != null && !map.has(a.name)) map.set(a.name, i);
  });
  return map;
}

/* 某张专辑所属柜子；不在任何柜子里返回 -1 */
export function cabinetIndexFor(boards, albums, albumIndex) {
  const album = albums?.[albumIndex];
  if (!album) return -1;
  for (let bi = 0; bi < (boards?.length || 0); bi += 1) {
    if ((boards[bi]?.albums || []).includes(album.name)) return bi;
  }
  return -1;
}

/* 某个柜子里的专辑下标（按柜子里的排列顺序，忽略已不存在的专辑） */
export function albumsOfCabinet(boards, albums, boardIndex) {
  const board = boards?.[boardIndex];
  if (!board) return [];
  const map = nameIndex(albums || []);
  return (board.albums || [])
    .map((name) => map.get(name))
    .filter((i) => i != null && playable(albums?.[i]));
}

/* 空专辑（例如还没收藏任何歌曲的“我的喜欢”）不能播，续播时要跳过 */
function playable(album) {
  return !!album && Array.isArray(album.tracks) && album.tracks.length > 0;
}

/**
 * 当前专辑的下一张专辑下标。
 * @param {object} o
 * @param {Array} o.boards  柜子列表 [{ albums: [专辑名] }]
 * @param {Array} o.albums  专辑列表 [{ name }]
 * @param {number} o.current 正在播放的专辑下标
 * @param {string} o.scope  cabinet | cabinetNext | library
 * @returns {number} 目标专辑下标；音乐库为空时返回 -1
 */
export function nextAlbumIndex({ boards = [], albums = [], current = -1, scope = "cabinet" } = {}) {
  const total = albums.length;
  if (!total) return -1;
  const cur = Number.isInteger(current) && current >= 0 && current < total ? current : 0;
  const mode = normalizeAlbumScope(scope);

  if (mode === "library") return nextPlayableAlbum(albums, cur);

  const bi = cabinetIndexFor(boards, albums, cur);
  if (bi < 0) return nextPlayableAlbum(albums, cur);

  const list = albumsOfCabinet(boards, albums, bi);
  const at = list.indexOf(cur);
  if (at < 0) return nextPlayableAlbum(albums, cur);
  if (at + 1 < list.length) return list[at + 1];
  /* 本柜最后一张：同柜模式回到本柜开头 */
  if (mode === "cabinet") return list[0];

  /* 跨柜模式：按柜子顺序往后找第一个非空柜子，绕完一圈回到本柜 */
  for (let step = 1; step <= boards.length; step += 1) {
    const next = albumsOfCabinet(boards, albums, (bi + step) % boards.length);
    if (next.length) return next[0];
  }
  return list[0];
}

/* 全库顺序里的下一张可播专辑（跳过空专辑） */
function nextPlayableAlbum(albums, from) {
  const total = albums.length;
  for (let k = 1; k <= total; k += 1) {
    const i = (from + k) % total;
    if (playable(albums[i])) return i;
  }
  return -1;
}

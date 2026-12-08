// 牌の表現
// id: 0-8 萬子(1m-9m), 9-17 筒子(1p-9p), 18-26 索子(1s-9s), 27-33 字牌(東南西北白發中)
export type TileId = number;

export interface Tile {
  id: TileId;
  red?: boolean; // 赤5
}

export const EAST = 27;
export const SOUTH = 28;
export const WEST = 29;
export const NORTH = 30;
export const HAKU = 31;
export const HATSU = 32;
export const CHUN = 33;

export const WIND_NAMES = ['東', '南', '西', '北'];
const HONOR_NAMES = ['東', '南', '西', '北', '白', '發', '中'];
const NUM_KANJI = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
const SUIT_NAMES = ['萬', '筒', '索'];

export const suitOf = (id: TileId) => (id < 27 ? Math.floor(id / 9) : 3);
export const numOf = (id: TileId) => (id < 27 ? (id % 9) + 1 : 0);
export const isHonor = (id: TileId) => id >= 27;
export const isTerminal = (id: TileId) => id < 27 && (id % 9 === 0 || id % 9 === 8);
export const isYaochu = (id: TileId) => isHonor(id) || isTerminal(id);
export const isDragon = (id: TileId) => id >= HAKU;
export const isWind = (id: TileId) => id >= EAST && id <= NORTH;

/** ドラ表示牌 → ドラ */
export function doraFromIndicator(id: TileId): TileId {
  if (id < 27) return suitOf(id) * 9 + ((id % 9) + 1) % 9;
  if (id <= NORTH) return EAST + ((id - EAST + 1) % 4);
  return HAKU + ((id - HAKU + 1) % 3);
}

export function tileName(t: Tile | TileId): string {
  const id = typeof t === 'number' ? t : t.id;
  const red = typeof t === 'number' ? false : !!t.red;
  if (id >= 27) return HONOR_NAMES[id - 27];
  return (red ? '赤' : '') + NUM_KANJI[id % 9] + SUIT_NAMES[suitOf(id)];
}

/** 牌画像のファイル名 */
export function tileImage(t: Tile): string {
  const id = t.id;
  if (id >= 27) return ['Ton', 'Nan', 'Shaa', 'Pei', 'Haku', 'Hatsu', 'Chun'][id - 27];
  const suit = ['Man', 'Pin', 'Sou'][suitOf(id)];
  return `${suit}${numOf(id)}${t.red ? '-Dora' : ''}`;
}

/** "123m456p11z" 形式から牌の配列へ（テストやデバッグ用）。0 は赤5 */
export function parseTiles(s: string): Tile[] {
  const out: Tile[] = [];
  let buf: string[] = [];
  for (const ch of s.replace(/\s/g, '')) {
    if ('mpsz'.includes(ch)) {
      const base = { m: 0, p: 9, s: 18, z: 27 }[ch as 'm' | 'p' | 's' | 'z'];
      for (const d of buf) {
        const n = Number(d);
        if (ch === 'z') out.push({ id: base + n - 1 });
        else if (n === 0) out.push({ id: base + 4, red: true });
        else out.push({ id: base + n - 1 });
      }
      buf = [];
    } else buf.push(ch);
  }
  return out;
}

export const sortTiles = (ts: Tile[]) =>
  [...ts].sort((a, b) => a.id - b.id || Number(!!a.red) - Number(!!b.red));

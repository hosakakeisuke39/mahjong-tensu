// 雀魂（四人打ち段位戦）ルールの点数計算
// - 喰いタン・後付けあり / 赤ドラ各1枚 / 一発・裏ドラ・槓ドラあり
// - 切り上げ満貫なし / 13翻以上は数え役満
// - ダブル役満：四暗刻単騎・国士無双十三面・純正九蓮宝燈・大四喜。役満の複合あり
// - 連風牌の雀頭は4符 / 本場は1本300点
import {
  CHUN, EAST, HAKU, HATSU, NORTH,
  Tile, TileId, doraFromIndicator, isDragon, isHonor, isTerminal, isWind, isYaochu, suitOf,
} from './tiles';

export type MeldType = 'chi' | 'pon' | 'minkan' | 'ankan';
export interface Meld {
  type: MeldType;
  tiles: Tile[];
}

export interface Situation {
  isTsumo: boolean;
  seatWind: number; // 0=東 1=南 2=西 3=北
  roundWind: number;
  riichi: 0 | 1 | 2; // 2 = ダブル立直
  ippatsu: boolean;
  haitei: boolean; // 海底摸月（ツモ）
  houtei: boolean; // 河底撈魚（ロン）
  rinshan: boolean; // 嶺上開花（ツモ）
  chankan: boolean; // 槍槓（ロン）
  honba: number;
  doraIndicators: Tile[];
  uraIndicators: Tile[];
}

export interface Hand {
  /** 手の内の牌（和了牌を含む） */
  concealed: Tile[];
  melds: Meld[];
  winTile: Tile;
  situation: Situation;
}

export interface YakuItem {
  name: string;
  han: number; // 役満は 13 × 倍数ではなく yakuman に倍数を入れる
  yakuman?: number;
}

export interface FuItem {
  label: string;
  fu: number;
}

export interface ScoreResult {
  valid: boolean; // 役があるか
  yaku: YakuItem[];
  han: number;
  fu: number;
  fuItems: FuItem[];
  yakumanCount: number; // 役満の倍数（数え役満は1）
  limitName: string; // 満貫・跳満…・役満
  isDealer: boolean;
  isTsumo: boolean;
  /** ロン：放銃者の支払い / ツモ：子の支払い（子のツモ時）または全員の支払い（親のツモ時）。本場込み */
  payRon?: number;
  payKo?: number;
  payOya?: number;
  basePoints: number; // 本場を除く合計
  honbaPoints: number;
  total: number; // 受け取る合計点（本場込み・供託は除く）
  waitName: string;
}

type GroupKind = 'seq' | 'trip' | 'kan';
interface Group {
  kind: GroupKind;
  tile: TileId; // 順子は先頭の牌
  open: boolean;
  fromMeld: boolean;
}

const ceil100 = (n: number) => Math.ceil(n / 100) * 100;

// ---------- 和了形の分解 ----------

function decomposeSets(counts: number[], start: number, acc: Group[], out: Group[][]) {
  let i = start;
  while (i < 34 && counts[i] === 0) i++;
  if (i === 34) {
    out.push([...acc]);
    return;
  }
  if (counts[i] >= 3) {
    counts[i] -= 3;
    acc.push({ kind: 'trip', tile: i, open: false, fromMeld: false });
    decomposeSets(counts, i, acc, out);
    acc.pop();
    counts[i] += 3;
  }
  if (i < 27 && i % 9 <= 6 && counts[i + 1] > 0 && counts[i + 2] > 0) {
    counts[i]--; counts[i + 1]--; counts[i + 2]--;
    acc.push({ kind: 'seq', tile: i, open: false, fromMeld: false });
    decomposeSets(counts, i, acc, out);
    acc.pop();
    counts[i]++; counts[i + 1]++; counts[i + 2]++;
  }
}

interface Decomp {
  pair: TileId;
  groups: Group[]; // 手の内の面子
}

function decomposeStandard(counts: number[]): Decomp[] {
  const res: Decomp[] = [];
  for (let p = 0; p < 34; p++) {
    if (counts[p] < 2) continue;
    counts[p] -= 2;
    const out: Group[][] = [];
    decomposeSets(counts, 0, [], out);
    for (const g of out) res.push({ pair: p, groups: g });
    counts[p] += 2;
  }
  return res;
}

function meldToGroup(m: Meld): Group {
  const ids = m.tiles.map((t) => t.id).sort((a, b) => a - b);
  if (m.type === 'chi') return { kind: 'seq', tile: ids[0], open: true, fromMeld: true };
  if (m.type === 'pon') return { kind: 'trip', tile: ids[0], open: true, fromMeld: true };
  return { kind: 'kan', tile: ids[0], open: m.type === 'minkan', fromMeld: true };
}

// ---------- 点数 ----------

interface Payment {
  payRon?: number;
  payKo?: number;
  payOya?: number;
  base: number;
  honbaPts: number;
  total: number;
}

export function basicPoints(han: number, fu: number, yakumanCount: number): { base: number; limit: string } {
  if (yakumanCount > 0) {
    const names = ['', '役満', 'ダブル役満', 'トリプル役満', '四倍役満', '五倍役満', '六倍役満'];
    return { base: 8000 * yakumanCount, limit: names[yakumanCount] ?? `${yakumanCount}倍役満` };
  }
  if (han >= 13) return { base: 8000, limit: '数え役満' };
  if (han >= 11) return { base: 6000, limit: '三倍満' };
  if (han >= 8) return { base: 4000, limit: '倍満' };
  if (han >= 6) return { base: 3000, limit: '跳満' };
  const b = fu * 2 ** (han + 2);
  if (han >= 5 || b > 2000) return { base: 2000, limit: '満貫' };
  return { base: b, limit: '' };
}

export function payments(base: number, dealer: boolean, tsumo: boolean, honba: number): Payment {
  if (!tsumo) {
    const p = ceil100(base * (dealer ? 6 : 4));
    return { payRon: p + 300 * honba, base: p, honbaPts: 300 * honba, total: p + 300 * honba };
  }
  if (dealer) {
    const each = ceil100(base * 2);
    return { payKo: each + 100 * honba, base: each * 3, honbaPts: 300 * honba, total: (each + 100 * honba) * 3 };
  }
  const ko = ceil100(base);
  const oya = ceil100(base * 2);
  return {
    payKo: ko + 100 * honba,
    payOya: oya + 100 * honba,
    base: ko * 2 + oya,
    honbaPts: 300 * honba,
    total: ko * 2 + oya + 300 * honba,
  };
}

// ---------- 役判定 ----------

function allTileIds(hand: Hand): TileId[] {
  const ids = hand.concealed.map((t) => t.id);
  for (const m of hand.melds) for (const t of m.tiles) ids.push(t.id);
  return ids;
}

function countDora(hand: Hand, han: number): YakuItem[] {
  const out: YakuItem[] = [];
  if (han === 0) return out;
  const all: Tile[] = [...hand.concealed, ...hand.melds.flatMap((m) => m.tiles)];
  const s = hand.situation;
  const count = (inds: Tile[]) => {
    let n = 0;
    for (const ind of inds) {
      const d = doraFromIndicator(ind.id);
      n += all.filter((t) => t.id === d).length;
    }
    return n;
  };
  const dora = count(s.doraIndicators);
  const red = all.filter((t) => t.red).length;
  const ura = s.riichi ? count(s.uraIndicators) : 0;
  if (dora) out.push({ name: 'ドラ', han: dora });
  if (red) out.push({ name: '赤ドラ', han: red });
  if (ura) out.push({ name: '裏ドラ', han: ura });
  return out;
}

function situationalYaku(hand: Hand, menzen: boolean): YakuItem[] {
  const s = hand.situation;
  const y: YakuItem[] = [];
  if (s.riichi === 2) y.push({ name: 'ダブル立直', han: 2 });
  else if (s.riichi === 1) y.push({ name: '立直', han: 1 });
  if (s.riichi && s.ippatsu) y.push({ name: '一発', han: 1 });
  if (menzen && s.isTsumo) y.push({ name: '門前清自摸和', han: 1 });
  if (s.haitei && s.isTsumo) y.push({ name: '海底摸月', han: 1 });
  if (s.houtei && !s.isTsumo) y.push({ name: '河底撈魚', han: 1 });
  if (s.rinshan && s.isTsumo) y.push({ name: '嶺上開花', han: 1 });
  if (s.chankan && !s.isTsumo) y.push({ name: '槍槓', han: 1 });
  return y;
}

function colorYaku(ids: TileId[], menzen: boolean): YakuItem[] {
  const suits = new Set(ids.filter((i) => !isHonor(i)).map(suitOf));
  const hasHonor = ids.some(isHonor);
  if (suits.size === 1 && !hasHonor) return [{ name: '清一色', han: menzen ? 6 : 5 }];
  if (suits.size === 1 && hasHonor) return [{ name: '混一色', han: menzen ? 3 : 2 }];
  return [];
}

const GREEN = new Set([19, 20, 21, 23, 25, HATSU]); // 2s3s4s6s8s發

function commonYakuman(ids: TileId[]): YakuItem[] {
  const y: YakuItem[] = [];
  if (ids.every(isHonor)) y.push({ name: '字一色', han: 0, yakuman: 1 });
  if (ids.every((i) => GREEN.has(i))) y.push({ name: '緑一色', han: 0, yakuman: 1 });
  if (ids.every(isTerminal)) y.push({ name: '清老頭', han: 0, yakuman: 1 });
  return y;
}

function chuuren(hand: Hand): YakuItem[] {
  if (hand.melds.length) return [];
  const ids = hand.concealed.map((t) => t.id);
  if (ids.some(isHonor)) return [];
  const suit = suitOf(ids[0]);
  if (!ids.every((i) => suitOf(i) === suit)) return [];
  const c = new Array(9).fill(0);
  for (const i of ids) c[i % 9]++;
  const need = [3, 1, 1, 1, 1, 1, 1, 1, 3];
  if (!need.every((n, k) => c[k] >= n)) return [];
  // 和了牌を除いた形が 1112345678999 なら純正
  c[hand.winTile.id % 9]--;
  const junsei = need.every((n, k) => c[k] === n);
  return [{ name: junsei ? '純正九蓮宝燈' : '九蓮宝燈', han: 0, yakuman: junsei ? 2 : 1 }];
}

interface Interp {
  yaku: YakuItem[];
  fu: number;
  fuItems: FuItem[];
  waitName: string;
}

function evalStandard(hand: Hand, d: Decomp, winIdx: number /* -1 = 雀頭 */): Interp | null {
  const s = hand.situation;
  const win = hand.winTile.id;
  const menzen = hand.melds.every((m) => m.type === 'ankan');
  const groups: Group[] = d.groups.map((g) => ({ ...g }));
  let wait: 'ryanmen' | 'kanchan' | 'penchan' | 'shanpon' | 'tanki';
  if (winIdx < 0) wait = 'tanki';
  else {
    const g = groups[winIdx];
    if (g.kind === 'trip') {
      wait = 'shanpon';
      if (!s.isTsumo) g.open = true; // ロンで完成した刻子は明刻扱い
    } else {
      const pos = win - g.tile;
      const n = g.tile % 9; // 0-6
      if (pos === 1) wait = 'kanchan';
      else if ((pos === 2 && n === 0) || (pos === 0 && n === 6)) wait = 'penchan';
      else wait = 'ryanmen';
    }
  }
  const all: Group[] = [...groups, ...hand.melds.map(meldToGroup)];
  const ids = allTileIds(hand);
  const seat = EAST + s.seatWind;
  const round = EAST + s.roundWind;
  const isTrip = (g: Group) => g.kind !== 'seq';
  const closedTrips = all.filter((g) => isTrip(g) && !g.open).length;
  const kans = all.filter((g) => g.kind === 'kan').length;

  // 役満
  const ym: YakuItem[] = [];
  if (closedTrips === 4) ym.push(wait === 'tanki' ? { name: '四暗刻単騎', han: 0, yakuman: 2 } : { name: '四暗刻', han: 0, yakuman: 1 });
  const dragonTrips = all.filter((g) => isTrip(g) && isDragon(g.tile)).length;
  const windTrips = all.filter((g) => isTrip(g) && isWind(g.tile)).length;
  if (dragonTrips === 3) ym.push({ name: '大三元', han: 0, yakuman: 1 });
  if (windTrips === 4) ym.push({ name: '大四喜', han: 0, yakuman: 2 });
  else if (windTrips === 3 && isWind(d.pair)) ym.push({ name: '小四喜', han: 0, yakuman: 1 });
  if (kans === 4) ym.push({ name: '四槓子', han: 0, yakuman: 1 });
  ym.push(...commonYakuman(ids), ...chuuren(hand));

  const waitName = { ryanmen: '両面待ち', kanchan: '嵌張待ち', penchan: '辺張待ち', shanpon: '双碰待ち', tanki: '単騎待ち' }[wait];

  if (ym.length) return { yaku: ym, fu: 0, fuItems: [], waitName };

  const y: YakuItem[] = situationalYaku(hand, menzen);
  const seqs = all.filter((g) => g.kind === 'seq');
  const trips = all.filter(isTrip);
  const pairYakuhai = isDragon(d.pair) || d.pair === seat || d.pair === round;
  const pinfu = menzen && seqs.length === 4 && !pairYakuhai && wait === 'ryanmen';
  if (pinfu) y.push({ name: '平和', han: 1 });
  if (ids.every((i) => !isYaochu(i))) y.push({ name: '断么九', han: 1 });

  // 一盃口・二盃口
  if (menzen) {
    const sc = new Map<number, number>();
    for (const g of seqs) sc.set(g.tile, (sc.get(g.tile) ?? 0) + 1);
    let pairs = 0;
    for (const c of sc.values()) pairs += Math.floor(c / 2);
    if (pairs >= 2) y.push({ name: '二盃口', han: 3 });
    else if (pairs === 1) y.push({ name: '一盃口', han: 1 });
  }

  // 役牌
  for (const g of trips) {
    if (g.tile === HAKU) y.push({ name: '役牌：白', han: 1 });
    if (g.tile === HATSU) y.push({ name: '役牌：發', han: 1 });
    if (g.tile === CHUN) y.push({ name: '役牌：中', han: 1 });
    if (g.tile === seat) y.push({ name: '自風牌', han: 1 });
    if (g.tile === round) y.push({ name: '場風牌', han: 1 });
  }

  // 三色同順・一気通貫
  const seqSet = new Set(seqs.map((g) => g.tile));
  for (let n = 0; n < 7; n++) {
    if (seqSet.has(n) && seqSet.has(n + 9) && seqSet.has(n + 18)) {
      y.push({ name: '三色同順', han: menzen ? 2 : 1 });
      break;
    }
  }
  for (let su = 0; su < 3; su++) {
    if (seqSet.has(su * 9) && seqSet.has(su * 9 + 3) && seqSet.has(su * 9 + 6)) {
      y.push({ name: '一気通貫', han: menzen ? 2 : 1 });
      break;
    }
  }

  // チャンタ・純チャン・混老頭
  const groupHasYaochu = (g: Group) => (g.kind === 'seq' ? isTerminal(g.tile) || isTerminal(g.tile + 2) : isYaochu(g.tile));
  const allYaochuGroups = all.every(groupHasYaochu) && isYaochu(d.pair);
  if (ids.every(isYaochu)) y.push({ name: '混老頭', han: 2 });
  else if (allYaochuGroups && seqs.length > 0) {
    if (ids.some(isHonor)) y.push({ name: '混全帯么九', han: menzen ? 2 : 1 });
    else y.push({ name: '純全帯么九', han: menzen ? 3 : 2 });
  }

  if (trips.length === 4) y.push({ name: '対々和', han: 2 });
  if (closedTrips === 3) y.push({ name: '三暗刻', han: 2 });
  const tripNums = trips.filter((g) => !isHonor(g.tile));
  for (let n = 0; n < 9; n++) {
    if ([0, 1, 2].every((su) => tripNums.some((g) => g.tile === su * 9 + n))) {
      y.push({ name: '三色同刻', han: 2 });
      break;
    }
  }
  if (kans === 3) y.push({ name: '三槓子', han: 2 });
  if (dragonTrips === 2 && isDragon(d.pair)) y.push({ name: '小三元', han: 2 });
  y.push(...colorYaku(ids, menzen));

  // ---- 符 ----
  const fuItems: FuItem[] = [];
  let fu: number;
  if (pinfu && s.isTsumo) {
    fuItems.push({ label: '平和ツモ（固定）', fu: 20 });
    fu = 20;
  } else {
    fuItems.push({ label: '副底', fu: 20 });
    if (menzen && !s.isTsumo) fuItems.push({ label: '門前ロン', fu: 10 });
    if (s.isTsumo && !pinfu) fuItems.push({ label: 'ツモ', fu: 2 });
    for (const g of all) {
      if (g.kind === 'seq') continue;
      const y9 = isYaochu(g.tile);
      let f = g.kind === 'kan' ? 8 : 2;
      if (!g.open) f *= 2;
      if (y9) f *= 2;
      const kind = g.kind === 'kan' ? (g.open ? '明槓' : '暗槓') : g.open ? '明刻' : '暗刻';
      fuItems.push({ label: `${kind}（${y9 ? '么九牌' : '中張牌'}）`, fu: f });
    }
    let pf = 0;
    if (isDragon(d.pair)) pf = 2;
    else {
      if (d.pair === seat) pf += 2;
      if (d.pair === round) pf += 2;
    }
    if (pf) fuItems.push({ label: pf === 4 ? '雀頭（連風牌）' : '雀頭（役牌）', fu: pf });
    if (wait === 'kanchan' || wait === 'penchan' || wait === 'tanki') fuItems.push({ label: waitName, fu: 2 });
    const raw = fuItems.reduce((a, b) => a + b.fu, 0);
    if (!menzen && raw === 20) {
      fuItems.push({ label: '鳴きの平和形ロン（30符扱い）', fu: 10 });
      fu = 30;
    } else fu = Math.ceil(raw / 10) * 10;
  }
  return { yaku: y, fu, fuItems, waitName };
}

function evalChiitoi(hand: Hand): Interp | null {
  if (hand.melds.length) return null;
  const c = new Array(34).fill(0);
  for (const t of hand.concealed) c[t.id]++;
  if (c.filter((n) => n === 2).length !== 7) return null;
  const ids = hand.concealed.map((t) => t.id);
  if (ids.every(isHonor)) return { yaku: [{ name: '字一色', han: 0, yakuman: 1 }], fu: 0, fuItems: [], waitName: '単騎待ち' };
  const y = situationalYaku(hand, true);
  y.push({ name: '七対子', han: 2 });
  if (ids.every((i) => !isYaochu(i))) y.push({ name: '断么九', han: 1 });
  if (ids.every(isYaochu)) y.push({ name: '混老頭', han: 2 });
  y.push(...colorYaku(ids, true));
  return { yaku: y, fu: 25, fuItems: [{ label: '七対子（固定）', fu: 25 }], waitName: '単騎待ち' };
}

function evalKokushi(hand: Hand): Interp | null {
  if (hand.melds.length || hand.concealed.length !== 14) return null;
  const c = new Array(34).fill(0);
  for (const t of hand.concealed) c[t.id]++;
  const orphans = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];
  if (!orphans.every((i) => c[i] >= 1) || orphans.reduce((a, i) => a + c[i], 0) !== 14) return null;
  const thirteen = c[hand.winTile.id] === 2;
  return {
    yaku: [thirteen ? { name: '国士無双十三面', han: 0, yakuman: 2 } : { name: '国士無双', han: 0, yakuman: 1 }],
    fu: 0,
    fuItems: [],
    waitName: thirteen ? '十三面待ち' : '単騎待ち',
  };
}

function finalize(hand: Hand, it: Interp): ScoreResult {
  const s = hand.situation;
  const isDealer = s.seatWind === 0;
  const yakumanCount = it.yaku.reduce((a, y) => a + (y.yakuman ?? 0), 0);
  let yaku = it.yaku;
  let han = 0;
  if (!yakumanCount) {
    han = yaku.reduce((a, y) => a + y.han, 0);
    const dora = countDora(hand, han);
    yaku = [...yaku, ...dora];
    han += dora.reduce((a, y) => a + y.han, 0);
  }
  const valid = yakumanCount > 0 || it.yaku.length > 0;
  const { base, limit } = basicPoints(han, it.fu, yakumanCount);
  const p = payments(base, isDealer, s.isTsumo, s.honba);
  return {
    valid,
    yaku,
    han,
    fu: it.fu,
    fuItems: it.fuItems,
    yakumanCount,
    limitName: limit,
    isDealer,
    isTsumo: s.isTsumo,
    payRon: p.payRon,
    payKo: p.payKo,
    payOya: p.payOya,
    basePoints: p.base,
    honbaPoints: p.honbaPts,
    total: p.total,
    waitName: it.waitName,
  };
}

/** 和了手を評価し、最も高くなる解釈（高点法）を返す。和了形でなければ null */
export function scoreHand(hand: Hand): ScoreResult | null {
  const interps: Interp[] = [];
  const k = evalKokushi(hand);
  if (k) interps.push(k);
  const c7 = evalChiitoi(hand);
  if (c7) interps.push(c7);

  const counts = new Array(34).fill(0);
  for (const t of hand.concealed) counts[t.id]++;
  const win = hand.winTile.id;
  if (hand.concealed.length + hand.melds.length * 3 === 14) {
    for (const d of decomposeStandard(counts)) {
      if (d.groups.length + hand.melds.length !== 4) continue;
      if (d.pair === win) {
        const r = evalStandard(hand, d, -1);
        if (r) interps.push(r);
      }
      d.groups.forEach((g, idx) => {
        const has = g.kind === 'seq' ? win >= g.tile && win <= g.tile + 2 : g.tile === win;
        if (!has) return;
        // 同じ形の面子で同じ待ちを重複評価しない
        if (d.groups.findIndex((h) => h.kind === g.kind && h.tile === g.tile) !== idx) return;
        const r = evalStandard(hand, d, idx);
        if (r) interps.push(r);
      });
    }
  }
  if (!interps.length) return null;
  let best: ScoreResult | null = null;
  for (const it of interps) {
    const r = finalize(hand, it);
    if (!best || (r.valid && !best.valid) || (r.valid === best.valid && (r.total > best.total || (r.total === best.total && r.han > best.han)))) best = r;
  }
  return best;
}

export const NORTH_ID = NORTH;

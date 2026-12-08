import { Hand, Meld, ScoreResult, Situation, scoreHand } from './score';
import { CHUN, EAST, HAKU, HATSU, Tile, TileId, isHonor, isTerminal, isYaochu, suitOf } from './tiles';

export type Level = 'easy' | 'normal' | 'hard' | 'oni';

export const LEVELS: { id: Level; name: string; desc: string; timeLimit: number }[] = [
  { id: 'easy', name: '初級', desc: '門前の基本役だけ。符は20〜40符', timeLimit: 30 },
  { id: 'normal', name: '中級', desc: '鳴きあり。三色・一通・混一色など。満貫まで', timeLimit: 20 },
  { id: 'hard', name: '上級', desc: '全役＋役満。槓子で符が跳ねる', timeLimit: 15 },
  { id: 'oni', name: '鬼', desc: 'ドラ・本場・槓子だらけの難問', timeLimit: 10 },
];

export interface Problem {
  hand: Hand;
  result: ScoreResult;
  level: Level;
}

type Rng = () => number;
const pick = <T,>(rng: Rng, a: T[]): T => a[Math.floor(rng() * a.length)];
const chance = (rng: Rng, p: number) => rng() < p;
/** どの実行環境でも同じ結果になるシャッフル（Fisher-Yates） */
function shuffle<T>(rng: Rng, a: T[]): T[] {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}

interface GGroup {
  kind: 'seq' | 'trip';
  tile: TileId;
}

type Theme =
  | 'free' | 'tanyao' | 'pinfu' | 'yakuhai' | 'honitsu' | 'chinitsu' | 'toitoi' | 'chanta'
  | 'sanshoku' | 'ittsu' | 'iipeikou' | 'daisangen' | 'suuankou' | 'tsuuiisou' | 'ryuuiisou'
  | 'shousuushii' | 'chinroutou' | 'chiitoi' | 'kokushi' | 'chuuren';

const THEMES: Record<Level, [Theme, number][]> = {
  easy: [['free', 3], ['tanyao', 3], ['pinfu', 3], ['yakuhai', 2], ['iipeikou', 1], ['chiitoi', 1]],
  normal: [['free', 2], ['tanyao', 2], ['pinfu', 1], ['yakuhai', 2], ['honitsu', 2], ['toitoi', 1], ['chanta', 1], ['sanshoku', 1], ['ittsu', 1], ['chiitoi', 1], ['chinitsu', 0.5]],
  hard: [['free', 2], ['yakuhai', 2], ['honitsu', 2], ['chinitsu', 1], ['toitoi', 1.5], ['chanta', 1], ['sanshoku', 1], ['ittsu', 1], ['iipeikou', 0.5], ['chiitoi', 1],
    ['daisangen', 0.25], ['suuankou', 0.3], ['tsuuiisou', 0.15], ['ryuuiisou', 0.1], ['shousuushii', 0.15], ['chinroutou', 0.1], ['kokushi', 0.25], ['chuuren', 0.1]],
  oni: [['free', 1], ['yakuhai', 2], ['honitsu', 2], ['chinitsu', 1.5], ['toitoi', 2], ['chanta', 1], ['sanshoku', 1], ['ittsu', 1], ['chiitoi', 1],
    ['daisangen', 0.3], ['suuankou', 0.4], ['tsuuiisou', 0.15], ['ryuuiisou', 0.15], ['shousuushii', 0.2], ['chinroutou', 0.1], ['kokushi', 0.3], ['chuuren', 0.15]],
};

function weighted<T>(rng: Rng, items: [T, number][]): T {
  const total = items.reduce((a, [, w]) => a + w, 0);
  let r = rng() * total;
  for (const [v, w] of items) {
    r -= w;
    if (r <= 0) return v;
  }
  return items[items.length - 1][0];
}

const ALL = Array.from({ length: 34 }, (_, i) => i);
const GREEN_IDS = [19, 20, 21, 23, 25, HATSU];

function tileFilter(theme: Theme, suit: number): (id: TileId) => boolean {
  switch (theme) {
    case 'tanyao': case 'pinfu': return (i) => !isYaochu(i);
    case 'honitsu': return (i) => isHonor(i) || suitOf(i) === suit;
    case 'chinitsu': case 'chuuren': return (i) => suitOf(i) === suit;
    case 'tsuuiisou': return isHonor;
    case 'ryuuiisou': return (i) => GREEN_IDS.includes(i);
    case 'chinroutou': return isTerminal;
    default: return () => true;
  }
}

/** 4面子1雀頭を作る */
function buildGroups(rng: Rng, theme: Theme, counts: number[]): { groups: GGroup[]; pair: TileId } | null {
  const suit = Math.floor(rng() * 3);
  const filter = tileFilter(theme, suit);
  const groups: GGroup[] = [];
  const take = (g: GGroup) => {
    if (g.kind === 'trip') {
      if (counts[g.tile] < 3) return false;
      counts[g.tile] -= 3;
    } else {
      if (g.tile >= 27 || g.tile % 9 > 6) return false;
      if (counts[g.tile] < 1 || counts[g.tile + 1] < 1 || counts[g.tile + 2] < 1) return false;
      counts[g.tile]--; counts[g.tile + 1]--; counts[g.tile + 2]--;
    }
    groups.push(g);
    return true;
  };
  // テーマの核を先に入れる
  const n = Math.floor(rng() * 7);
  switch (theme) {
    case 'sanshoku': for (const s of [0, 1, 2]) take({ kind: 'seq', tile: s * 9 + n }); break;
    case 'ittsu': for (const k of [0, 3, 6]) take({ kind: 'seq', tile: suit * 9 + k }); break;
    case 'iipeikou': { const t = pick(rng, ALL.filter((i) => i < 27 && i % 9 <= 6)); take({ kind: 'seq', tile: t }); take({ kind: 'seq', tile: t }); break; }
    case 'yakuhai': take({ kind: 'trip', tile: pick(rng, [HAKU, HATSU, CHUN, EAST, EAST + 1, EAST + 2, EAST + 3]) }); break;
    case 'daisangen': for (const d of [HAKU, HATSU, CHUN]) take({ kind: 'trip', tile: d }); break;
    case 'shousuushii': { const ws = shuffle(rng, [0, 1, 2, 3]); for (const w of ws.slice(0, 3)) take({ kind: 'trip', tile: EAST + w }); break; }
  }
  const seqOk = !['toitoi', 'suuankou', 'tsuuiisou', 'chinroutou'].includes(theme);
  const seqBias = theme === 'pinfu' ? 1 : theme === 'toitoi' || theme === 'suuankou' ? 0 : theme === 'chanta' ? 0.6 : 0.65;
  let guard = 0;
  while (groups.length < 4 && guard++ < 200) {
    const wantSeq = seqOk && chance(rng, seqBias);
    if (wantSeq) {
      let cands = ALL.filter((i) => i < 27 && i % 9 <= 6 && filter(i) && filter(i + 1) && filter(i + 2));
      if (theme === 'chanta') cands = cands.filter((i) => i % 9 === 0 || i % 9 === 6);
      if (!cands.length) continue;
      take({ kind: 'seq', tile: pick(rng, cands) });
    } else {
      let cands = ALL.filter((i) => filter(i) && counts[i] >= 3);
      if (theme === 'chanta') cands = cands.filter(isYaochu);
      if (!cands.length) continue;
      take({ kind: 'trip', tile: pick(rng, cands) });
    }
  }
  if (groups.length < 4) return null;
  let pairCands = ALL.filter((i) => filter(i) && counts[i] >= 2);
  if (theme === 'chanta') pairCands = pairCands.filter(isYaochu);
  if (theme === 'pinfu') pairCands = pairCands.filter((i) => !isHonor(i));
  if (theme === 'shousuushii') pairCands = pairCands.filter((i) => i >= EAST && i < HAKU);
  if (!pairCands.length) return null;
  const pair = pick(rng, pairCands);
  counts[pair] -= 2;
  return { groups, pair };
}

interface Opts {
  maxOpen: number;
  kanRate: number;
  redRate: number;
  honba: () => number;
  situational: boolean;
}

function levelOpts(level: Level, rng: Rng): Opts {
  switch (level) {
    case 'easy': return { maxOpen: 0, kanRate: 0, redRate: 0.3, honba: () => 0, situational: false };
    case 'normal': return { maxOpen: 2, kanRate: 0, redRate: 0.5, honba: () => (chance(rng, 0.3) ? 1 : 0), situational: false };
    case 'hard': return { maxOpen: 3, kanRate: 0.2, redRate: 0.6, honba: () => (chance(rng, 0.5) ? Math.ceil(rng() * 3) : 0), situational: true };
    case 'oni': return { maxOpen: 4, kanRate: 0.4, redRate: 0.9, honba: () => 1 + Math.floor(rng() * 5), situational: true };
  }
}

function makeRed(rng: Rng, ts: Tile[], redUsed: boolean[], rate: number) {
  for (const t of ts) {
    if (t.id < 27 && t.id % 9 === 4 && !redUsed[suitOf(t.id)] && chance(rng, rate)) {
      t.red = true;
      redUsed[suitOf(t.id)] = true;
    }
  }
}

function drawIndicator(rng: Rng, counts: number[]): Tile {
  const cands = ALL.filter((i) => counts[i] > 0);
  const id = pick(rng, cands);
  counts[id]--;
  return { id };
}

function buildHand(rng: Rng, level: Level): Hand | null {
  const o = levelOpts(level, rng);
  const theme = weighted(rng, THEMES[level]);
  const counts = new Array(34).fill(4);
  const redUsed = [false, false, false];
  let concealed: Tile[] = [];
  const melds: Meld[] = [];

  if (theme === 'chiitoi') {
    const ids = shuffle(rng, ALL).slice(0, 7);
    for (const id of ids) { concealed.push({ id }, { id }); counts[id] -= 2; }
  } else if (theme === 'kokushi') {
    const orph = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];
    for (const id of orph) { concealed.push({ id }); counts[id]--; }
    const extra = pick(rng, orph);
    concealed.push({ id: extra }); counts[extra]--;
  } else if (theme === 'chuuren') {
    const s = Math.floor(rng() * 3) * 9;
    for (const [k, n] of [3, 1, 1, 1, 1, 1, 1, 1, 3].entries()) for (let j = 0; j < n; j++) { concealed.push({ id: s + k }); counts[s + k]--; }
    const extra = s + Math.floor(rng() * 9);
    concealed.push({ id: extra }); counts[extra]--;
  } else {
    const built = buildGroups(rng, theme, counts);
    if (!built) return null;
    const { groups, pair } = built;
    const closedOnly = ['pinfu', 'iipeikou', 'suuankou'].includes(theme);
    const nOpen = closedOnly ? 0 : chance(rng, level === 'easy' ? 0 : 0.6) ? 1 + Math.floor(rng() * o.maxOpen) : 0;
    const order = shuffle(rng, groups.map((_, i) => i));
    const openIdx = new Set(order.slice(0, Math.min(nOpen, o.maxOpen)));
    groups.forEach((g, i) => {
      const tiles = g.kind === 'seq' ? [g.tile, g.tile + 1, g.tile + 2].map((id) => ({ id })) : [g.tile, g.tile, g.tile].map((id) => ({ id }));
      const canKan = g.kind === 'trip' && counts[g.tile] >= 1 && chance(rng, o.kanRate);
      if (openIdx.has(i)) {
        if (canKan) { counts[g.tile]--; melds.push({ type: 'minkan', tiles: [...tiles, { id: g.tile }] }); }
        else melds.push({ type: g.kind === 'seq' ? 'chi' : 'pon', tiles });
      } else if (canKan && chance(rng, 0.6)) {
        counts[g.tile]--;
        melds.push({ type: 'ankan', tiles: [...tiles, { id: g.tile }] });
      } else concealed.push(...tiles);
    });
    concealed.push({ id: pair }, { id: pair });
  }
  if (!concealed.length) return null;
  makeRed(rng, [...concealed, ...melds.flatMap((m) => m.tiles)], redUsed, o.redRate);

  const winTile = { ...pick(rng, concealed) };
  const menzen = melds.every((m) => m.type === 'ankan');
  const kans = melds.filter((m) => m.type === 'minkan' || m.type === 'ankan').length;
  const isTsumo = chance(rng, 0.45);
  const riichiP = level === 'easy' ? 0.7 : 0.55;
  let riichi: 0 | 1 | 2 = menzen && chance(rng, riichiP) ? 1 : 0;
  if (riichi && o.situational && chance(rng, 0.05)) riichi = 2;
  const sit: Situation = {
    isTsumo,
    seatWind: Math.floor(rng() * 4),
    roundWind: chance(rng, 0.7) ? 0 : 1,
    riichi,
    ippatsu: !!riichi && chance(rng, 0.15),
    haitei: o.situational && isTsumo && chance(rng, 0.04),
    houtei: o.situational && !isTsumo && chance(rng, 0.04),
    rinshan: o.situational && isTsumo && kans > 0 && chance(rng, 0.2),
    chankan: o.situational && !isTsumo && chance(rng, 0.03),
    honba: o.honba(),
    doraIndicators: [],
    uraIndicators: [],
  };
  if (sit.haitei && sit.rinshan) sit.haitei = false;
  // 槍槓：他家が加槓した牌でロン → 自分の手にその牌は和了牌の1枚だけ
  const sameAsWin = [...concealed, ...melds.flatMap((m) => m.tiles)].filter((t) => t.id === winTile.id).length;
  if (sit.chankan && sameAsWin !== 1) sit.chankan = false;
  // 槓をはさむと一発は消える。河底・槍槓との同時成立も紛らわしいので出さない
  if (sit.chankan || sit.rinshan || sit.houtei) sit.ippatsu = false;
  for (let i = 0; i < 1 + kans; i++) sit.doraIndicators.push(drawIndicator(rng, counts));
  if (riichi) for (let i = 0; i < 1 + kans; i++) sit.uraIndicators.push(drawIndicator(rng, counts));
  return { concealed, melds, winTile, situation: sit };
}

const EASY_YAKU = /^(立直|一発|門前清自摸和|平和|断么九|一盃口|七対子|役牌|自風牌|場風牌|ドラ|赤ドラ|裏ドラ)/;
const NORMAL_NG = /^(二盃口|三槓子|嶺上開花|槍槓|海底摸月|河底撈魚|ダブル立直)/;

function accept(level: Level, h: Hand, r: ScoreResult): boolean {
  if (!r.valid) return false;
  const kans = h.melds.filter((m) => m.type !== 'chi' && m.type !== 'pon').length;
  const doraHan = r.yaku.filter((y) => y.name.includes('ドラ')).reduce((a, y) => a + y.han, 0);
  switch (level) {
    case 'easy':
      return r.yakumanCount === 0 && kans === 0 && r.han <= 4 && r.fu <= 40 && r.yaku.every((y) => EASY_YAKU.test(y.name));
    case 'normal':
      return r.yakumanCount === 0 && kans === 0 && r.han <= 5 && r.fu <= 50 && !r.yaku.some((y) => NORMAL_NG.test(y.name));
    case 'hard':
      return true;
    case 'oni': {
      const score = [r.fu >= 50, kans >= 1, h.situation.honba >= 2, doraHan >= 3, r.yakumanCount > 0, r.han >= 6].filter(Boolean).length;
      return score >= 2;
    }
  }
}

export function generateProblem(level: Level, rng: Rng = Math.random): Problem {
  for (let i = 0; i < 5000; i++) {
    const h = buildHand(rng, level);
    if (!h) continue;
    const r = scoreHand(h);
    if (!r || !accept(level, h, r)) continue;
    return { hand: h, result: r, level };
  }
  throw new Error('問題の生成に失敗しました');
}

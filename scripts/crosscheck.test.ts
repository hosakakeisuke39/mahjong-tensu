// 自作エンジンと npm の riichi ライブラリで点数を突き合わせる（npx vitest run scripts/crosscheck.test.ts）
import { createRequire } from 'node:module';
import { it } from 'vitest';
import { LEVELS, generateProblem } from '../src/engine/generate';
import { Problem } from '../src/engine/generate';
import { Tile, doraFromIndicator } from '../src/engine/tiles';
const Riichi = createRequire(import.meta.url)('riichi');

const str = (t: Tile) => (t.id >= 27 ? `${t.id - 26}z` : `${t.red ? 0 : (t.id % 9) + 1}${'mps'[Math.floor(t.id / 9)]}`);
const join = (ts: Tile[]) => ts.map(str).join('');
// 鳴きは "123m" "777z" のように数字をまとめて書く
const grp = (ts: Tile[]) => ts.map((t) => str(t).slice(0, -1)).join('') + str(ts[0]).slice(-1);

function toRiichi(p: Problem): string {
  const h = p.hand, s = h.situation;
  const rest = [...h.concealed];
  let wi = rest.findIndex((t) => t.id === h.winTile.id && !!t.red === !!h.winTile.red);
  if (wi < 0) wi = rest.findIndex((t) => t.id === h.winTile.id);
  const [win] = rest.splice(wi, 1);
  let q = join(rest) + (s.isTsumo ? str(win) : `+${str(win)}`);
  if (h.melds.length) {
    q += '+' + h.melds.map((m) => (m.type === 'ankan' ? grp([...m.tiles].sort((a, b) => Number(!!b.red) - Number(!!a.red)).slice(0, 2)) : grp(m.tiles))).join('');
  }
  const dora = [...s.doraIndicators, ...(s.riichi ? s.uraIndicators : [])].map((t) => str({ id: doraFromIndicator(t.id) }));
  if (dora.length) q += '+d' + dora.join('');
  let ex = '';
  if (s.riichi === 2) ex += 'w'; else if (s.riichi) ex += 'r';
  if (s.ippatsu) ex += 'i';
  if (s.haitei || s.houtei) ex += 'h';
  if (s.rinshan || s.chankan) ex += 'k';
  ex += `${s.roundWind + 1}${s.seatWind + 1}`;
  return q + '+' + ex;
}

it('点数の突き合わせ', () => {
  const N = Number(process.env.N ?? 1500);
  const bad: string[] = [];
  let n = 0;
  let penchan = 0;
  let skipped = 0;
  const s0 = (p: Problem) => p.hand.situation.riichi === 2 && p.hand.melds.length > 0;
  for (const lv of LEVELS) {
    for (let i = 0; i < N; i++) {
      const p = generateProblem(lv.id);
      const q = toRiichi(p);
      const ref = new Riichi(q).calc();
      n++;
      const mine = p.result.total - p.result.honbaPoints;
      // 参照ライブラリは辺張待ちの2符を数えないバグがある
      const refPenchanBug = p.result.waitName === '辺張待ち' && ref.han === p.result.han && p.result.fu - ref.fu === 10;
      if (refPenchanBug) { penchan++; continue; }
      // 参照ライブラリは暗槓があるとダブル立直を認めない
      if (s0(p) ) { skipped++; continue; }
      if (ref.ten !== mine) {
        bad.push(`${lv.name} ${q}\n  mine=${mine} ${p.result.fu}符${p.result.han}翻 [${p.result.yaku.map((y) => y.name + (y.yakuman ? '★' + y.yakuman : y.han)).join(',')}]\n  ref =${ref.ten} ${ref.fu}符${ref.han}翻 ${JSON.stringify(ref.yaku)} ${ref.name}`);
      }
    }
  }
  console.log(`checked ${n}, mismatches ${bad.length}, ref penchan bug ${penchan}, skipped(double riichi+ankan) ${skipped}`);
  console.log(bad.slice(0, 25).join('\n'));
});

import { describe, expect, it } from 'vitest';
import { LEVELS, generateProblem } from './generate';

describe('問題生成', () => {
  for (const lv of LEVELS) {
    it(`${lv.name}: 有効な問題を作れる`, () => {
      const t0 = Date.now();
      const names = new Map<string, number>();
      const fus = new Map<number, number>();
      let yakuman = 0;
      for (let i = 0; i < 300; i++) {
        const p = generateProblem(lv.id);
        expect(p.result.valid).toBe(true);
        const tiles = p.hand.concealed.length + p.hand.melds.reduce((a, m) => a + 3, 0);
        expect(tiles).toBe(14);
        expect(p.result.total % 100).toBe(0);
        for (const y of p.result.yaku) names.set(y.name, (names.get(y.name) ?? 0) + 1);
        fus.set(p.result.fu, (fus.get(p.result.fu) ?? 0) + 1);
        if (p.result.yakumanCount) yakuman++;
      }
      const ms = Date.now() - t0;
      console.log(lv.name, `${ms}ms`, 'yakuman', yakuman, [...fus].sort((a, b) => a[0] - b[0]), [...names].sort((a, b) => b[1] - a[1]).slice(0, 40));
      expect(ms / 300).toBeLessThan(50);
    });
  }
});

describe('再現性', () => {
  it('同じシードなら同じ問題', async () => {
    const { problemAt } = await import('../game/rules');
    for (const level of ['easy', 'normal', 'hard', 'oni'] as const) {
      const a = problemAt({ level, seed: 12345 }, 3);
      const b = problemAt({ level, seed: 12345 }, 3);
      expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    }
  });
});

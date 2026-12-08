// ローカルの wrangler dev（:8787）に対して、正解を計算しながら通しで遊ぶ
import { execSync } from 'node:child_process';
import { expect, it } from 'vitest';
import { GameState, problemAt } from '../src/game/rules';

const DP = `e2e-daily-${Date.now()}`;
const B = 'http://localhost:8787';
const post = (p: string, b: unknown) => fetch(B + p, { method: 'POST', body: JSON.stringify(b) }).then((r) => r.json());
const seedOf = (sid: string): GameState => {
  const out = execSync(`npx wrangler d1 execute DB --local --json --command "SELECT state FROM sessions WHERE id='${sid}'"`, { encoding: 'utf8' });
  return JSON.parse(JSON.parse(out)[0].results[0].state);
};

async function play(mode: string, level: string, player: string, name: string, wrongAt: number[] = []) {
  const st = await post('/api/start', { mode, level, playerId: player, name });
  const s = seedOf(st.sessionId);
  let r: any;
  for (let i = 0; ; i++) {
    const ans = wrongAt.includes(i) ? 1 : problemAt(s, i).result.total;
    r = await post('/api/answer', { sessionId: st.sessionId, answer: ans });
    if (r.finished) break;
  }
  return r;
}

it('タイムアタック：全問正解で1位、遅い人は2位', async () => {
  const a = await play('ta10', 'normal', 'e2e-player-aaaa', 'はやい人');
  expect(a.summary.correct).toBe(10);
  expect(a.summary.rank).toBe(1);
  const b = await play('ta10', 'normal', 'e2e-player-bbbb', 'おそい人', [0, 1]);
  expect(b.summary.correct).toBe(8);
  expect(b.summary.timeMs).toBeGreaterThan(20000);
  expect(b.summary.rank).toBe(2);
  expect(b.summary.players).toBe(2);
  const rk = await fetch(`${B}/api/ranking?mode=ta10&level=normal&playerId=e2e-player-bbbb`).then((r) => r.json());
  expect(rk.top.map((x: any) => x.name)).toEqual(['はやい人', 'おそい人']);
  expect(rk.me.rank).toBe(2);
});

it('エンドレス：3回間違えたら終わり、正解数が記録', async () => {
  const r = await play('endless', 'easy', 'e2e-player-aaaa', 'はやい人', [5, 6, 7]);
  expect(r.summary.correct).toBe(5);
  expect(r.summary.value).toBe(5);
  expect(r.summary.rank).toBe(1);
});

it('デイリー：正解で記録、2回目は挑戦不可', async () => {
  const r = await play('daily', 'easy', DP, 'デイリー君');
  expect(r.summary.correct).toBe(1);
  expect(r.summary.rank).toBe(1);
  const again = await post('/api/start', { mode: 'daily', playerId: DP, name: 'デイリー君' });
  expect(again.error).toContain('挑戦済み');
  const rk = await fetch(`${B}/api/ranking?mode=daily&level=easy`).then((r) => r.json());
  expect(rk.top[0].name).toBe('デイリー君');
});

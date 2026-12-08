// ランキング用 API。問題の生成・採点・時間計測はすべてサーバーで行う
import type { Level } from '../src/engine/generate';
import {
  AnswerResponse, FinishSummary, GameState, LEVEL_IDS, Mode, StartResponse,
  applyAnswer, boardOf, dailyOf, higherIsBetter, jstDate, newState, problemAt, scoreOf, timeOf,
} from '../src/game/rules';

interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
}

const MODES: Mode[] = ['ta10', 'ta30', 'endless', 'daily'];

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const err = (message: string, status = 400) => json({ error: message }, status);

function cleanName(n: unknown): string | null {
  if (typeof n !== 'string') return null;
  const s = n.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 12);
  return s.length ? s : null;
}
const cleanId = (s: unknown) => (typeof s === 'string' && /^[a-zA-Z0-9-]{8,64}$/.test(s) ? s : null);

async function rankInfo(db: D1Database, board: string, mode: Mode, playerId: string, value: number) {
  const hib = higherIsBetter(mode);
  const agg = hib ? 'MAX' : 'MIN';
  const cmp = hib ? '>' : '<';
  // 他の人のベストのうち、今回の記録より良いものの数 + 1
  const better = await db
    .prepare(`SELECT COUNT(*) AS n FROM (SELECT ${agg}(value) AS v FROM scores WHERE board = ? AND player_id != ? GROUP BY player_id) WHERE v ${cmp} ?`)
    .bind(board, playerId, value)
    .first<{ n: number }>();
  const players = await db.prepare('SELECT COUNT(DISTINCT player_id) AS n FROM scores WHERE board = ?').bind(board).first<{ n: number }>();
  const best = await db
    .prepare(`SELECT ${agg}(value) AS v FROM scores WHERE board = ? AND player_id = ?`)
    .bind(board, playerId)
    .first<{ v: number | null }>();
  let bestRank: number | null = null;
  if (best?.v != null) {
    const b = await db
      .prepare(`SELECT COUNT(*) AS n FROM (SELECT ${agg}(value) AS v FROM scores WHERE board = ? AND player_id != ? GROUP BY player_id) WHERE v ${cmp} ?`)
      .bind(board, playerId, best.v)
      .first<{ n: number }>();
    bestRank = (b?.n ?? 0) + 1;
  }
  return { rank: (better?.n ?? 0) + 1, players: players?.n ?? 0, best: best?.v ?? null, bestRank };
}

async function start(req: Request, env: Env): Promise<Response> {
  const body = (await req.json().catch(() => null)) as { mode?: string; level?: string; playerId?: string; name?: string } | null;
  const mode = MODES.find((m) => m === body?.mode);
  const playerId = cleanId(body?.playerId);
  const name = cleanName(body?.name);
  if (!mode || !playerId || !name) return err('入力が正しくありません');
  const now = Date.now();
  let level: Level;
  let seed: number;
  const sessionId = crypto.randomUUID();
  if (mode === 'daily') {
    const date = jstDate(now);
    ({ level, seed } = dailyOf(date));
    const ins = await env.DB.prepare('INSERT OR IGNORE INTO daily_plays (date, player_id, session_id, created_at) VALUES (?, ?, ?, ?)')
      .bind(date, playerId, sessionId, now)
      .run();
    if (!ins.meta.changes) return err('今日のデイリー問題はもう挑戦済みです。また明日挑戦してください', 409);
  } else {
    const l = LEVEL_IDS.find((x) => x === body?.level);
    if (!l) return err('難易度が正しくありません');
    level = l;
    seed = crypto.getRandomValues(new Uint32Array(1))[0];
  }
  const state = newState(mode, level, seed, now);
  await env.DB.prepare('INSERT INTO sessions (id, player_id, name, state, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(sessionId, playerId, name, JSON.stringify(state), now)
    .run();
  const res: StartResponse = { sessionId, mode, level, hand: problemAt(state, 0).hand, idx: 0, lives: state.lives, ranked: true };
  return json(res);
}

async function answer(req: Request, env: Env): Promise<Response> {
  const body = (await req.json().catch(() => null)) as { sessionId?: string; answer?: number | null } | null;
  const sid = cleanId(body?.sessionId);
  if (!sid) return err('セッションが正しくありません');
  const value = typeof body?.answer === 'number' && Number.isInteger(body.answer) && body.answer >= 0 && body.answer < 1_000_000 ? body.answer : null;
  const row = await env.DB.prepare('SELECT player_id, name, state FROM sessions WHERE id = ?').bind(sid).first<{ player_id: string; name: string; state: string }>();
  if (!row) return err('セッションが見つかりません', 404);
  const s = JSON.parse(row.state) as GameState;
  if (s.finished) return err('このゲームはもう終わっています', 409);
  const now = Date.now();
  const out = applyAnswer(s, value, now);
  // 同時に2回答えられないよう、読んだときの問題番号のままなら更新する
  const upd = await env.DB.prepare("UPDATE sessions SET state = ? WHERE id = ? AND json_extract(state, '$.idx') = ?")
    .bind(JSON.stringify(s), sid, s.idx - 1)
    .run();
  if (!upd.meta.changes) return err('回答が重複しました', 409);

  const res: AnswerResponse = {
    ...out, lives: s.lives, meter: s.meter, streak: s.streak, wrong: s.wrong, correctCount: s.correct, finished: s.finished,
  };
  if (!s.finished) {
    res.next = problemAt(s, s.idx).hand;
  } else {
    const date = s.mode === 'daily' ? jstDate(s.startedAt) : undefined;
    const board = boardOf(s.mode, s.level, date);
    const value = scoreOf(s);
    if (value != null) {
      await env.DB.prepare('INSERT INTO scores (board, player_id, name, value, created_at) VALUES (?, ?, ?, ?, ?)')
        .bind(board, row.player_id, row.name, value, now)
        .run();
    }
    const info = value != null ? await rankInfo(env.DB, board, s.mode, row.player_id, value) : null;
    const problems = Array.from({ length: s.idx }, (_, i) => problemAt(s, i));
    const summary: FinishSummary = {
      problems, answers: s.answers, results: s.results, timeMs: timeOf(s), correct: s.correct, value,
      rank: info?.rank ?? null, players: info?.players ?? 0, best: info?.best ?? null, bestRank: info?.bestRank ?? null,
      isBest: value != null && info?.best === value,
    };
    res.summary = summary;
  }
  return json(res);
}

async function ranking(url: URL, env: Env): Promise<Response> {
  const mode = MODES.find((m) => m === url.searchParams.get('mode'));
  if (!mode) return err('モードが正しくありません');
  const playerId = cleanId(url.searchParams.get('playerId'));
  let board: string;
  let level: Level;
  let date: string | undefined;
  if (mode === 'daily') {
    date = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get('date') ?? '') ? url.searchParams.get('date')! : jstDate();
    level = dailyOf(date).level;
    board = boardOf(mode, level, date);
  } else {
    const l = LEVEL_IDS.find((x) => x === url.searchParams.get('level'));
    if (!l) return err('難易度が正しくありません');
    level = l;
    board = boardOf(mode, level);
  }
  const hib = higherIsBetter(mode);
  const agg = hib ? 'MAX' : 'MIN';
  const order = hib ? 'DESC' : 'ASC';
  const { results } = await env.DB.prepare(
    `SELECT player_id, ${agg}(value) AS value, MIN(created_at) AS at FROM scores WHERE board = ? GROUP BY player_id ORDER BY value ${order}, at ASC LIMIT 50`,
  )
    .bind(board)
    .all<{ player_id: string; value: number }>();
  // 名前は最新のものを使う
  const names = new Map<string, string>();
  if (results.length) {
    const ids = results.map((r) => r.player_id);
    const q = await env.DB.prepare(
      `SELECT player_id, name FROM scores WHERE board = ? AND player_id IN (${ids.map(() => '?').join(',')}) ORDER BY created_at ASC`,
    )
      .bind(board, ...ids)
      .all<{ player_id: string; name: string }>();
    for (const r of q.results) names.set(r.player_id, r.name);
  }
  let rank = 0;
  let prev: number | null = null;
  const top = results.map((r, i) => {
    if (r.value !== prev) rank = i + 1;
    prev = r.value;
    return { rank, name: names.get(r.player_id) ?? '名無し', value: r.value, me: r.player_id === playerId };
  });
  let me = null;
  if (playerId) {
    const best = await env.DB.prepare(`SELECT ${agg}(value) AS v FROM scores WHERE board = ? AND player_id = ?`).bind(board, playerId).first<{ v: number | null }>();
    if (best?.v != null) me = { value: best.v, ...(await rankInfo(env.DB, board, mode, playerId, best.v)) };
  }
  const players = await env.DB.prepare('SELECT COUNT(DISTINCT player_id) AS n FROM scores WHERE board = ?').bind(board).first<{ n: number }>();
  return json({ mode, level, date, top, me, players: players?.n ?? 0 });
}

async function daily(url: URL, env: Env): Promise<Response> {
  const date = jstDate();
  const { level } = dailyOf(date);
  const playerId = cleanId(url.searchParams.get('playerId'));
  let played = false;
  if (playerId) {
    const r = await env.DB.prepare('SELECT 1 AS x FROM daily_plays WHERE date = ? AND player_id = ?').bind(date, playerId).first();
    played = !!r;
  }
  return json({ date, level, played });
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    try {
      if (url.pathname === '/api/start' && req.method === 'POST') return await start(req, env);
      if (url.pathname === '/api/answer' && req.method === 'POST') return await answer(req, env);
      if (url.pathname === '/api/ranking' && req.method === 'GET') return await ranking(url, env);
      if (url.pathname === '/api/daily' && req.method === 'GET') return await daily(url, env);
      if (url.pathname.startsWith('/api/')) return err('見つかりません', 404);
    } catch (e) {
      console.error(e);
      return err('サーバーでエラーが起きました', 500);
    }
    return env.ASSETS.fetch(req);
  },
} satisfies ExportedHandler<Env>;

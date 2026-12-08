// 1回のゲームの進め方。ランキング対象はサーバー、つながらないときは端末内で練習
import type { Level } from './engine/generate';
import {
  AnswerResponse, FinishSummary, GameState, Mode, StartResponse,
  applyAnswer, newState, problemAt, scoreOf, timeOf,
} from './game/rules';

export interface Session {
  ranked: boolean;
  start(): Promise<StartResponse>;
  answer(value: number | null): Promise<AnswerResponse>;
}

// ---- プレイヤー情報（端末に保存） ----
const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* 保存できない環境 */ } };

export function playerId(): string {
  let id = get('tensu-player');
  if (!id) {
    id = crypto.randomUUID();
    set('tensu-player', id);
  }
  return id;
}
export const playerName = () => get('tensu-name');
export const setPlayerName = (n: string) => set('tensu-name', n);

export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { ...init, headers: { 'content-type': 'application/json' } });
  } catch {
    throw new ApiError('サーバーにつながりません。通信状況を確認してください', 0);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError((data as { error?: string }).error ?? `エラー（${res.status}）`, res.status);
  return data as T;
}

export class RemoteSession implements Session {
  ranked = true;
  private id = '';
  constructor(private mode: Mode, private level: Level) {}
  async start() {
    const r = await api<StartResponse>('/api/start', {
      method: 'POST',
      body: JSON.stringify({ mode: this.mode, level: this.level, playerId: playerId(), name: playerName() }),
    });
    this.id = r.sessionId;
    return r;
  }
  answer(value: number | null) {
    return api<AnswerResponse>('/api/answer', { method: 'POST', body: JSON.stringify({ sessionId: this.id, answer: value }) });
  }
}

/** サーバーにつながらないときの練習用（ランキングには載らない） */
export class LocalSession implements Session {
  ranked = false;
  private s!: GameState;
  constructor(private mode: Mode, private level: Level) {}
  async start() {
    const now = Date.now();
    this.s = newState(this.mode, this.level, (Math.random() * 2 ** 32) >>> 0, now);
    return { sessionId: 'local', mode: this.mode, level: this.level, hand: problemAt(this.s, 0).hand, idx: 0, lives: 3, ranked: false };
  }
  async answer(value: number | null) {
    const s = this.s;
    const out = applyAnswer(s, value, Date.now());
    const res: AnswerResponse = { ...out, lives: s.lives, meter: s.meter, streak: s.streak, wrong: s.wrong, correctCount: s.correct, finished: s.finished };
    if (!s.finished) res.next = problemAt(s, s.idx).hand;
    else {
      const key = `tensu-best-${s.mode}-${s.level}`;
      const value = scoreOf(s);
      const prev = get(key) == null ? null : Number(get(key));
      const better = value != null && (prev == null || (s.mode === 'endless' ? value > prev : value < prev));
      if (better) set(key, String(value));
      const summary: FinishSummary = {
        problems: Array.from({ length: s.idx }, (_, i) => problemAt(s, i)),
        answers: s.answers, results: s.results, timeMs: timeOf(s), correct: s.correct, value,
        rank: null, players: 0, best: better ? value : prev, bestRank: null, isBest: better,
      };
      res.summary = summary;
    }
    return res;
  }
}

export interface RankingResponse {
  mode: Mode;
  level: Level;
  date?: string;
  top: { rank: number; name: string; value: number; me: boolean }[];
  me: { value: number; rank: number; players: number; bestRank: number | null } | null;
  players: number;
}
export const fetchRanking = (mode: Mode, level: Level) =>
  api<RankingResponse>(`/api/ranking?mode=${mode}&level=${level}&playerId=${playerId()}`);
export const fetchDaily = () => api<{ date: string; level: Level; played: boolean }>(`/api/daily?playerId=${playerId()}`);

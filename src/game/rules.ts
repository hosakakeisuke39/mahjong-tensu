// ゲームの進行ルール。ブラウザ（練習）とサーバー（ランキング）の両方で同じものを使う
import { LEVELS, Level, Problem, generateProblem } from '../engine/generate';
import { Hand } from '../engine/score';

export type Mode = 'ta10' | 'ta30' | 'endless' | 'daily';

export const PENALTY_MS = 10_000;
export const METER_DECAY = 7; // 1秒あたり
export const GRACE_MS = 2_500; // 通信の遅れを見込んだ猶予
export const LEVEL_IDS: Level[] = ['easy', 'normal', 'hard', 'oni'];

export const totalOf = (m: Mode) => (m === 'ta10' ? 10 : m === 'ta30' ? 30 : m === 'daily' ? 1 : Infinity);
export const limitMsOf = (l: Level) => LEVELS.find((x) => x.id === l)!.timeLimit * 1000;

/** 再現できる乱数（mulberry32） */
export function rngFrom(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hashStr(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** 日本時間の日付 "2026-12-09" */
export function jstDate(now = Date.now()) {
  return new Date(now + 9 * 3600_000).toISOString().slice(0, 10);
}
/** デイリー問題の難易度とシード（日付だけで決まる） */
export function dailyOf(date: string): { level: Level; seed: number } {
  const seed = hashStr(`daily:${date}`);
  const level = LEVEL_IDS[Math.floor(rngFrom(seed ^ 0x9e3779b9)() * 4)];
  return { level, seed };
}

export interface GameState {
  mode: Mode;
  level: Level;
  seed: number;
  idx: number; // いま出している問題の番号
  correct: number;
  wrong: number;
  streak: number;
  lives: number;
  meter: number;
  meterAt: number;
  startedAt: number;
  qStartedAt: number;
  finished: boolean;
  finishedAt: number;
  answers: (number | null)[];
  results: boolean[];
}

export function newState(mode: Mode, level: Level, seed: number, now: number): GameState {
  return {
    mode, level, seed, idx: 0, correct: 0, wrong: 0, streak: 0, lives: 3, meter: 0, meterAt: now,
    startedAt: now, qStartedAt: now, finished: false, finishedAt: 0, answers: [], results: [],
  };
}

export function problemAt(s: Pick<GameState, 'level' | 'seed'>, idx: number): Problem {
  return generateProblem(s.level, rngFrom(s.seed ^ Math.imul(idx + 1, 0x85ebca6b)));
}

export interface AnswerOutcome {
  correct: boolean;
  timedOut: boolean;
  correctTotal: number;
  lifeUp: boolean;
  meterMax: boolean;
  yakuman: { limitName: string; yaku: string[] } | null;
}

/** 回答を反映する。state を書き換えて結果を返す */
export function applyAnswer(s: GameState, value: number | null, now: number): AnswerOutcome {
  const p = problemAt(s, s.idx);
  const r = p.result;
  const limit = limitMsOf(s.level);
  const elapsed = now - s.qStartedAt;
  const timedOut = value == null || elapsed > limit + GRACE_MS;
  const ok = !timedOut && value === r.total;
  s.answers.push(timedOut ? null : value);
  s.results.push(ok);
  let lifeUp = false;
  let meterMax = false;
  // メーターは時間で減る
  s.meter = Math.max(0, s.meter - (METER_DECAY * (now - s.meterAt)) / 1000);
  s.meterAt = now;
  if (ok) {
    s.correct++;
    s.streak++;
    if (s.mode === 'endless') {
      const speed = Math.max(0, 1 - elapsed / limit);
      s.meter += 22 + 20 * speed;
      if (s.meter >= 100) {
        s.meter = 0;
        if (s.lives < 3) { s.lives++; lifeUp = true; } else meterMax = true;
      }
    }
  } else {
    s.wrong++;
    s.streak = 0;
    if (s.mode === 'endless') s.lives--;
  }
  s.idx++;
  s.qStartedAt = now;
  const over = s.mode === 'endless' ? s.lives <= 0 : s.idx >= totalOf(s.mode);
  if (over) {
    s.finished = true;
    s.finishedAt = now;
  }
  const isYm = r.yakumanCount > 0 || r.limitName === '数え役満';
  return {
    correct: ok, timedOut, correctTotal: r.total, lifeUp, meterMax,
    yakuman: isYm ? { limitName: r.limitName, yaku: r.yaku.map((y) => y.name) } : null,
  };
}

/** ランキングに使う値。タイムアタックとデイリーはミリ秒（小さいほど上）、エンドレスは正解数（大きいほど上） */
export function scoreOf(s: GameState): number | null {
  if (!s.finished) return null;
  if (s.mode === 'endless') return s.correct > 0 ? s.correct : null;
  if (s.mode === 'daily') return s.correct === 1 ? s.finishedAt - s.startedAt : null;
  if (s.correct === 0) return null;
  return s.finishedAt - s.startedAt + s.wrong * PENALTY_MS;
}

export const higherIsBetter = (m: Mode) => m === 'endless';
export const boardOf = (m: Mode, l: Level, date?: string) => (m === 'daily' ? `daily:${date}` : `${m}:${l}`);

// ---- 通信でやりとりする形 ----
export interface StartResponse {
  sessionId: string;
  mode: Mode;
  level: Level;
  hand: Hand;
  idx: number;
  lives: number;
  ranked: boolean;
}
export interface AnswerResponse extends AnswerOutcome {
  lives: number;
  meter: number;
  streak: number;
  wrong: number;
  correctCount: number;
  finished: boolean;
  next?: Hand;
  summary?: FinishSummary;
}
export interface FinishSummary {
  problems: Problem[];
  answers: (number | null)[];
  results: boolean[];
  timeMs: number; // タイムアタック：ペナルティ込み / デイリー：回答までの時間
  correct: number;
  value: number | null;
  rank: number | null; // 今回の記録の世界順位
  players: number; // そのランキングの参加人数
  best: number | null; // 自分のベスト
  bestRank: number | null;
  isBest: boolean;
}

export function timeOf(s: GameState) {
  return s.finishedAt - s.startedAt + (s.mode === 'daily' ? 0 : s.wrong * PENALTY_MS);
}

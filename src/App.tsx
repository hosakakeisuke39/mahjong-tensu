import { useCallback, useEffect, useRef, useState } from 'react';
import { HandView, Keypad, TableInfo, TileView } from './components';
import { LEVELS, Level, Problem, generateProblem } from './engine/generate';
import { ScoreResult } from './engine/score';
import { parseTiles } from './engine/tiles';
import { isMuted, setMuted, sfx } from './sound';

type Mode = 'ta10' | 'ta30' | 'endless';
type Screen = 'title' | 'howto' | 'select' | 'countdown' | 'play' | 'result' | 'review';

const MODES: { id: Mode; name: string; desc: string }[] = [
  { id: 'ta10', name: 'タイムアタック 10問', desc: '10問を解く速さを競う。間違えると+10秒' },
  { id: 'ta30', name: 'タイムアタック 30問', desc: '30問の長距離戦。間違えると+10秒' },
  { id: 'endless', name: 'エンドレス', desc: 'ライフ3つ。連続正解でメーターを満タンにするとライフ回復' },
];

const PENALTY_MS = 10_000;
const METER_DECAY = 7; // 1秒あたり
const levelInfo = (l: Level) => LEVELS.find((x) => x.id === l)!;

interface Answer {
  problem: Problem;
  answer: number | null; // null = 時間切れ
  correct: boolean;
  ms: number;
}

interface Summary {
  mode: Mode;
  level: Level;
  answers: Answer[];
  timeMs: number; // タイムアタック：ペナルティ込み
  correct: number;
  isRecord: boolean;
  prevBest: number | null;
}

const recordKey = (m: Mode, l: Level) => `tensu-best-${m}-${l}`;
function loadBest(m: Mode, l: Level): number | null {
  try {
    const v = localStorage.getItem(recordKey(m, l));
    return v == null ? null : Number(v);
  } catch {
    return null;
  }
}
function saveBest(m: Mode, l: Level, v: number) {
  try { localStorage.setItem(recordKey(m, l), String(v)); } catch { /* 保存できない環境は無視 */ }
}

const fmtTime = (ms: number) => {
  const s = ms / 1000;
  const m = Math.floor(s / 60);
  return m > 0 ? `${m}分${(s % 60).toFixed(1).padStart(4, '0')}秒` : `${s.toFixed(1)}秒`;
};
const fmtPts = (n: number) => n.toLocaleString('ja-JP');

// ---------------------------------------------------------------

export default function App() {
  const [screen, setScreen] = useState<Screen>('title');
  const [mode, setMode] = useState<Mode>('ta10');
  const [level, setLevel] = useState<Level>('easy');
  const [summary, setSummary] = useState<Summary | null>(null);
  const [muted, setM] = useState(isMuted());

  const toggleMute = () => {
    setMuted(!muted);
    setM(!muted);
  };

  return (
    <div className="app">
      <button className="mute" onClick={toggleMute} aria-label={muted ? '音を出す' : '音を消す'}>
        {muted ? '🔇' : '🔊'}
      </button>
      {screen === 'title' && <Title onStart={() => setScreen('select')} onHowto={() => setScreen('howto')} />}
      {screen === 'howto' && <Howto onBack={() => setScreen('title')} />}
      {screen === 'select' && (
        <Select
          mode={mode}
          level={level}
          setMode={setMode}
          setLevel={setLevel}
          onBack={() => setScreen('title')}
          onGo={() => setScreen('countdown')}
        />
      )}
      {screen === 'countdown' && <Countdown onDone={() => setScreen('play')} />}
      {screen === 'play' && (
        <Play
          mode={mode}
          level={level}
          onQuit={() => setScreen('title')}
          onFinish={(s) => {
            setSummary(s);
            setScreen('result');
          }}
        />
      )}
      {screen === 'result' && summary && (
        <Result
          s={summary}
          onReview={() => setScreen('review')}
          onRetry={() => setScreen('countdown')}
          onTitle={() => setScreen('title')}
        />
      )}
      {screen === 'review' && summary && <Review s={summary} onBack={() => setScreen('result')} />}
    </div>
  );
}

// ---------------------------------------------------------------

function Title({ onStart, onHowto }: { onStart: () => void; onHowto: () => void }) {
  return (
    <main className="screen title-screen">
      <div className="title-tiles" aria-hidden>
        {parseTiles('76z0p1z').map((t, i) => (
          <TileView key={i} tile={t} />
        ))}
      </div>
      <h1 className="logo">
        <span className="logo-1">点数</span>
        <span className="logo-2">アタック</span>
      </h1>
      <p className="tagline">手牌を見て、点数を叩き込め。</p>
      <div className="title-buttons">
        <button className="btn primary big" onClick={onStart}>スタート</button>
        <button className="btn" onClick={onHowto}>遊び方</button>
      </div>
      <p className="credit">ルールは雀魂（四人打ち段位戦）準拠／牌画像：FluffyStuff（CC0）</p>
    </main>
  );
}

function Howto({ onBack }: { onBack: () => void }) {
  return (
    <main className="screen howto">
      <h2>遊び方</h2>
      <section>
        <h3>答えるもの</h3>
        <p>あがった手と状況を見て、<b>あなたが受け取る合計点</b>を電卓キーで入力し「決定」を押します。</p>
        <ul>
          <li>ロン：放銃者が払う点数（例 7700）</li>
          <li>子のツモ：子2人と親の支払いの合計（例 1000・2000 → <b>4000</b>）</li>
          <li>親のツモ：オールの3人分（例 2000オール → <b>6000</b>）</li>
          <li>本場は1本につき300点を足す。リーチ棒（供託）は含めない</li>
        </ul>
      </section>
      <section>
        <h3>画面の見かた</h3>
        <ul>
          <li>ドラは<b>表示牌だけ</b>が出ます。実際のドラは表示牌の次の牌です（9→1、北→東、中→白）</li>
          <li>リーチしていれば裏ドラ表示牌も出ます</li>
          <li>右端の光っている牌があがり牌です。横向きの牌は鳴いた面子、裏向きの牌で挟まれたものは暗槓です</li>
          <li>パソコンでは数字キー・Backspace・Enterでも入力できます</li>
        </ul>
      </section>
      <section>
        <h3>モード</h3>
        <ul>
          <li><b>タイムアタック</b>：10問か30問を解くタイムを競います。間違いと時間切れは+10秒</li>
          <li><b>エンドレス</b>：ライフ3つ。間違いと時間切れでライフが減ります。正解でメーターがたまり、満タンでライフが1つ回復します。メーターは時間とともに減るので、速く連続で正解しましょう</li>
        </ul>
      </section>
      <section>
        <h3>ルール（雀魂準拠）</h3>
        <ul>
          <li>喰いタン・後付けあり／赤ドラ各色1枚／一発・裏ドラ・槓ドラあり</li>
          <li>切り上げ満貫なし（30符4翻・60符3翻は7700／11600）</li>
          <li>13翻以上は数え役満</li>
          <li>四暗刻単騎・国士無双十三面・純正九蓮宝燈・大四喜はダブル役満。役満の複合あり</li>
          <li>連風牌（ダブ東・ダブ南）の雀頭は4符</li>
        </ul>
      </section>
      <button className="btn primary" onClick={onBack}>タイトルへ戻る</button>
    </main>
  );
}

function Select(p: {
  mode: Mode; level: Level; setMode: (m: Mode) => void; setLevel: (l: Level) => void; onBack: () => void; onGo: () => void;
}) {
  const best = loadBest(p.mode, p.level);
  return (
    <main className="screen select">
      <h2>モード</h2>
      <div className="choices">
        {MODES.map((m) => (
          <button key={m.id} className={`choice ${p.mode === m.id ? 'on' : ''}`} onClick={() => p.setMode(m.id)} aria-pressed={p.mode === m.id}>
            <b>{m.name}</b>
            <span>{m.desc}</span>
          </button>
        ))}
      </div>
      <h2>難易度</h2>
      <div className="choices levels">
        {LEVELS.map((l) => (
          <button key={l.id} className={`choice lv-${l.id} ${p.level === l.id ? 'on' : ''}`} onClick={() => p.setLevel(l.id)} aria-pressed={p.level === l.id}>
            <b>{l.name}</b>
            <span>{l.desc}（1問{l.timeLimit}秒）</span>
          </button>
        ))}
      </div>
      <p className="best">
        自己ベスト：{best == null ? 'まだ記録がありません' : p.mode === 'endless' ? `${best}問` : fmtTime(best)}
      </p>
      <div className="row">
        <button className="btn" onClick={p.onBack}>戻る</button>
        <button className="btn primary big" onClick={p.onGo}>この設定で始める</button>
      </div>
    </main>
  );
}

function Countdown({ onDone }: { onDone: () => void }) {
  const [n, setN] = useState(3);
  useEffect(() => {
    sfx.count(n);
    if (n === 0) {
      const t = setTimeout(onDone, 500);
      return () => clearTimeout(t);
    }
    const t = setTimeout(() => setN(n - 1), 650);
    return () => clearTimeout(t);
  }, [n, onDone]);
  return (
    <main className="screen countdown">
      <div key={n} className="count-num">{n === 0 ? 'スタート!' : n}</div>
    </main>
  );
}

// ---------------------------------------------------------------
// プレイ画面

interface Fx {
  id: number;
  kind: 'ok' | 'tier' | 'ng' | 'yakuman' | 'life';
  text: string;
  sub?: string;
  tier?: number;
}

function streakTier(streak: number): number {
  if (streak >= 20 && streak % 10 === 0) return 4;
  if (streak === 10) return 3;
  if (streak === 5) return 2;
  if (streak === 3) return 1;
  return 0;
}
const TIER_TEXT = ['', '3連!', '5連続!!', '10連 激アツ!!!', '連 確定!!!!'];

function Play({ mode, level, onQuit, onFinish }: { mode: Mode; level: Level; onQuit: () => void; onFinish: (s: Summary) => void }) {
  const total = mode === 'ta10' ? 10 : mode === 'ta30' ? 30 : Infinity;
  const limitMs = levelInfo(level).timeLimit * 1000;

  const [problem, setProblem] = useState<Problem>(() => generateProblem(level));
  const nextRef = useRef<Problem>(generateProblem(level));
  const [input, setInput] = useState('');
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [streak, setStreak] = useState(0);
  const [lives, setLives] = useState(3);
  const [meter, setMeter] = useState(0);
  const [penalty, setPenalty] = useState(0);
  const [fxs, setFxs] = useState<Fx[]>([]);
  const [locked, setLocked] = useState(false);
  const [shake, setShake] = useState(0);
  const [now, setNow] = useState(() => performance.now());
  const startRef = useRef(performance.now());
  const qStartRef = useRef(performance.now());
  const fxId = useRef(0);
  const doneRef = useRef(false);
  const meterRef = useRef(0);

  const pushFx = useCallback((f: Omit<Fx, 'id'>, ms: number) => {
    const id = ++fxId.current;
    setFxs((a) => [...a, { ...f, id }]);
    setTimeout(() => setFxs((a) => a.filter((x) => x.id !== id)), ms);
  }, []);

  // タイマー
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const loop = (t: number) => {
      const dt = (t - last) / 1000;
      last = t;
      setNow(t);
      if (mode === 'endless' && meterRef.current > 0) {
        meterRef.current = Math.max(0, meterRef.current - METER_DECAY * dt);
        setMeter(meterRef.current);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [mode]);

  const finish = useCallback(
    (all: Answer[], pen: number) => {
      if (doneRef.current) return;
      doneRef.current = true;
      const correct = all.filter((a) => a.correct).length;
      const timeMs = performance.now() - startRef.current + pen * PENALTY_MS;
      const prev = loadBest(mode, level);
      let isRecord = false;
      if (mode === 'endless') {
        if (prev == null || correct > prev) { isRecord = correct > 0; if (isRecord) saveBest(mode, level, correct); }
      } else if (correct > 0 && (prev == null || timeMs < prev)) {
        isRecord = true;
        saveBest(mode, level, Math.round(timeMs));
      }
      setTimeout(() => onFinish({ mode, level, answers: all, timeMs, correct, isRecord, prevBest: prev }), 700);
    },
    [mode, level, onFinish],
  );

  const submit = useCallback(
    (value: number | null) => {
      if (locked || doneRef.current) return;
      const r = problem.result;
      const ok = value === r.total;
      const ms = performance.now() - qStartRef.current;
      const rec: Answer = { problem, answer: value, correct: ok, ms };
      const all = [...answers, rec];
      setAnswers(all);
      setInput('');

      let newLives = lives;
      let newPen = penalty;
      let delay = 0;
      if (ok) {
        const s = streak + 1;
        setStreak(s);
        const tier = streakTier(s);
        sfx.correct(s);
        if (tier) {
          sfx.tier(tier);
          pushFx({ kind: 'tier', tier, text: tier === 4 ? `${s}${TIER_TEXT[4]}` : TIER_TEXT[tier] }, 1400);
          if (tier >= 2) setShake((x) => x + 1);
        } else {
          pushFx({ kind: 'ok', text: '正解!', sub: s >= 2 ? `${s} COMBO` : undefined, tier: s >= 20 ? 4 : s >= 10 ? 3 : s >= 5 ? 2 : 0 }, 650);
        }
        if (mode === 'endless') {
          const speed = Math.max(0, 1 - ms / limitMs);
          let m = meterRef.current + 22 + 20 * speed;
          if (m >= 100) {
            m = 0;
            if (lives < 3) {
              newLives = lives + 1;
              setLives(newLives);
              sfx.lifeUp();
              pushFx({ kind: 'life', text: 'ライフ回復!' }, 1100);
            } else pushFx({ kind: 'life', text: 'メーター MAX!' }, 900);
          }
          meterRef.current = m;
          setMeter(m);
        }
      } else {
        setStreak(0);
        sfx.wrong();
        setShake((x) => x + 1);
        pushFx({ kind: 'ng', text: value == null ? '時間切れ' : '不正解', sub: `正解は ${fmtPts(r.total)}点` }, 1150);
        delay = 1150;
        if (mode === 'endless') {
          newLives = lives - 1;
          setLives(newLives);
        } else {
          newPen = penalty + 1;
          setPenalty(newPen);
        }
      }
      if (r.yakumanCount > 0 || r.limitName === '数え役満') {
        sfx.yakuman();
        pushFx({ kind: 'yakuman', text: r.limitName, sub: r.yaku.map((y) => y.name).join('・') }, 1900);
        delay = Math.max(delay, 1900);
      }

      const over = mode === 'endless' ? newLives <= 0 : all.length >= total;
      if (over) {
        setLocked(true);
        setTimeout(() => finish(all, newPen), delay);
        return;
      }
      const advance = () => {
        setProblem(nextRef.current);
        nextRef.current = generateProblem(level);
        qStartRef.current = performance.now();
        setLocked(false);
      };
      if (delay) {
        setLocked(true);
        setTimeout(advance, delay);
      } else advance();
    },
    [locked, problem, answers, lives, penalty, streak, mode, limitMs, total, level, pushFx, finish],
  );

  // 時間切れ
  const remain = Math.max(0, limitMs - (now - qStartRef.current));
  useEffect(() => {
    if (!locked && remain <= 0) submit(null);
  }, [remain, locked, submit]);

  const onKey = useCallback(
    (k: string) => {
      if (locked) return;
      sfx.key();
      if (k === 'back') setInput((s) => s.slice(0, -1));
      else if (k === 'enter') {
        if (input) submit(Number(input));
      } else setInput((s) => (s + k).replace(/^0+/, '').slice(0, 6));
    },
    [locked, input, submit],
  );

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (/^[0-9]$/.test(e.key)) onKey(e.key);
      else if (e.key === 'Backspace') onKey('back');
      else if (e.key === 'Enter') { e.preventDefault(); onKey('enter'); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onKey]);

  // 開発時のテスト用（本番ビルドには含まれない）
  if (import.meta.env.DEV) (window as unknown as { __ans: number }).__ans = problem.result.total;

  const elapsed = now - startRef.current + penalty * PENALTY_MS;
  const qNo = answers.length + 1;
  const glow = streak >= 20 ? 'g4' : streak >= 10 ? 'g3' : streak >= 5 ? 'g2' : streak >= 3 ? 'g1' : '';

  return (
    <main className={`screen play ${glow}`}>
      <div className={`shaker ${shake ? 'shake' : ''}`} key={shake}>
        <header className="hud">
          <button className="quit" onClick={onQuit} aria-label="やめてタイトルへ">✕</button>
          {mode === 'endless' ? (
            <>
              <span className="lives" aria-label={`ライフ ${lives}`}>
                {[0, 1, 2].map((i) => (
                  <span key={i} className={i < lives ? 'heart on' : 'heart'}>♥</span>
                ))}
              </span>
              <span className="meter" aria-label="連続正解メーター">
                <span style={{ width: `${meter}%` }} />
              </span>
              <span className="qcount">{answers.filter((a) => a.correct).length}<small>問正解</small></span>
            </>
          ) : (
            <>
              <span className="qcount">{Math.min(qNo, total)}<small>/{total}問</small></span>
              <span className="clock">{fmtTime(elapsed)}{penalty > 0 && <small> (+{penalty * 10}秒)</small>}</span>
            </>
          )}
          {streak >= 2 && <span className={`combo ${glow}`}>{streak}<small>連</small></span>}
        </header>
        <div className="timebar" aria-hidden>
          <span style={{ width: `${(remain / limitMs) * 100}%` }} className={remain < 5000 ? 'hurry' : ''} />
        </div>

        <TableInfo hand={problem.hand} />
        <HandView hand={problem.hand} />

        <div className={`answer ${input ? '' : 'empty'}`} aria-live="polite">
          <span className="digits">{input || '0'}</span>
          <span className="unit">点</span>
        </div>
        <Keypad onKey={onKey} disabled={locked} />
      </div>

      <div className="fx-layer" aria-live="assertive">
        {fxs.map((f) => (
          <FxView key={f.id} f={f} />
        ))}
      </div>
    </main>
  );
}

function FxView({ f }: { f: Fx }) {
  const sparks = f.kind === 'tier' ? 8 + (f.tier ?? 1) * 8 : f.kind === 'yakuman' ? 48 : f.kind === 'ok' && (f.tier ?? 0) >= 2 ? 8 : 0;
  return (
    <div className={`fx fx-${f.kind} t${f.tier ?? 0}`}>
      {(f.kind === 'tier' && (f.tier ?? 0) >= 2) || f.kind === 'yakuman' ? <div className="flash" /> : null}
      {f.kind === 'yakuman' && <div className="rays" />}
      <div className="fx-text">{f.text}</div>
      {f.sub && <div className="fx-sub">{f.sub}</div>}
      {Array.from({ length: sparks }, (_, i) => (
        <span
          key={i}
          className="spark"
          style={{ '--a': `${(360 / sparks) * i}deg`, '--d': `${90 + ((i * 37) % 80)}px` } as React.CSSProperties}
        />
      ))}
    </div>
  );
}

// ---------------------------------------------------------------

function Result({ s, onReview, onRetry, onTitle }: { s: Summary; onReview: () => void; onRetry: () => void; onTitle: () => void }) {
  const [step, setStep] = useState(0);
  const isTA = s.mode !== 'endless';
  useEffect(() => {
    if (step >= 4) return;
    const t = setTimeout(() => {
      if (step < 3) sfx.drum();
      if (step === 3 && s.isRecord) sfx.record();
      setStep(step + 1);
    }, step === 0 ? 300 : 550);
    return () => clearTimeout(t);
  }, [step, s.isRecord]);
  const n = s.answers.length;
  const wrong = n - s.correct;
  const modeName = MODES.find((m) => m.id === s.mode)!.name;
  return (
    <main className="screen result">
      <p className="result-mode">{modeName}・{levelInfo(s.level).name}</p>
      <div className={`result-line ${step >= 1 ? 'in' : ''}`}>
        <span>正解</span>
        <b>{s.correct}<small> / {n}問</small></b>
      </div>
      {isTA && (
        <div className={`result-line ${step >= 2 ? 'in' : ''}`}>
          <span>ミス・時間切れ</span>
          <b>{wrong}<small>回（+{wrong * 10}秒）</small></b>
        </div>
      )}
      <div className={`result-main ${step >= 3 ? 'in' : ''}`}>
        {isTA ? fmtTime(s.timeMs) : `${s.correct}問`}
      </div>
      {step >= 4 &&
        (s.isRecord ? (
          <div className="record">自己ベスト更新!!</div>
        ) : (
          <p className="prev">自己ベスト {s.prevBest == null ? '—' : isTA ? fmtTime(s.prevBest) : `${s.prevBest}問`}</p>
        ))}
      <div className="result-buttons">
        <button className="btn primary big" onClick={onReview}>解説を見る</button>
        <div className="row">
          <button className="btn" onClick={onRetry}>もう一度</button>
          <button className="btn" onClick={onTitle}>タイトルへ</button>
        </div>
      </div>
    </main>
  );
}

// ---------------------------------------------------------------

function calcText(r: ScoreResult, honba: number): string[] {
  const lines: string[] = [];
  const who = r.isDealer ? '親' : '子';
  const head = r.yakumanCount > 0 ? r.limitName : r.limitName ? `${r.han}翻 ${r.limitName}` : `${r.fu}符${r.han}翻`;
  if (!r.isTsumo) {
    lines.push(`${head}・${who}のロン → ${fmtPts(r.basePoints)}点`);
  } else if (r.isDealer) {
    lines.push(`${head}・親のツモ → ${fmtPts(r.basePoints / 3)}点オール（${fmtPts(r.basePoints)}点）`);
  } else {
    const ko = (r.payKo ?? 0) - honba * 100;
    const oya = (r.payOya ?? 0) - honba * 100;
    lines.push(`${head}・子のツモ → ${fmtPts(ko)}・${fmtPts(oya)}（${fmtPts(r.basePoints)}点）`);
  }
  if (honba) lines.push(`${honba}本場 → +${fmtPts(honba * 300)}点`);
  lines.push(`合計 ${fmtPts(r.total)}点`);
  return lines;
}

function Review({ s, onBack }: { s: Summary; onBack: () => void }) {
  return (
    <main className="screen review">
      <h2>解説</h2>
      <ol className="review-list">
        {s.answers.map((a, i) => {
          const r = a.problem.result;
          const rawFu = r.fuItems.reduce((x, f) => x + f.fu, 0);
          return (
            <li key={i} className={`review-item ${a.correct ? 'ok' : 'ng'}`}>
              <div className="review-head">
                <span className="qno">第{i + 1}問</span>
                <span className={`mark ${a.correct ? 'ok' : 'ng'}`}>{a.correct ? '正解' : '不正解'}</span>
                <span className="yours">あなた：{a.answer == null ? '時間切れ' : `${fmtPts(a.answer)}点`}</span>
              </div>
              <TableInfo hand={a.problem.hand} />
              <HandView hand={a.problem.hand} compact />
              <div className="explain">
                <div>
                  <h4>役</h4>
                  <ul className="yaku-list">
                    {r.yaku.map((y, j) => (
                      <li key={j}>
                        <span>{y.name}</span>
                        <b>{y.yakuman ? (y.yakuman > 1 ? 'ダブル役満' : '役満') : `${y.han}翻`}</b>
                      </li>
                    ))}
                    {r.yakumanCount === 0 && (
                      <li className="sum"><span>合計</span><b>{r.han}翻</b></li>
                    )}
                  </ul>
                </div>
                {r.yakumanCount === 0 && (
                  <div>
                    <h4>符（{r.waitName}）</h4>
                    <ul className="yaku-list">
                      {r.fuItems.map((f, j) => (
                        <li key={j}><span>{f.label}</span><b>{f.fu}符</b></li>
                      ))}
                      <li className="sum">
                        <span>{rawFu !== r.fu && r.fu !== 25 && !r.fuItems.some((f) => f.label.includes('30符扱い')) ? `${rawFu}符 → 切り上げ` : '合計'}</span>
                        <b>{r.fu}符</b>
                      </li>
                    </ul>
                    {r.han >= 5 && <p className="note">5翻以上は符に関係なく{r.limitName}です。</p>}
                    {r.han < 5 && r.limitName === '満貫' && <p className="note">{r.fu}符{r.han}翻は基本点が2000点を超えるので満貫です。</p>}
                  </div>
                )}
              </div>
              <div className="calc">
                {calcText(r, a.problem.hand.situation.honba).map((l, j) => (
                  <p key={j}>{l}</p>
                ))}
              </div>
            </li>
          );
        })}
      </ol>
      <button className="btn primary" onClick={onBack}>結果に戻る</button>
    </main>
  );
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { HandView, Keypad, TableInfo, TileView } from './components';
import { LEVELS, Level } from './engine/generate';
import { Hand, ScoreResult, basicPoints, payments } from './engine/score';
import { parseTiles } from './engine/tiles';
import { FinishSummary, METER_DECAY, Mode, limitMsOf } from './game/rules';
import {
  ApiError, LocalSession, RankingResponse, RemoteSession, Session,
  fetchDaily, fetchRanking, playerName, setPlayerName,
} from './session';
import { isMuted, setMuted, sfx } from './sound';

type Screen = 'title' | 'howto' | 'table' | 'select' | 'daily' | 'name' | 'countdown' | 'play' | 'result' | 'review' | 'ranking';

const MODES: { id: Exclude<Mode, 'daily'>; name: string; desc: string }[] = [
  { id: 'ta10', name: 'タイムアタック 10問', desc: '10問を解く速さを競う。間違えると+10秒' },
  { id: 'ta30', name: 'タイムアタック 30問', desc: '30問の長距離戦。間違えると+10秒' },
  { id: 'endless', name: 'エンドレス', desc: 'ライフ3つ。連続正解でメーターを満タンにするとライフ回復' },
];
const MODE_NAME: Record<Mode, string> = { ta10: 'タイムアタック 10問', ta30: 'タイムアタック 30問', endless: 'エンドレス', daily: 'デイリー問題' };
const levelInfo = (l: Level) => LEVELS.find((x) => x.id === l)!;

interface Played {
  mode: Mode;
  level: Level;
  ranked: boolean;
  s: FinishSummary;
}

const fmtTime = (ms: number) => {
  const s = ms / 1000;
  const m = Math.floor(s / 60);
  return m > 0 ? `${m}分${(s % 60).toFixed(1).padStart(4, '0')}秒` : `${s.toFixed(m > 0 ? 1 : 2)}秒`;
};
const fmtPts = (n: number) => n.toLocaleString('ja-JP');
const fmtValue = (mode: Mode, v: number) => (mode === 'endless' ? `${v}問` : fmtTime(v));

// ---------------------------------------------------------------

export default function App() {
  const [screen, setScreen] = useState<Screen>('title');
  const [mode, setMode] = useState<Mode>('ta10');
  const [level, setLevel] = useState<Level>('easy');
  const [played, setPlayed] = useState<Played | null>(null);
  const [muted, setM] = useState(isMuted());
  const [notice, setNotice] = useState<string | null>(null);
  const [rankTab, setRankTab] = useState<{ mode: Mode; level: Level }>({ mode: 'daily', level: 'easy' });

  const toggleMute = () => {
    setMuted(!muted);
    setM(!muted);
  };
  /** 名前が未登録なら名前入力をはさんでから始める */
  const begin = (m: Mode, l: Level) => {
    setMode(m);
    setLevel(l);
    setScreen(playerName() ? 'countdown' : 'name');
  };

  return (
    <div className="app">
      <button className="mute" onClick={toggleMute} aria-label={muted ? '音を出す' : '音を消す'}>
        {muted ? '🔇' : '🔊'}
      </button>
      {notice && (
        <div className="notice" role="alert" onClick={() => setNotice(null)}>
          {notice}
        </div>
      )}
      {screen === 'title' && <Title go={setScreen} />}
      {screen === 'howto' && <Howto onBack={() => setScreen('title')} />}
      {screen === 'table' && <ScoreTable onBack={() => setScreen('title')} />}
      {screen === 'select' && (
        <Select mode={mode === 'daily' ? 'ta10' : mode} level={level} onBack={() => setScreen('title')} onGo={begin} />
      )}
      {screen === 'daily' && (
        <Daily
          onBack={() => setScreen('title')}
          onGo={(l) => begin('daily', l)}
          onRanking={() => {
            setRankTab({ mode: 'daily', level: 'easy' });
            setScreen('ranking');
          }}
        />
      )}
      {screen === 'name' && <NameEntry onDone={() => setScreen('countdown')} onBack={() => setScreen('title')} />}
      {screen === 'countdown' && <Countdown onDone={() => setScreen('play')} />}
      {screen === 'play' && (
        <Play
          mode={mode}
          level={level}
          onQuit={() => setScreen('title')}
          onError={(msg) => {
            setNotice(msg);
            setScreen(mode === 'daily' ? 'daily' : 'title');
          }}
          onFinish={(p) => {
            setPlayed(p);
            setScreen('result');
          }}
        />
      )}
      {screen === 'result' && played && (
        <Result
          p={played}
          onReview={() => setScreen('review')}
          onRetry={() => setScreen('countdown')}
          onRanking={() => {
            setRankTab({ mode: played.mode, level: played.level });
            setScreen('ranking');
          }}
          onTitle={() => setScreen('title')}
        />
      )}
      {screen === 'review' && played && <Review p={played} onBack={() => setScreen('result')} />}
      {screen === 'ranking' && <Ranking initial={rankTab} onBack={() => setScreen('title')} />}
    </div>
  );
}

// ---------------------------------------------------------------

function Title({ go }: { go: (s: Screen) => void }) {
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
        <button className="btn primary big" onClick={() => go('select')}>スタート</button>
        <button className="btn daily-btn" onClick={() => go('daily')}>デイリー問題</button>
        <div className="row">
          <button className="btn" onClick={() => go('ranking')}>ランキング</button>
          <button className="btn" onClick={() => go('table')}>点数早見表</button>
        </div>
        <button className="btn ghost" onClick={() => go('howto')}>遊び方</button>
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
          <li>光っている牌があがり牌です。横向きの牌は鳴いた面子、裏向きの牌で挟まれたものは暗槓です</li>
          <li>パソコンでは数字キー・Backspace・Enterでも入力できます</li>
        </ul>
      </section>
      <section>
        <h3>モード</h3>
        <ul>
          <li><b>タイムアタック</b>：10問か30問を解くタイムを競います。間違いと時間切れは+10秒</li>
          <li><b>エンドレス</b>：ライフ3つ。間違いと時間切れでライフが減ります。正解でメーターがたまり、満タンでライフが1つ回復します。メーターは時間とともに減るので、速く連続で正解しましょう</li>
          <li><b>デイリー問題</b>：世界中で同じ1問。1日1回の一発勝負で、正解までの速さを競います。難易度は日によって変わります</li>
          <li>記録は世界ランキングに載ります（通信できないときは練習扱い）</li>
        </ul>
      </section>
      <section>
        <h3>ルール（雀魂準拠）</h3>
        <ul>
          <li>喰いタン・後付けあり／赤ドラ各色1枚／一発・裏ドラ・槓ドラあり</li>
          <li>切り上げ満貫なし（子の30符4翻・60符3翻は7700）</li>
          <li>13翻以上は数え役満</li>
          <li>四暗刻単騎・国士無双十三面・純正九蓮宝燈・大四喜はダブル役満。役満の複合あり</li>
          <li>連風牌（ダブ東・ダブ南）の雀頭は4符</li>
        </ul>
      </section>
      <button className="btn primary" onClick={onBack}>タイトルへ戻る</button>
    </main>
  );
}

// ---------------------------------------------------------------
// 点数早見表

const FUS = [20, 25, 30, 40, 50, 60, 70, 80, 90, 100, 110];

function cellText(fu: number, han: number, dealer: boolean, tsumo: boolean): string | null {
  // ありえない組み合わせ：20符のロン、20符1翻ツモ、25符1翻、25符2翻ツモ（七対子のツモは3翻以上）
  if (fu === 20 && (!tsumo || han === 1)) return null;
  if (fu === 25 && (han === 1 || (tsumo && han === 2))) return null;
  const { base } = basicPoints(han, fu, 0);
  const p = payments(base, dealer, tsumo, 0);
  if (!tsumo) return fmtPts(p.total);
  if (dealer) return `${fmtPts(p.payKo!)}∀`;
  return `${fmtPts(p.payKo!)}/${fmtPts(p.payOya!)}`;
}

function ScoreTable({ onBack }: { onBack: () => void }) {
  const [dealer, setDealer] = useState(false);
  const limits = [
    { name: '満貫', han: '5翻', h: 5 },
    { name: '跳満', han: '6・7翻', h: 6 },
    { name: '倍満', han: '8〜10翻', h: 8 },
    { name: '三倍満', han: '11・12翻', h: 11 },
    { name: '役満・数え役満', han: '13翻〜', h: 13 },
  ];
  return (
    <main className="screen table-screen">
      <h2>点数早見表</h2>
      <div className="seg" role="tablist">
        <button role="tab" aria-selected={!dealer} className={!dealer ? 'on' : ''} onClick={() => setDealer(false)}>子</button>
        <button role="tab" aria-selected={dealer} className={dealer ? 'on' : ''} onClick={() => setDealer(true)}>親</button>
      </div>
      <p className="table-note">
        上段がロン、下段がツモ（{dealer ? '∀＝オール。3人がその点数ずつ払う' : '子の払い/親の払い'}）。切り上げ満貫なし。
      </p>
      <div className="score-table-wrap">
        <table className="score-table">
          <thead>
            <tr>
              <th>符＼翻</th>
              {[1, 2, 3, 4].map((h) => <th key={h}>{h}翻</th>)}
            </tr>
          </thead>
          <tbody>
            {FUS.map((fu) => (
              <tr key={fu}>
                <th>{fu}符</th>
                {[1, 2, 3, 4].map((h) => {
                  const ron = cellText(fu, h, dealer, false);
                  const tsumo = cellText(fu, h, dealer, true);
                  const mangan = basicPoints(h, fu, 0).limit === '満貫';
                  return (
                    <td key={h} className={mangan ? 'mangan' : ''}>
                      <span className="ron">{ron ?? '—'}</span>
                      <span className="tsumo">{tsumo ?? '—'}</span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <table className="limit-table">
        <tbody>
          {limits.map((l) => {
            const b = basicPoints(l.h, 30, 0).base;
            const ron = payments(b, dealer, false, 0).total;
            const ts = payments(b, dealer, true, 0);
            return (
              <tr key={l.name}>
                <th>{l.name}<small>{l.han}</small></th>
                <td className="ron">{fmtPts(ron)}</td>
                <td className="tsumo">{dealer ? `${fmtPts(ts.payKo!)}∀` : `${fmtPts(ts.payKo!)}/${fmtPts(ts.payOya!)}`}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <ul className="table-tips">
        <li>本場は1本につき300点（ツモは1人100点ずつ）を足す</li>
        <li>ダブル役満はさらに2倍（子64,000・親96,000）</li>
        <li>金色のマスは満貫（基本点が2,000点を超える）</li>
      </ul>
      <button className="btn primary" onClick={onBack}>タイトルへ戻る</button>
    </main>
  );
}

// ---------------------------------------------------------------

function Select(p: { mode: Exclude<Mode, 'daily'>; level: Level; onBack: () => void; onGo: (m: Mode, l: Level) => void }) {
  const [mode, setMode] = useState(p.mode);
  const [level, setLevel] = useState(p.level);
  return (
    <main className="screen select">
      <h2>モード</h2>
      <div className="choices">
        {MODES.map((m) => (
          <button key={m.id} className={`choice ${mode === m.id ? 'on' : ''}`} onClick={() => setMode(m.id)} aria-pressed={mode === m.id}>
            <b>{m.name}</b>
            <span>{m.desc}</span>
          </button>
        ))}
      </div>
      <h2>難易度</h2>
      <div className="choices levels">
        {LEVELS.map((l) => (
          <button key={l.id} className={`choice lv-${l.id} ${level === l.id ? 'on' : ''}`} onClick={() => setLevel(l.id)} aria-pressed={level === l.id}>
            <b>{l.name}</b>
            <span>{l.desc}（1問{l.timeLimit}秒）</span>
          </button>
        ))}
      </div>
      <div className="row">
        <button className="btn" onClick={p.onBack}>戻る</button>
        <button className="btn primary big" onClick={() => p.onGo(mode, level)}>この設定で始める</button>
      </div>
    </main>
  );
}

function Daily({ onBack, onGo, onRanking }: { onBack: () => void; onGo: (l: Level) => void; onRanking: () => void }) {
  const [info, setInfo] = useState<{ date: string; level: Level; played: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    fetchDaily().then(setInfo, (e: Error) => setError(e.message));
  }, []);
  const [y, m, d] = info?.date.split('-') ?? [];
  return (
    <main className="screen daily">
      <h2>デイリー問題</h2>
      {error && <p className="error">{error}</p>}
      {!info && !error && <p className="loading">今日の問題を確認中…</p>}
      {info && (
        <>
          <div className="daily-card">
            <p className="daily-date">{Number(y)}年{Number(m)}月{Number(d)}日</p>
            <p className="daily-level">
              今日の難易度 <b className={`lv-${info.level}`}>{levelInfo(info.level).name}</b>
            </p>
            <ul>
              <li>世界中で同じ1問</li>
              <li>1日1回の一発勝負。間違えたら記録なし</li>
              <li>正解までの速さで順位が決まる（制限時間{levelInfo(info.level).timeLimit}秒）</li>
            </ul>
          </div>
          {info.played ? (
            <p className="played">今日はもう挑戦済みです。明日の問題を待ちましょう。</p>
          ) : (
            <button className="btn primary big" onClick={() => onGo(info.level)}>挑戦する</button>
          )}
        </>
      )}
      <div className="row bottom">
        <button className="btn" onClick={onBack}>戻る</button>
        <button className="btn" onClick={onRanking}>今日のランキング</button>
      </div>
    </main>
  );
}

function NameEntry({ onDone, onBack }: { onDone: () => void; onBack: () => void }) {
  const [name, setName] = useState(playerName() ?? '');
  const clean = name.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  const save = () => {
    if (!clean) return;
    setPlayerName(clean.slice(0, 12));
    onDone();
  };
  return (
    <main className="screen name-entry">
      <h2>ランキングに載せる名前</h2>
      <p>世界ランキングに表示されます。12文字まで。あとからランキング画面で変更できます。</p>
      <input
        className="name-input"
        value={name}
        maxLength={12}
        autoFocus
        placeholder="ニックネーム"
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && save()}
      />
      <div className="row">
        <button className="btn" onClick={onBack}>戻る</button>
        <button className="btn primary big" disabled={!clean} onClick={save}>この名前で始める</button>
      </div>
    </main>
  );
}

function Countdown({ onDone }: { onDone: () => void }) {
  const [n, setN] = useState(3);
  useEffect(() => {
    sfx.count(n);
    if (n === 0) {
      const t = setTimeout(onDone, 450);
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

function Play({ mode, level, onQuit, onFinish, onError }: {
  mode: Mode; level: Level; onQuit: () => void; onFinish: (p: Played) => void; onError: (msg: string) => void;
}) {
  const total = mode === 'ta10' ? 10 : mode === 'ta30' ? 30 : mode === 'daily' ? 1 : Infinity;
  const limitMs = limitMsOf(level);

  const sessionRef = useRef<Session | null>(null);
  const [ranked, setRanked] = useState(true);
  const [hand, setHand] = useState<Hand | null>(null);
  const [input, setInput] = useState('');
  const [answered, setAnswered] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [streak, setStreak] = useState(0);
  const [lives, setLives] = useState(3);
  const [meter, setMeter] = useState(0);
  const [wrong, setWrong] = useState(0);
  const [fxs, setFxs] = useState<Fx[]>([]);
  const [locked, setLocked] = useState(true);
  const [waiting, setWaiting] = useState(false);
  const [shake, setShake] = useState(0);
  const [now, setNow] = useState(() => performance.now());
  const startRef = useRef(performance.now());
  const qStartRef = useRef(performance.now());
  const fxId = useRef(0);
  const doneRef = useRef(false);
  const meterRef = useRef({ v: 0, at: performance.now() });

  const pushFx = useCallback((f: Omit<Fx, 'id'>, ms: number) => {
    const id = ++fxId.current;
    setFxs((a) => [...a, { ...f, id }]);
    setTimeout(() => setFxs((a) => a.filter((x) => x.id !== id)), ms);
  }, []);

  // 開始：サーバーにつながらなければ練習モード（デイリーは不可）
  useEffect(() => {
    let alive = true;
    (async () => {
      let s: Session = new RemoteSession(mode, level);
      let r;
      try {
        r = await s.start();
      } catch (e) {
        const err = e as ApiError;
        if (mode === 'daily' || (err.status >= 400 && err.status < 500)) {
          if (alive) onError(err.message);
          return;
        }
        s = new LocalSession(mode, level);
        r = await s.start();
      }
      if (!alive) return;
      sessionRef.current = s;
      setRanked(s.ranked);
      setHand(r.hand);
      startRef.current = performance.now();
      qStartRef.current = performance.now();
      setLocked(false);
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let raf = 0;
    const loop = (t: number) => {
      setNow(t);
      if (mode === 'endless') {
        const m = meterRef.current;
        setMeter(Math.max(0, m.v - (METER_DECAY * (t - m.at)) / 1000));
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [mode]);

  const submit = useCallback(
    async (value: number | null) => {
      const session = sessionRef.current;
      if (locked || doneRef.current || !session) return;
      setLocked(true);
      setInput('');
      const slow = setTimeout(() => setWaiting(true), 350);
      let r;
      try {
        r = await session.answer(value);
      } catch (e) {
        clearTimeout(slow);
        onError((e as Error).message);
        return;
      } finally {
        clearTimeout(slow);
        setWaiting(false);
      }
      setAnswered((n) => n + 1);
      setCorrectCount(r.correctCount);
      setStreak(r.streak);
      setLives(r.lives);
      setWrong(r.wrong);
      meterRef.current = { v: r.meter, at: performance.now() };

      let delay = 0;
      if (r.correct) {
        const tier = streakTier(r.streak);
        sfx.correct(r.streak);
        if (tier) {
          sfx.tier(tier);
          pushFx({ kind: 'tier', tier, text: tier === 4 ? `${r.streak}${TIER_TEXT[4]}` : TIER_TEXT[tier] }, 1400);
          if (tier >= 2) setShake((x) => x + 1);
        } else {
          const t = r.streak >= 20 ? 4 : r.streak >= 10 ? 3 : r.streak >= 5 ? 2 : 0;
          pushFx({ kind: 'ok', text: '正解!', sub: r.streak >= 2 ? `${r.streak} COMBO` : undefined, tier: t }, 650);
        }
        if (r.lifeUp) {
          sfx.lifeUp();
          pushFx({ kind: 'life', text: 'ライフ回復!' }, 1100);
        } else if (r.meterMax) pushFx({ kind: 'life', text: 'メーター MAX!' }, 900);
      } else {
        sfx.wrong();
        setShake((x) => x + 1);
        pushFx({ kind: 'ng', text: r.timedOut ? '時間切れ' : '不正解', sub: `正解は ${fmtPts(r.correctTotal)}点` }, 1150);
        delay = 1150;
      }
      if (r.yakuman) {
        sfx.yakuman();
        pushFx({ kind: 'yakuman', text: r.yakuman.limitName, sub: r.yakuman.yaku.join('・') }, 1900);
        delay = Math.max(delay, 1900);
      }

      if (r.finished && r.summary) {
        doneRef.current = true;
        const summary = r.summary;
        setTimeout(() => onFinish({ mode, level, ranked: session.ranked, s: summary }), Math.max(delay, 600));
        return;
      }
      const next = r.next!;
      const advance = () => {
        setHand(next);
        qStartRef.current = performance.now();
        setLocked(false);
      };
      if (delay) setTimeout(advance, delay);
      else advance();
    },
    [locked, mode, level, pushFx, onFinish, onError],
  );

  // 時間切れ
  const remain = Math.max(0, limitMs - (now - qStartRef.current));
  useEffect(() => {
    if (!locked && hand && remain <= 0) void submit(null);
  }, [remain, locked, hand, submit]);

  const onKey = useCallback(
    (k: string) => {
      if (locked) return;
      sfx.key();
      if (k === 'back') setInput((s) => s.slice(0, -1));
      else if (k === 'enter') {
        if (input) void submit(Number(input));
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

  if (!hand) {
    return (
      <main className="screen play loading-screen">
        <p className="loading">配牌中…</p>
      </main>
    );
  }

  const elapsed = (doneRef.current ? qStartRef.current : now) - startRef.current + (mode === 'daily' ? 0 : wrong * 10_000);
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
              <span className="qcount">{correctCount}<small>問正解</small></span>
            </>
          ) : mode === 'daily' ? (
            <>
              <span className="qcount daily-tag">デイリー<small> {levelInfo(level).name}</small></span>
              <span className="clock">{fmtTime(elapsed)}</span>
            </>
          ) : (
            <>
              <span className="qcount">{Math.min(answered + 1, total)}<small>/{total}問</small></span>
              <span className="clock">{fmtTime(elapsed)}{wrong > 0 && <small> (+{wrong * 10}秒)</small>}</span>
            </>
          )}
          {streak >= 2 && <span className={`combo ${glow}`}>{streak}<small>連</small></span>}
        </header>
        {!ranked && <p className="practice">サーバーにつながらないため、練習モード（ランキング対象外）で遊んでいます</p>}
        <div className="timebar" aria-hidden>
          <span style={{ width: `${(remain / limitMs) * 100}%` }} className={remain < 5000 ? 'hurry' : ''} />
        </div>

        <TableInfo hand={hand} />
        <HandView hand={hand} />

        <div className={`answer ${input ? '' : 'empty'}`} aria-live="polite">
          {waiting ? <span className="judging">判定中…</span> : <span className="digits">{input || '0'}</span>}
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

function Result({ p, onReview, onRetry, onRanking, onTitle }: {
  p: Played; onReview: () => void; onRetry: () => void; onRanking: () => void; onTitle: () => void;
}) {
  const { s, mode } = p;
  const [step, setStep] = useState(0);
  const isTA = mode === 'ta10' || mode === 'ta30';
  const isDaily = mode === 'daily';
  const lastStep = 5;
  useEffect(() => {
    if (step >= lastStep) return;
    const t = setTimeout(() => {
      if (step < 3) sfx.drum();
      if (step === 3 && s.value != null) sfx.drum();
      if (step === 4 && (s.isBest || (s.rank != null && s.rank <= 3))) sfx.record();
      setStep(step + 1);
    }, step === 0 ? 300 : step === 4 ? 900 : 550);
    return () => clearTimeout(t);
  }, [step, s]);
  const n = s.answers.length;
  const wrong = n - s.correct;
  const rankClass = s.rank === 1 ? 'r1' : s.rank != null && s.rank <= 3 ? 'r3' : s.rank != null && s.rank <= 10 ? 'r10' : '';
  return (
    <main className="screen result">
      <p className="result-mode">{MODE_NAME[mode]}・{levelInfo(p.level).name}</p>
      {isDaily ? (
        <div className={`result-line ${step >= 1 ? 'in' : ''}`}>
          <span>判定</span>
          <b>{s.correct ? '正解' : s.answers[0] == null ? '時間切れ' : '不正解'}</b>
        </div>
      ) : (
        <div className={`result-line ${step >= 1 ? 'in' : ''}`}>
          <span>正解</span>
          <b>{s.correct}<small> / {n}問</small></b>
        </div>
      )}
      {isTA && (
        <div className={`result-line ${step >= 2 ? 'in' : ''}`}>
          <span>ミス・時間切れ</span>
          <b>{wrong}<small>回（+{wrong * 10}秒）</small></b>
        </div>
      )}
      <div className={`result-main ${step >= 3 ? 'in' : ''}`}>
        {mode === 'endless' ? `${s.correct}問` : isDaily && !s.correct ? '記録なし' : fmtTime(s.timeMs)}
      </div>
      {step >= 4 && p.ranked && s.rank != null && (
        <div className={`world-rank ${rankClass}`}>
          <span className="wr-label">世界ランキング</span>
          <span className="wr-num">{s.rank}<small>位</small></span>
          <span className="wr-of">{s.players}人中</span>
        </div>
      )}
      {step >= 5 &&
        (s.isBest && s.value != null ? (
          <div className="record">{isDaily ? '記録達成!!' : '自己ベスト更新!!'}</div>
        ) : s.best != null && !isDaily ? (
          <p className="prev">自己ベスト {fmtValue(mode, s.best)}{s.bestRank ? `（世界${s.bestRank}位）` : ''}</p>
        ) : null)}
      {step >= 5 && !p.ranked && <p className="prev">練習モードのためランキングには載りません</p>}
      <div className="result-buttons">
        <button className="btn primary big" onClick={onReview}>解説を見る</button>
        <div className="row">
          {!isDaily && <button className="btn" onClick={onRetry}>もう一度</button>}
          <button className="btn" onClick={onRanking}>ランキング</button>
          <button className="btn" onClick={onTitle}>タイトルへ</button>
        </div>
      </div>
    </main>
  );
}

// ---------------------------------------------------------------

function Ranking({ initial, onBack }: { initial: { mode: Mode; level: Level }; onBack: () => void }) {
  const [mode, setMode] = useState<Mode>(initial.mode);
  const [level, setLevel] = useState<Level>(initial.level);
  const [data, setData] = useState<RankingResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(playerName() ?? '');

  useEffect(() => {
    let alive = true;
    setData(null);
    setError(null);
    fetchRanking(mode, level).then(
      (d) => alive && setData(d),
      (e: Error) => alive && setError(e.message),
    );
    return () => { alive = false; };
  }, [mode, level]);

  const tabs: { id: Mode; name: string }[] = [
    { id: 'daily', name: 'デイリー' },
    { id: 'ta10', name: 'TA 10問' },
    { id: 'ta30', name: 'TA 30問' },
    { id: 'endless', name: 'エンドレス' },
  ];
  const saveName = () => {
    const c = name.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 12);
    if (c) setPlayerName(c);
    setEditing(false);
  };
  return (
    <main className="screen ranking">
      <h2>世界ランキング</h2>
      <div className="seg tabs4" role="tablist">
        {tabs.map((t) => (
          <button key={t.id} role="tab" aria-selected={mode === t.id} className={mode === t.id ? 'on' : ''} onClick={() => setMode(t.id)}>
            {t.name}
          </button>
        ))}
      </div>
      {mode !== 'daily' ? (
        <div className="seg" role="tablist">
          {LEVELS.map((l) => (
            <button key={l.id} role="tab" aria-selected={level === l.id} className={level === l.id ? 'on' : ''} onClick={() => setLevel(l.id)}>
              {l.name}
            </button>
          ))}
        </div>
      ) : (
        data && <p className="daily-sub">{data.date?.replace(/-/g, '/')} の問題（{levelInfo(data.level).name}）</p>
      )}
      {error && <p className="error">{error}</p>}
      {!data && !error && <p className="loading">読み込み中…</p>}
      {data && (
        <>
          {data.me && (
            <p className="my-rank">
              あなたのベスト：<b>{fmtValue(mode, data.me.value)}</b>（{data.me.rank}位 / {data.me.players}人）
            </p>
          )}
          {data.top.length === 0 ? (
            <p className="empty">まだ記録がありません。一番乗りを狙いましょう。</p>
          ) : (
            <ol className="rank-list">
              {data.top.map((r, i) => (
                <li key={i} className={`${r.me ? 'me' : ''} ${r.rank <= 3 ? `top${r.rank}` : ''}`}>
                  <span className="rk">{r.rank}</span>
                  <span className="nm">{r.name}</span>
                  <span className="vl">{fmtValue(mode, r.value)}</span>
                </li>
              ))}
            </ol>
          )}
        </>
      )}
      <div className="name-row">
        {editing ? (
          <>
            <input className="name-input small" value={name} maxLength={12} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && saveName()} autoFocus />
            <button className="btn" onClick={saveName}>保存</button>
          </>
        ) : (
          <>
            <span>あなたの名前：<b>{playerName() ?? '未登録'}</b></span>
            <button className="btn ghost" onClick={() => setEditing(true)}>変更</button>
          </>
        )}
      </div>
      <p className="table-note">名前の変更は、次に記録を出したときからランキングに反映されます。</p>
      <button className="btn primary" onClick={onBack}>タイトルへ戻る</button>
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

function Review({ p, onBack }: { p: Played; onBack: () => void }) {
  const { s } = p;
  return (
    <main className="screen review">
      <h2>解説</h2>
      <ol className="review-list">
        {s.problems.map((prob, i) => {
          const r = prob.result;
          const ok = s.results[i];
          const ans = s.answers[i];
          const rawFu = r.fuItems.reduce((x, f) => x + f.fu, 0);
          return (
            <li key={i} className={`review-item ${ok ? 'ok' : 'ng'}`}>
              <div className="review-head">
                <span className="qno">第{i + 1}問</span>
                <span className={`mark ${ok ? 'ok' : 'ng'}`}>{ok ? '正解' : '不正解'}</span>
                <span className="yours">あなた：{ans == null ? '時間切れ' : `${fmtPts(ans)}点`}</span>
              </div>
              <TableInfo hand={prob.hand} />
              <HandView hand={prob.hand} compact />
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
                        <span>{rawFu !== r.fu ? `${rawFu}符 → 切り上げ` : '合計'}</span>
                        <b>{r.fu}符</b>
                      </li>
                    </ul>
                    {r.han >= 5 && <p className="note">5翻以上は符に関係なく{r.limitName}です。</p>}
                    {r.han < 5 && r.limitName === '満貫' && <p className="note">{r.fu}符{r.han}翻は基本点が2000点を超えるので満貫です。</p>}
                  </div>
                )}
              </div>
              <div className="calc">
                {calcText(r, prob.hand.situation.honba).map((l, j) => (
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

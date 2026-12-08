// 効果音はすべて Web Audio で合成（素材ファイルなし＝権利の心配なし）
let ctx: AudioContext | null = null;
let muted = (() => {
  try { return localStorage.getItem('tensu-muted') === '1'; } catch { return false; }
})();

export const isMuted = () => muted;
export function setMuted(m: boolean) {
  muted = m;
  try { localStorage.setItem('tensu-muted', m ? '1' : '0'); } catch { /* 保存できなくても続行 */ }
}

function ac(): AudioContext | null {
  if (muted) return null;
  try {
    if (!ctx) ctx = new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function tone(freq: number, start: number, dur: number, type: OscillatorType = 'square', vol = 0.12, slideTo?: number) {
  const a = ac();
  if (!a) return;
  const t = a.currentTime + start;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

const N = (semi: number) => 523.25 * 2 ** (semi / 12); // C5 基準

export const sfx = {
  key() { tone(1200, 0, 0.04, 'square', 0.05); },
  /** 連続正解が増えるほど音程が上がる */
  correct(streak: number) {
    const up = Math.min(streak, 24) * 0.5;
    tone(N(7 + up), 0, 0.08, 'square', 0.1);
    tone(N(12 + up), 0.06, 0.14, 'square', 0.1);
  },
  wrong() {
    tone(220, 0, 0.25, 'sawtooth', 0.1, 110);
  },
  tier(level: number) {
    // 3連・5連・10連・20連で段階的に派手に
    const seq = [0, 4, 7, 12, 16, 19, 24].slice(0, 3 + level);
    seq.forEach((s, i) => tone(N(s + level * 2), i * 0.06, 0.18, 'square', 0.09));
    if (level >= 2) seq.forEach((s, i) => tone(N(s + level * 2 - 12), i * 0.06, 0.18, 'triangle', 0.08));
  },
  yakuman() {
    const seq = [0, 4, 7, 12, 7, 12, 16, 19, 24, 28, 31, 36];
    seq.forEach((s, i) => {
      tone(N(s), i * 0.07, 0.22, 'square', 0.09);
      tone(N(s - 12), i * 0.07, 0.22, 'sawtooth', 0.05);
    });
    tone(N(24), seq.length * 0.07, 0.9, 'triangle', 0.12);
  },
  lifeUp() {
    [0, 7, 12, 19].forEach((s, i) => tone(N(s + 5), i * 0.05, 0.15, 'triangle', 0.12));
  },
  count(n: number) {
    tone(n === 0 ? N(12) : N(0), 0, n === 0 ? 0.35 : 0.12, 'square', 0.1);
  },
  drum() { tone(140, 0, 0.05, 'triangle', 0.15, 60); },
  record() {
    [0, 4, 7, 12, 16, 19, 24, 28].forEach((s, i) => tone(N(s), i * 0.08, 0.3, 'square', 0.08));
  },
};

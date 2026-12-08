import { describe, expect, it } from 'vitest';
import { Hand, Meld, Situation, scoreHand } from './score';
import { parseTiles } from './tiles';

const sit = (o: Partial<Situation> = {}): Situation => ({
  isTsumo: false, seatWind: 1, roundWind: 0, riichi: 0, ippatsu: false,
  haitei: false, houtei: false, rinshan: false, chankan: false, honba: 0,
  doraIndicators: parseTiles('1z'), // ドラ南
  uraIndicators: [],
  ...o,
});
const hand = (concealed: string, win: string, o: Partial<Situation> = {}, melds: Meld[] = []): Hand => ({
  concealed: parseTiles(concealed), winTile: parseTiles(win)[0], melds, situation: sit(o),
});
const pon = (s: string): Meld => ({ type: 'pon', tiles: parseTiles(s) });
const chi = (s: string): Meld => ({ type: 'chi', tiles: parseTiles(s) });
const ankan = (s: string): Meld => ({ type: 'ankan', tiles: parseTiles(s) });

describe('点数計算', () => {
  it('子 平和ツモタンヤオ 3翻20符 = 700/1300 (2700)', () => {
    const r = scoreHand(hand('234m456p345s678s55p', '4m', { isTsumo: true }))!;
    expect(r.yaku.map((y) => y.name).sort()).toEqual(['平和', '断么九', '門前清自摸和'].sort());
    expect(r.fu).toBe(20);
    expect(r.han).toBe(3);
    expect(r.payKo).toBe(700);
    expect(r.payOya).toBe(1300);
    expect(r.total).toBe(2700);
  });

  it('親 平和ツモタンヤオ = 1300オール (3900)', () => {
    const r = scoreHand(hand('234m456p345s678s55p', '4m', { isTsumo: true, seatWind: 0 }))!;
    expect(r.total).toBe(3900);
  });

  it('切り上げ満貫なし：30符4翻ロン 子 = 7700', () => {
    const r = scoreHand(hand('234m456p345s678s55p', '4m', { riichi: 1, doraIndicators: parseTiles('1m') }))!;
    expect(r.fu).toBe(30);
    expect(r.han).toBe(4); // 立直 平和 断么九 ドラ1
    expect(r.total).toBe(7700);
  });

  it('七対子 子ロン 25符2翻 = 1600', () => {
    const r = scoreHand(hand('1199m3355p77s1122z', '2z', { doraIndicators: parseTiles('9s') }))!;
    expect(r.fu).toBe(25);
    expect(r.total).toBe(1600);
  });

  it('国士無双十三面 子ロン = 64000', () => {
    const r = scoreHand(hand('19m19p19s12345677z', '7z'))!;
    expect(r.yakumanCount).toBe(2);
    expect(r.total).toBe(64000);
  });

  it('四暗刻単騎 親ツモ = 32000オール (96000)', () => {
    const r = scoreHand(hand('111m333p555s777s99m', '9m', { isTsumo: true, seatWind: 0 }))!;
    expect(r.yaku[0].name).toBe('四暗刻単騎');
    expect(r.total).toBe(96000);
  });

  it('双碰ロンは三暗刻（四暗刻にならない）', () => {
    const r = scoreHand(hand('111m333p555s77s999m', '9m'))!;
    expect(r.yakumanCount).toBe(0);
    expect(r.yaku.map((y) => y.name)).toContain('三暗刻');
    expect(r.yaku.map((y) => y.name)).toContain('対々和');
  });

  it('連風牌の雀頭は4符', () => {
    // 親・東場 雀頭東 嵌張ロン：20+10+4+2 = 36 → 40符、立直のみ
    const r = scoreHand(hand('123m456p13s789s11z2s', '2s', { seatWind: 0, roundWind: 0, riichi: 1 }))!;
    expect(r.fuItems.find((f) => f.label.includes('連風牌'))?.fu).toBe(4);
    expect(r.fu).toBe(40);
    expect(r.total).toBe(2000);
  });

  it('鳴きタンヤオ 平和形ロンは30符 1翻 = 1000', () => {
    const r = scoreHand(hand('234m345s55p', '5s', {}, [chi('678s'), chi('456p')]))!;
    expect(r.fu).toBe(30);
    expect(r.total).toBe(1000);
  });

  it('本場：子1000点 2本場ロン = 1600', () => {
    const r = scoreHand(hand('234m345s55p', '5s', { honba: 2 }, [chi('678s'), chi('456p')]))!;
    expect(r.total).toBe(1600);
  });

  it('60符3翻 子ロン = 7700（切り上げなし）', () => {
    // 暗槓(1z オタ風 子西家) 32 + 中ポン 4 + 副底20 + 門前ではない → 鳴きあり
    // 中(1翻) 混一色鳴き(2翻) = 3翻、符: 20 + 32 + 4 + 嵌張2 = 58 → 60
    const r = scoreHand(hand('123m789m55m', '8m', { seatWind: 2 }, [ankan('4444z'), pon('777z')]))!;
    expect(r.han).toBe(3);
    expect(r.fu).toBe(60);
    expect(r.total).toBe(7700);
  });

  it('数え役満：門前清一色 リーチ ツモ 一気通貫 ドラ', () => {
    const r = scoreHand(hand('123456789m11m789m', '1m', { isTsumo: true, riichi: 1, doraIndicators: parseTiles('9m') }))!;
    expect(r.han).toBeGreaterThanOrEqual(13);
    expect(r.limitName).toBe('数え役満');
  });

  it('高点法：二盃口と七対子は二盃口を取る', () => {
    const r = scoreHand(hand('223344m556677p99s', '9s', { riichi: 1 }))!;
    expect(r.yaku.map((y) => y.name)).toContain('二盃口');
  });

  it('役なしは valid=false', () => {
    const r = scoreHand(hand('234m345s55p', '5s', {}, [chi('789s'), pon('111m')]))!;
    expect(r.valid).toBe(false);
  });

  it('純正九蓮宝燈はダブル役満', () => {
    const r = scoreHand(hand('11123455678999p', '5p'))!;
    expect(r.yaku[0].name).toBe('純正九蓮宝燈');
    expect(r.total).toBe(64000);
  });

  it('大四喜はダブル役満', () => {
    const r = scoreHand(hand('111222333444z11m', '1m', {}, []))!;
    expect(r.yakumanCount).toBeGreaterThanOrEqual(2);
  });
});

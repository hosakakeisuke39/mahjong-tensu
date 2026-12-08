import { Hand, Meld } from './engine/score';
import { Tile as T, WIND_NAMES, sortTiles, tileImage, tileName } from './engine/tiles';

export function TileView({ tile, back, side, win, small }: { tile?: T; back?: boolean; side?: boolean; win?: boolean; small?: boolean }) {
  const cls = ['tile', side && 'side', win && 'win', small && 'small', back && 'back'].filter(Boolean).join(' ');
  return (
    <span className={cls} role="img" aria-label={back || !tile ? '裏向きの牌' : tileName(tile)}>
      {!back && tile && <img src={`/tiles/${tileImage(tile)}.svg`} alt="" draggable={false} />}
    </span>
  );
}

function MeldView({ m }: { m: Meld }) {
  const ts = sortTiles(m.tiles);
  if (m.type === 'ankan')
    return (
      <span className="meld">
        <TileView back />
        <TileView tile={ts[1]} />
        <TileView tile={ts[2]} />
        <TileView back />
      </span>
    );
  return (
    <span className="meld">
      {ts.map((t, i) => (
        <TileView key={i} tile={t} side={i === 0} />
      ))}
    </span>
  );
}

/** 手牌（和了牌を除く）＋和了牌＋副露 */
export function HandView({ hand, compact }: { hand: Hand; compact?: boolean }) {
  const rest = [...hand.concealed];
  const wi = rest.findIndex((t) => t.id === hand.winTile.id && !!t.red === !!hand.winTile.red);
  rest.splice(wi >= 0 ? wi : rest.findIndex((t) => t.id === hand.winTile.id), 1);
  return (
    <div className={`hand ${compact ? 'compact' : ''}`}>
      <div className="hand-row">
        <span className="concealed">
          {sortTiles(rest).map((t, i) => (
            <TileView key={i} tile={t} />
          ))}
        </span>
        <span className="win-slot">
          <span className={`win-label ${hand.situation.isTsumo ? 'tsumo' : 'ron'}`}>{hand.situation.isTsumo ? 'ツモ' : 'ロン'}</span>
          <TileView tile={hand.winTile} win />
        </span>
      </div>
      {hand.melds.length > 0 && (
        <div className="hand-row melds">
          {hand.melds.map((m, i) => (
            <MeldView key={i} m={m} />
          ))}
        </div>
      )}
    </div>
  );
}

export function TableInfo({ hand }: { hand: Hand }) {
  const s = hand.situation;
  const dealer = s.seatWind === 0;
  const tags: string[] = [];
  if (s.riichi === 2) tags.push('ダブル立直');
  else if (s.riichi) tags.push('立直');
  if (s.ippatsu) tags.push('一発');
  if (s.haitei) tags.push('海底（最後のツモ）');
  if (s.houtei) tags.push('河底（最後の捨て牌）');
  if (s.rinshan) tags.push('嶺上（カン後のツモ）');
  if (s.chankan) tags.push('槍槓（加槓をロン）');
  return (
    <div className="table-info">
      <div className="info-top">
        <div className="round">
          <b>{WIND_NAMES[s.roundWind]}</b>場<span className="honba">{s.honba}<small>本場</small></span>
        </div>
        <div className={`seat ${dealer ? 'dealer' : ''}`}>
          あなた <b>{WIND_NAMES[s.seatWind]}</b>家<span className="oyako">{dealer ? '親' : '子'}</span>
        </div>
      </div>
      <div className="dora-row">
        <div className="dora">
          <span className="dora-label">ドラ表示牌</span>
          <span className="dora-tiles">{s.doraIndicators.map((t, i) => <TileView key={i} tile={t} />)}</span>
        </div>
        {s.uraIndicators.length > 0 && (
          <div className="dora ura">
            <span className="dora-label">裏ドラ表示牌</span>
            <span className="dora-tiles">{s.uraIndicators.map((t, i) => <TileView key={i} tile={t} />)}</span>
          </div>
        )}
      </div>
      {tags.length > 0 && (
        <div className="tags">
          {tags.map((t) => (
            <span key={t} className="tag">{t}</span>
          ))}
        </div>
      )}
    </div>
  );
}

export function Keypad({ onKey, disabled }: { onKey: (k: string) => void; disabled?: boolean }) {
  const keys = ['7', '8', '9', '4', '5', '6', '1', '2', '3', '0', '00'];
  return (
    <div className="keypad">
      {keys.map((k) => (
        <button key={k} className={`key k${k}`} onClick={() => onKey(k)} disabled={disabled}>
          {k}
        </button>
      ))}
      <button className="key back" onClick={() => onKey('back')} disabled={disabled} aria-label="1文字消す">⌫</button>
      <button className="key enter" onClick={() => onKey('enter')} disabled={disabled}>決定</button>
    </div>
  );
}

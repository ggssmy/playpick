import { useEffect, useState } from 'react';
import { cx, fallbackGradient, gameArt, initialsOf } from '../lib/utils.js';

export function GameArt({ game, variant = 'header', className = '', eager = false, hideIcon = false }) {
  const source = gameArt(game, variant);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [source, game?.icon, game?.id]);

  if (source && !failed) {
    return (
      <div className={cx('game-art', className)}>
        <img
          src={source}
          alt=""
          draggable={false}
          loading={eager ? 'eager' : 'lazy'}
          onError={() => setFailed(true)}
        />
      </div>
    );
  }

  return (
    <div
      className={cx('game-art', 'game-art--fallback', className)}
      style={fallbackGradient(game?.id || game?.name || '?')}
    >
      {game?.icon && !hideIcon ? (
        <img className="game-art__icon" src={game.icon} alt="" draggable={false} />
      ) : (
        <span className="game-art__initials">{initialsOf(game?.name)}</span>
      )}
    </div>
  );
}

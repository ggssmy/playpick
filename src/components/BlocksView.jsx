import { Ban, Dices, EyeOff, Info, RefreshCw, RotateCcw } from 'lucide-react';
import { GameArt } from './GameArt.jsx';
import { cx, formatDateTime, sourceLabel } from '../lib/utils.js';

export function BlocksView({ state, onRestore, onRestoreAll, onNewRound, onGoDraw }) {
  return (
    <div className="view">
      <div className="page-head">
        <div>
          <span className="eyebrow">BENCH &amp; RESTORE</span>
          <h1>屏蔽与还原</h1>
          <p>
            不想玩的先放一边。临时屏蔽只在当前这一轮生效，开始新一轮会自动解除；永久屏蔽会一直保留，直到你手动还原。两类都能在这里找回。
          </p>
        </div>
        <div className="page-actions">
          <button className="button button--outline button--small" type="button" onClick={onNewRound}>
            <RefreshCw size={15} aria-hidden="true" />
            开始新一轮
          </button>
          <button className="button button--primary button--small" type="button" onClick={onGoDraw}>
            <Dices size={16} aria-hidden="true" />
            去抽签
          </button>
        </div>
      </div>

      <div className="bench-grid">
        <BenchSection
          type="temp"
          title="临时屏蔽"
          subtitle="仅本轮生效 · 开始新一轮会自动解除"
          items={state.blocks.temp}
          state={state}
          onRestore={onRestore}
          onRestoreAll={() => onRestoreAll('temp')}
        />
        <BenchSection
          type="perm"
          title="永久屏蔽"
          subtitle="直到手动还原前 · 都不会再被抽到"
          items={state.blocks.perm}
          state={state}
          onRestore={onRestore}
          onRestoreAll={() => onRestoreAll('perm')}
        />
      </div>

      <p className="bench-footnote">
        <Info size={14} aria-hidden="true" />
        还原后，游戏会重新进入签池；如果它已被卸载或源文件丢失，则只会解除屏蔽标记。
      </p>
    </div>
  );
}

function BenchSection({ type, title, subtitle, items, state, onRestore, onRestoreAll }) {
  const isTemp = type === 'temp';
  const Icon = isTemp ? EyeOff : Ban;

  return (
    <section className={cx('bench-card', `bench-card--${type}`)} aria-labelledby={`bench-${type}-title`}>
      <header className="bench-head">
        <div className="bench-title">
          <span className="bench-icon" aria-hidden="true">
            <Icon size={19} />
          </span>
          <div>
            <h2 id={`bench-${type}-title`}>
              {title}
              <span className="bench-count">{items.length}</span>
            </h2>
            <p>{subtitle}</p>
          </div>
        </div>
        <button
          className="button button--ghost button--small"
          type="button"
          disabled={items.length === 0}
          onClick={onRestoreAll}
        >
          <RotateCcw size={14} aria-hidden="true" />
          全部还原
        </button>
      </header>

      {items.length === 0 ? (
        <div className="bench-empty">
          <span className="bench-empty-icon" aria-hidden="true">
            <Icon size={22} />
          </span>
          <p className="bench-empty-title">{isTemp ? '本轮还没有临时屏蔽' : '还没有永久屏蔽'}</p>
          <p className="bench-empty-copy">
            {isTemp
              ? '在游戏库或抽签结果里选择「临时屏蔽」，它只会影响当前这一轮。'
              : '遇到真的不想再看到的游戏，选择「永久屏蔽」即可。'}
          </p>
        </div>
      ) : (
        <div className="bench-list">
          {items.map((block) => (
            <BenchRow
              key={block.id}
              block={block}
              isTemp={isTemp}
              fallbackRound={state.round}
              onRestore={onRestore}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function BenchRow({ block, isTemp, fallbackRound, onRestore }) {
  const { game } = block;
  const unavailableLabel = !game.available
    ? game.source === 'steam' || game.source === 'epic'
      ? '未安装'
      : '源文件丢失'
    : null;

  return (
    <article className="bench-row">
      <div className="bench-thumb">
        <GameArt game={game} variant="header" />
      </div>
      <div className="bench-info">
        <h3 title={game.name}>{game.name}</h3>
        <p className="bench-meta">
          {isTemp ? `第 ${block.round || fallbackRound} 轮` : '永久'} · {formatDateTime(block.at)} ·{' '}
          {sourceLabel(game.source)}
        </p>
        <div className="bench-tags">
          {isTemp ? <span className="bench-tag bench-tag--temp">本轮结束自动解除</span> : null}
          {!block.inLibrary ? <span className="bench-tag">当前不在游戏库</span> : null}
          {unavailableLabel ? <span className="bench-tag bench-tag--warn">{unavailableLabel}</span> : null}
          {game.isTool ? <span className="bench-tag">工具 / 软件</span> : null}
        </div>
      </div>
      <button
        className="button button--outline button--small bench-restore"
        type="button"
        onClick={() => onRestore(block.id, game.name)}
      >
        <RotateCcw size={14} aria-hidden="true" />
        还原
      </button>
    </article>
  );
}

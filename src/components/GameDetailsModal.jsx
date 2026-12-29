import {
  Download,
  ExternalLink,
  FolderOpen,
  Info,
  MonitorPlay,
  Play,
  X,
} from 'lucide-react';
import { GameArt } from './GameArt.jsx';
import { Modal } from './Modal.jsx';
import {
  cx,
  formatPlayedAt,
  formatPlaytime,
  formatSize,
  formatTime,
  sourceLabel,
} from '../lib/utils.js';

export function GameDetailsModal({
  game,
  playtimeSeconds,
  activeHere,
  onClose,
  onOpenStore,
  onReveal,
  onInstall,
  onOpenLaunch,
}) {
  const isSteam = game.source === 'steam';
  const isEpic = game.source === 'epic';
  const officialSource = isSteam || isEpic;
  const rows = [];

  if (isSteam) {
    rows.push(
      { label: '游戏来源', value: 'Steam 游戏库' },
      { label: 'App ID', value: game.appId || '未知', mono: true },
      { label: '安装位置', value: game.installDir || '未知', mono: true },
      { label: '磁盘占用', value: formatSize(game.sizeBytes) || '未知' },
      {
        label: '最近游玩',
        value: game.lastPlayedAt ? formatTime(game.lastPlayedAt) : '暂无记录',
      },
    );
  } else if (isEpic) {
    rows.push(
      { label: '游戏来源', value: 'Epic 游戏库' },
      { label: 'Epic AppName', value: game.epicAppName || game.appId || '未知', mono: true },
      { label: 'Epic 项目 ID', value: game.epicItemId || '未知', mono: true },
      { label: '安装位置', value: game.installDir || '尚未安装', mono: true },
      {
        label: '安装状态',
        value: game.available ? '已安装，可通过 Epic 启动器启动' : '账号已拥有，尚未安装',
      },
    );
  } else {
    rows.push(
      { label: '游戏来源', value: '自定义本地游戏' },
      { label: '源文件', value: game.path || '未知', mono: true },
      { label: '启动参数', value: game.args || '无', mono: true },
      { label: '工作目录', value: game.workingDir || '源文件所在目录', mono: true },
      { label: '源文件状态', value: game.available ? '可用' : '缺失' },
    );
  }

  rows.splice(3, 0, {
    label: '本地累计游玩',
    value: `${formatPlaytime(playtimeSeconds)}${activeHere ? ' · 本次计时进行中' : ''}`,
  });

  return (
    <Modal open onClose={onClose} className="modal--game-details" labelledBy="game-details-title">
      <div className="modal-card game-details-card">
        <div className="modal-head game-details-head">
          <span className="modal-head-icon" aria-hidden="true">
            <Info size={20} />
          </span>
          <div className="modal-head-copy">
            <h2 id="game-details-title">游戏详情</h2>
            <p>查看游戏基本信息、本地游玩记录，并跳转到商店或启动台。</p>
          </div>
          <button className="icon-button modal-close" type="button" aria-label="关闭" onClick={onClose}>
            <X size={17} aria-hidden="true" />
          </button>
        </div>

        <div className="game-details-hero">
          <GameArt game={game} variant="header" className="game-details-art" eager hideIcon />
          <div className="game-details-hero-copy">
            <div className="game-details-badges">
              <span
                className={cx(
                  'source-pill',
                  isSteam
                    ? 'source-pill--steam'
                    : isEpic
                      ? 'source-pill--epic'
                      : 'source-pill--custom',
                )}
              >
                {sourceLabel(game.source)}
              </span>
              {!game.available ? (
                <span className="badge badge--missing">
                  {officialSource ? '未安装' : '文件丢失'}
                </span>
              ) : null}
              {activeHere ? (
                <span className="badge badge--live">
                  <i aria-hidden="true" />
                  游戏进行中
                </span>
              ) : null}
            </div>
            <h3 title={game.name}>{game.name}</h3>
            <p>
              {isSteam
                ? formatPlayedAt(game.lastPlayedAt)
                : isEpic
                  ? game.available
                    ? '通过 Epic Games Launcher 启动'
                    : '当前账号已拥有，调用 Epic 官方安装'
                  : '直接调用本地源文件启动'}
            </p>
          </div>
        </div>

        <dl className="detail-grid game-detail-grid">
          {rows.map((row) => (
            <div key={row.label}>
              <dt>{row.label}</dt>
              <dd className={row.mono ? 'is-mono' : undefined} title={String(row.value)}>
                {row.value}
              </dd>
            </div>
          ))}
        </dl>

        <div className="game-details-actions">
          {isSteam ? (
            <>
              <button
                className="button button--outline button--small"
                type="button"
                onClick={() => onOpenStore(game, 'browser')}
              >
                <ExternalLink size={14} aria-hidden="true" />
                浏览器打开商店页
              </button>
              <button
                className="button button--outline button--small"
                type="button"
                onClick={() => onOpenStore(game, 'steam')}
              >
                <MonitorPlay size={15} aria-hidden="true" />
                Steam 客户端打开
              </button>
            </>
          ) : null}

          <button
            className="button button--ghost button--small"
            type="button"
            disabled={!game.available}
            onClick={() => onReveal(game)}
          >
            <FolderOpen size={15} aria-hidden="true" />
            打开所在位置
          </button>

          <span className="game-details-spacer" />

          {!game.available && officialSource ? (
            <button
              className="button button--primary button--small"
              type="button"
              onClick={() => onInstall(game)}
            >
              <Download size={14} aria-hidden="true" />
              官方安装
            </button>
          ) : (
            <button
              className="button button--primary button--small"
              type="button"
              disabled={!game.available}
              onClick={() => onOpenLaunch(game)}
            >
              <Play size={14} fill="currentColor" aria-hidden="true" />
              打开启动台
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}

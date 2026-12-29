import { useMemo, useState } from 'react';
import {
  Ban,
  ChevronRight,
  Download,
  EyeOff,
  FolderOpen,
  Info,
  LibraryBig,
  Monitor,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  SearchX,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { ActionMenu } from './ActionMenu.jsx';
import { GameArt } from './GameArt.jsx';
import {
  blockMapFromState,
  cx,
  extensionOf,
  formatPlayedAt,
  sourceLabel,
} from '../lib/utils.js';

const FILTERS = [
  { id: 'all', label: '全部' },
  { id: 'steam', label: 'Steam' },
  { id: 'epic', label: 'Epic' },
  { id: 'custom', label: '自定义' },
  { id: 'blocked', label: '已屏蔽' },
];

export function LibraryView({
  state,
  refreshing,
  onRefresh,
  onOpenAddCustom,
  onBlock,
  onRestore,
  onLaunch,
  onOpenGameDetails,
  onAddGameTool,
  onEditCustom,
  onRequestRemoveCustom,
  onReveal,
  onInstall,
  onOpenSteamAccount,
  onManageEpicAccounts,
  onToggleTools,
  onSetSoftware,
}) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [installedOnly, setInstalledOnly] = useState(false);

  const games = state.library.games;
  const blockedMap = useMemo(() => blockMapFromState(state), [state]);
  const toolCount = games.filter((game) => game.isTool).length + state.library.hiddenToolsCount;
  const includeTools = state.settings.includeTools;
  const installedCount = games.filter((game) => game.available).length;
  const categoryGames = installedOnly ? games.filter((game) => game.available) : games;

  const counts = useMemo(
    () => ({
      all: categoryGames.length,
      steam: categoryGames.filter((game) => game.source === 'steam').length,
      epic: categoryGames.filter((game) => game.source === 'epic').length,
      custom: categoryGames.filter((game) => game.source === 'custom').length,
      blocked: categoryGames.filter((game) => blockedMap.has(game.id)).length,
    }),
    [categoryGames, blockedMap],
  );

  const normalizedQuery = query.trim().toLowerCase();
  const filteredGames = categoryGames.filter((game) => {
    if (filter === 'steam' && game.source !== 'steam') return false;
    if (filter === 'epic' && game.source !== 'epic') return false;
    if (filter === 'custom' && game.source !== 'custom') return false;
    if (filter === 'blocked' && !blockedMap.has(game.id)) return false;
    if (normalizedQuery && !game.name.toLowerCase().includes(normalizedQuery)) return false;
    return true;
  });

  const hasFilters = installedOnly || normalizedQuery.length > 0 || filter !== 'all';
  const clearFilters = () => {
    setQuery('');
    setFilter('all');
    setInstalledOnly(false);
  };

  const hiddenGames = Math.max(0, state.library.allGameCount - games.length);

  return (
    <div className="view">
      <div className="page-head">
        <div>
          <span className="eyebrow">LIBRARY</span>
          <h1>{includeTools ? '软件库' : '游戏库'}</h1>
          <p>
            按当前 Steam 与 Epic 账号显示拥有的游戏，也可以把本地源文件加进来。
            {includeTools
              ? '当前为软件分类；关闭分类中的“软件”返回游戏。'
              : hiddenGames > 0
                ? `已自动隐藏 ${hiddenGames} 个工具/软件。`
                : ''}
          </p>
        </div>
        <div className="page-actions">
          <button
            className="button button--outline button--small"
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
          >
            <RefreshCw
              size={15}
              className={refreshing ? 'icon-spin' : undefined}
              aria-hidden="true"
            />
            {refreshing ? '刷新中…' : '刷新游戏库'}
          </button>
          <button
            className="button button--primary button--small"
            type="button"
            onClick={onOpenAddCustom}
          >
            <Plus size={16} aria-hidden="true" />
            添加自定义游戏
          </button>
        </div>
      </div>

      <div className="library-account-bar" aria-label="当前账号">
        <button className="library-account-card" type="button" onClick={onOpenSteamAccount}>
          <span className="library-account-source library-account-source--steam">STEAM</span>
          <span className="library-account-copy">
            <strong>{state.steam?.account?.accountName ? `@${state.steam.account.accountName}` : '未检测到账号'}</strong>
            <span>
              {state.steam?.installed
                ? `${state.steam?.running ? '已登录' : '上次登录账号'} · ${
                    state.steam?.ownership?.source === 'api'
                      ? '完整拥有列表'
                      : state.steam?.ownership?.count
                        ? '本机缓存拥有列表'
                        : '正在读取拥有列表'
                  } · 点击切换`
                : '未安装 Steam'}
            </span>
          </span>
          <ChevronRight size={15} aria-hidden="true" />
        </button>
        <button className="library-account-card" type="button" onClick={onManageEpicAccounts}>
          <span className="library-account-source library-account-source--epic">EPIC</span>
          <span className="library-account-copy">
            <strong>{state.epic?.account?.displayName || state.epic?.account?.email || '未检测到账号'}</strong>
            <span>
              {state.epic?.installed
                ? `当前账号拥有 ${state.epic?.gamesCount ?? 0} 个游戏`
                : '未安装 Epic 启动器'}
            </span>
          </span>
          <ChevronRight size={15} aria-hidden="true" />
        </button>
      </div>

      <div className="toolbar">
        <label className="search-box">
          <Search size={16} aria-hidden="true" />
          <span className="sr-only">搜索游戏</span>
          <input
            type="search"
            value={query}
            placeholder={includeTools ? '搜索软件名称' : '搜索游戏名称'}
            onChange={(event) => setQuery(event.target.value)}
            spellCheck={false}
          />
          {query ? (
            <button
              className="search-clear"
              type="button"
              aria-label="清空搜索"
              onClick={() => setQuery('')}
            >
              <X size={14} aria-hidden="true" />
            </button>
          ) : null}
        </label>

        <div className="filter-chips" role="group" aria-label="筛选条目">
          {FILTERS.map((item) => (
            <button
              key={item.id}
              className={cx('chip', filter === item.id && 'is-active')}
              type="button"
              aria-pressed={filter === item.id}
              onClick={() => setFilter(item.id)}
            >
              {item.label}
              <span className="chip-count">{counts[item.id]}</span>
            </button>
          ))}
        </div>

        <div className="library-category-filter" role="group" aria-label="分类筛选">
          <span className="library-category-label">分类</span>
          <button
            className={cx('category-chip', installedOnly && 'is-active')}
            type="button"
            aria-pressed={installedOnly}
            title="只看已安装的游戏或软件"
            onClick={() => setInstalledOnly((value) => !value)}
          >
            已安装
            <span className="chip-count">{installedCount}</span>
          </button>
          <button
            className={cx('category-chip', includeTools && 'is-active')}
            type="button"
            aria-pressed={includeTools}
            title="只显示软件并只抽软件；再次点击返回游戏"
            onClick={() => onToggleTools(!includeTools)}
          >
            软件
            <span className="chip-count">{toolCount}</span>
          </button>
        </div>
      </div>

      {games.length === 0 ? (
        <div className="library-empty">
          <span className="empty-icon">
            <LibraryBig size={26} aria-hidden="true" />
          </span>
          <h2>{includeTools ? '软件库还是空的' : '游戏库还是空的'}</h2>
          <p>
            {includeTools
              ? '当前没有可显示的软件。关闭分类中的“软件”可返回游戏库。'
              : toolCount > 0
                ? `目前有 ${toolCount} 个工具/软件默认被隐藏了。打开分类中的“软件”可以单独查看它们。`
                : '刷新一下游戏库，或手动添加一款本地游戏。源文件不会被复制或移动。'}
          </p>
          <div className="empty-actions">
            <button
              className="button button--outline button--small"
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
            >
              <RefreshCw size={15} aria-hidden="true" />
              刷新游戏库
            </button>
            <button className="button button--primary button--small" type="button" onClick={onOpenAddCustom}>
              <Plus size={16} aria-hidden="true" />
              添加自定义游戏
            </button>
          </div>
        </div>
      ) : filteredGames.length === 0 ? (
        <div className="library-empty library-empty--filter">
          <span className="empty-icon">
            <SearchX size={26} aria-hidden="true" />
          </span>
          <h2>没有找到匹配的游戏</h2>
          <p>换一个关键词，或者清除当前的筛选条件。</p>
          <div className="empty-actions">
            <button className="button button--outline button--small" type="button" onClick={clearFilters}>
              清除筛选
            </button>
          </div>
        </div>
      ) : (
        <div className="game-grid">
          {filteredGames.map((game) => (
            <GameCard
              key={game.id}
              game={game}
              blockInfo={blockedMap.get(game.id) || null}
              onBlock={onBlock}
              onRestore={onRestore}
              onLaunch={onLaunch}
              onOpenGameDetails={onOpenGameDetails}
              onAddGameTool={onAddGameTool}
              onEditCustom={onEditCustom}
              onRequestRemoveCustom={onRequestRemoveCustom}
              onReveal={onReveal}
              onInstall={onInstall}
              onSetSoftware={onSetSoftware}
            />
          ))}
        </div>
      )}

      {hasFilters && games.length > 0 ? (
        <p className="library-result-note">
          显示 {filteredGames.length} / {games.length} 个条目
        </p>
      ) : null}
    </div>
  );
}

function GameCard({
  game,
  blockInfo,
  onBlock,
  onRestore,
  onLaunch,
  onOpenGameDetails,
  onAddGameTool,
  onEditCustom,
  onRequestRemoveCustom,
  onReveal,
  onInstall,
  onSetSoftware,
}) {
  const blocked = Boolean(blockInfo);
  const officialSource = game.source === 'steam' || game.source === 'epic';
  const missingLabel = !game.available
    ? officialSource
      ? '未安装'
      : '源文件丢失'
    : null;

  const metaParts = [];
  if (game.source === 'steam') {
    if (game.isTool) metaParts.push(game.manualSoftware ? '已归为软件' : '软件 / 工具');
    metaParts.push(formatPlayedAt(game.lastPlayedAt));
  } else if (game.source === 'epic') {
    if (game.manualSoftware) metaParts.push('已归为软件');
    metaParts.push(game.available ? '已安装' : '账号已拥有');
  } else {
    const extension = extensionOf(game.path);
    metaParts.push(`源文件${extension ? ` · ${extension.toUpperCase()}` : ''}`);
    if (game.manualSoftware) metaParts.push('已归为软件');
  }
  if (missingLabel && game.source !== 'epic') metaParts.push(missingLabel);

  const menuItems = [
    {
      label: '临时屏蔽',
      description: '仅本轮不再抽到，可以还原',
      icon: EyeOff,
      onClick: () => onBlock(game, 'temp'),
    },
    {
      label: '永久屏蔽',
      description: '直到手动还原前都不会再被抽到',
      icon: Ban,
      onClick: () => onBlock(game, 'perm'),
    },
    { type: 'separator' },
    {
      label: '添加到游戏工具',
      description:
        game.source === 'epic'
          ? 'Epic 游戏暂不支持转换为游戏工具'
          : game.available
            ? '从游戏库移到游戏工具，之后可在启动台随游戏启动'
            : '源文件或安装目录不可用，暂时不能添加',
      icon: Wrench,
      disabled: !game.available || game.source === 'epic',
      onClick: () => onAddGameTool(game),
    },
    ...(game.manualSoftware
      ? [
          {
            label: '取消归为软件',
            description: '移回游戏分类，重新进入游戏签池',
            icon: Monitor,
            onClick: () => onSetSoftware(game, false),
          },
        ]
      : !game.isTool
        ? [
            {
              label: '归为软件',
              description: '移入软件分类，在软件库中查看和抽取',
              icon: Monitor,
              onClick: () => onSetSoftware(game, true),
            },
          ]
        : []),
    { type: 'separator' },
    {
      label: '打开所在位置',
      icon: FolderOpen,
      disabled: !game.available,
      onClick: () => onReveal(game),
    },
  ];

  if (game.source === 'custom') {
    menuItems.push(
      {
        label: '编辑信息',
        description: '名称、源文件或启动参数',
        icon: Pencil,
        onClick: () => onEditCustom(game),
      },
      {
        label: '移除游戏',
        description: '只移出游戏库，不会删除源文件',
        icon: Trash2,
        tone: 'danger',
        onClick: () => onRequestRemoveCustom(game),
      },
    );
  }

  return (
    <article className={cx('game-card', blocked && 'is-blocked', !game.available && 'is-missing')}>
      <div className="game-media">
        <GameArt game={game} variant="header" className="game-media-art" />
        <div className="game-badges">
          {blockInfo ? (
            <span className={cx('badge', blockInfo.type === 'temp' ? 'badge--temp' : 'badge--perm')}>
              {blockInfo.type === 'temp' ? '本轮屏蔽' : '永久屏蔽'}
            </span>
          ) : null}
          {game.isTool ? (
            <span className="badge badge--tool">
              {game.manualSoftware ? '已归为软件' : '软件'}
            </span>
          ) : null}
          {!game.available ? (
            <span className="badge badge--missing">
              {officialSource ? '未安装' : '文件丢失'}
            </span>
          ) : null}
        </div>
      </div>

      <div className="game-body">
        <div className="game-heading">
          <span
            className={cx(
              'source-pill',
              game.source === 'steam'
                ? 'source-pill--steam'
                : game.source === 'epic'
                  ? 'source-pill--epic'
                  : 'source-pill--custom',
            )}
          >
            {sourceLabel(game.source)}
          </span>
          <h3 title={game.name}>{game.name}</h3>
          <p className="game-meta" title={game.path || game.installDir || ''}>
            {metaParts.filter(Boolean).join(' · ')}
          </p>
        </div>

        <div className="game-actions">
          {blocked ? (
            <button
              className="button button--outline button--small"
              type="button"
              onClick={() => onRestore(game.id, game.name)}
            >
              <RotateCcw size={14} aria-hidden="true" />
              还原
            </button>
          ) : (
            <ActionMenu
              label="屏蔽"
              icon={EyeOff}
              items={menuItems}
              title="屏蔽或管理这款游戏"
              ariaLabel={`管理 ${game.name}`}
            />
          )}
          <div className="game-actions-end">
            <button
              className="icon-button icon-button--small game-info-button"
              type="button"
              title={`查看《${game.name}》的游戏详情`}
              aria-label={`查看 ${game.name} 的游戏详情`}
              onClick={() => onOpenGameDetails(game)}
            >
              <Info size={16} aria-hidden="true" />
            </button>
            {!game.available && officialSource ? (
              <button
                className="play-button play-button--install"
                type="button"
                title={`调用 ${game.source === 'steam' ? 'Steam' : 'Epic'} 官方安装《${game.name}》`}
                aria-label={`安装 ${game.name}`}
                onClick={() => onInstall(game)}
              >
                <Download size={15} aria-hidden="true" />
              </button>
            ) : (
              <button
                className="play-button"
                type="button"
                title={
                  !game.available
                    ? '当前无法启动：' + (missingLabel || '文件不可用')
                    : `打开《${game.name}》的启动台`
                }
                aria-label={`打开 ${game.name} 的启动台`}
                disabled={!game.available}
                onClick={() => onLaunch(game)}
              >
                <Play size={15} fill="currentColor" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}

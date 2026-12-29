import {
  AlertTriangle,
  Clock3,
  ExternalLink,
  Gift,
  LoaderCircle,
  MonitorPlay,
  RefreshCw,
  UsersRound,
} from 'lucide-react';
import { GameArt } from './GameArt.jsx';
import { cx, formatDateTime, formatTime } from '../lib/utils.js';

function epicAccountStatus(epic) {
  if (!epic.installed) return { label: '未安装启动器', tone: 'off' };
  if (epic.running) {
    if (epic.loggedIn && epic.account) return { label: '已登录', tone: 'online' };
    return { label: '未登录', tone: 'warn' };
  }
  if (epic.loggedIn && epic.account) return { label: '登录已缓存', tone: 'idle' };
  if (epic.account) return { label: '检测到账号', tone: 'idle' };
  return { label: '未检测到账号', tone: 'warn' };
}

function shortAccountId(accountId) {
  if (!accountId) return '';
  if (accountId.length <= 12) return accountId;
  return `${accountId.slice(0, 6)}…${accountId.slice(-6)}`;
}

function artGame(item) {
  return {
    id: `epic:${item.id}`,
    name: item.title,
    icon: null,
    art: {
      header: item.imageWide,
      hero: item.imageWide,
      capsule: item.imageTall,
    },
  };
}

function FreeGameCard({ item, installed, onOpenFreeGame }) {
  const hasLinks = Boolean(item.storeUrl || item.launcherUrl);
  const description = item.description && item.description.trim() !== item.title ? item.description : '';
  const windowLabel = item.upcoming
    ? `${formatTime(item.promoStart)} 开始免费`
    : `免费至 ${formatTime(item.promoEnd)}`;

  return (
    <article className={cx('epic-free-card', item.upcoming ? 'is-upcoming' : 'is-free')}>
      <div className="epic-free-media">
        <GameArt game={artGame(item)} variant="header" className="epic-free-art" />
        <div className="epic-free-badges">
          <span className={cx('badge', item.upcoming ? 'badge--upcoming' : 'badge--free')}>
            {item.upcoming ? '即将免费' : '限时免费'}
          </span>
          {item.originalPriceFormatted ? (
            <span className="badge badge--price">原价 {item.originalPriceFormatted}</span>
          ) : null}
        </div>
      </div>

      <div className="epic-free-body">
        <h3 title={item.title}>{item.title}</h3>
        {description ? <p className="epic-free-description">{description}</p> : null}

        <div className="epic-free-meta">
          <span>
            <Clock3 size={13} aria-hidden="true" />
            {windowLabel}
          </span>
          {item.seller ? <span>{item.seller}</span> : null}
        </div>

        <div className="epic-free-actions">
          {hasLinks ? (
            <>
              <button
                className="button button--primary button--small"
                type="button"
                onClick={() => onOpenFreeGame(item.id, 'browser')}
              >
                <ExternalLink size={14} aria-hidden="true" />
                浏览器详情
              </button>
              <button
                className="button button--outline button--small"
                type="button"
                disabled={!installed}
                title={installed ? '在 Epic Games Launcher 中打开详情页' : '未检测到 Epic Games Launcher'}
                onClick={() => onOpenFreeGame(item.id, 'launcher')}
              >
                <MonitorPlay size={15} aria-hidden="true" />
                Epic 启动器
              </button>
            </>
          ) : (
            <span className="epic-free-unpublished">商店详情页尚未公布，游戏开始免费后会出现跳转按钮。</span>
          )}
        </div>
      </div>
    </article>
  );
}

export function EpicView({
  state,
  refreshing,
  warning,
  onRefresh,
  onOpenAccount,
  onManageAccounts,
  onOpenFreeGame,
  onOpenFreeGamesPage,
}) {
  const epic = state.epic || {};
  const account = epic.account;
  const status = epicAccountStatus(epic);
  const freeGames = epic.freeGames || {};
  const freeNow = Array.isArray(freeGames.current) ? freeGames.current : [];
  const upcoming = Array.isArray(freeGames.upcoming) ? freeGames.upcoming : [];
  const fetchedAt = freeGames.fetchedAt;
  const hasItems = freeNow.length > 0 || upcoming.length > 0;
  const accountLabel = account?.displayName || (account?.accountId ? 'Epic 账号' : null);
  const accountDetail = account
    ? account.email || (account.accountId ? '账号信息来自本机登录缓存' : '已检测到 Epic 账号')
    : epic.installed
      ? '打开 Epic 启动器并登录后，这里会显示本机登录缓存中的账号信息。'
      : '仍然可以查看喜加一详情；安装并登录 Epic 启动器后会自动读取账号。';

  return (
    <div className="view epic-view">
      <div className="page-head">
        <div>
          <span className="eyebrow">EPIC FREEBIES</span>
          <h1>Epic 喜加一</h1>
          <p>
            自动获取 Epic 当前的免费游戏与即将免费的游戏详情，并可选择在浏览器或 Epic 启动器中打开详情页。
            账号信息来自本机 Epic Games Launcher 的登录缓存。
          </p>
        </div>
        <div className="page-actions">
          <button
            className="button button--outline button--small"
            type="button"
            onClick={onOpenFreeGamesPage}
          >
            <ExternalLink size={15} aria-hidden="true" />
            免费游戏页
          </button>
          <button
            className="button button--primary button--small"
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
          >
            <RefreshCw
              size={15}
              className={refreshing ? 'icon-spin' : undefined}
              aria-hidden="true"
            />
            {refreshing ? '更新中…' : '刷新数据'}
          </button>
        </div>
      </div>

      <section className={cx('epic-account-card', !epic.installed && 'is-missing')} aria-label="Epic 账号">
        <span className="epic-mark" aria-hidden="true">
          EPIC
        </span>

        <div className="epic-account-copy">
          <div className="epic-account-head">
            <span className="eyebrow">EPIC ACCOUNT</span>
            <span className={cx('status-pill', `status-pill--${status.tone}`)}>
              <i aria-hidden="true" />
              {status.label}
            </span>
          </div>
          <h2 title={accountLabel || undefined}>
            {accountLabel || (epic.installed ? '未检测到 Epic 账号' : '未安装 Epic 启动器')}
          </h2>
          <p>{accountDetail}</p>
          <div className="epic-account-meta">
            {epic.installed ? (
              <span>
                Epic Games Launcher{epic.version ? ` v${epic.version}` : ''}
                {epic.running ? ' · 运行中' : ' · 未运行'}
              </span>
            ) : null}
            {account?.cachedAtMs ? <span>登录缓存于 {formatTime(account.cachedAtMs)}</span> : null}
            {account?.accountId ? (
              <span title={account.accountId}>ID {shortAccountId(account.accountId)}</span>
            ) : null}
            <span>
              当前账号拥有 {epic.gamesCount ?? 0} 个 Epic 游戏 · 已检测安装 {epic.installedGamesCount ?? 0} 个
            </span>
          </div>
        </div>

        <div className="epic-account-actions">
          <button
            className="button button--outline button--small"
            type="button"
            onClick={() => onOpenAccount('browser')}
          >
            <ExternalLink size={14} aria-hidden="true" />
            浏览器打开账户
          </button>
          <button
            className="button button--outline button--small"
            type="button"
            onClick={onManageAccounts}
          >
            <UsersRound size={15} aria-hidden="true" />
            账号与切换
          </button>
          <button
            className="button button--primary button--small"
            type="button"
            disabled={!epic.installed}
            title={epic.installed ? '打开 Epic Games Launcher' : '未检测到 Epic Games Launcher，可打开账号面板下载'}
            onClick={() => onOpenAccount('launcher')}
          >
            <MonitorPlay size={15} aria-hidden="true" />
            打开 Epic 启动器
          </button>
        </div>
      </section>

      {warning ? (
        <div className="epic-warning" role="alert">
          <AlertTriangle size={16} aria-hidden="true" />
          <div>
            <strong>Epic 数据更新失败</strong>
            <span>
              {warning}
              {fetchedAt ? ' 当前仍显示上次成功获取的缓存。' : ' 请检查网络后重试。'}
            </span>
          </div>
        </div>
      ) : null}

      {hasItems ? (
        <div className="epic-sections">
          {freeNow.length > 0 ? (
            <section aria-label="正在免费的 Epic 游戏">
              <div className="epic-section-head">
                <div>
                  <span className="eyebrow eyebrow--accent">FREE NOW</span>
                  <h2>正在免费</h2>
                </div>
                <span className="epic-section-meta">
                  {fetchedAt ? `更新于 ${formatDateTime(fetchedAt)}` : '自动获取'}
                </span>
              </div>
              <div className="epic-free-grid">
                {freeNow.map((item) => (
                  <FreeGameCard
                    key={item.id}
                    item={item}
                    installed={Boolean(epic.installed)}
                    onOpenFreeGame={onOpenFreeGame}
                  />
                ))}
              </div>
            </section>
          ) : null}

          {upcoming.length > 0 ? (
            <section aria-label="即将免费的 Epic 游戏">
              <div className="epic-section-head">
                <div>
                  <span className="eyebrow">UP NEXT</span>
                  <h2>即将免费</h2>
                </div>
              </div>
              <div className="epic-free-grid">
                {upcoming.map((item) => (
                  <FreeGameCard
                    key={item.id}
                    item={item}
                    installed={Boolean(epic.installed)}
                    onOpenFreeGame={onOpenFreeGame}
                  />
                ))}
              </div>
            </section>
          ) : null}
        </div>
      ) : refreshing ? (
        <div className="epic-empty">
          <span className="empty-icon">
            <LoaderCircle className="icon-spin" size={26} aria-hidden="true" />
          </span>
          <h2>正在获取 Epic 喜加一</h2>
          <p>正在读取 Epic 的免费游戏信息，稍等一下。</p>
        </div>
      ) : (
        <div className="epic-empty">
          <span className="empty-icon">
            <Gift size={26} aria-hidden="true" />
          </span>
          <h2>{fetchedAt ? '当前没有正在免费的喜加一' : '还没有获取到 Epic 喜加一'}</h2>
          <p>
            {fetchedAt
              ? 'Epic 目前没有正在免费或即将免费的游戏。稍后刷新再看看。'
              : '点击刷新，从 Epic 公共促销接口获取当前的免费游戏与即将免费的游戏详情。'}
          </p>
          <div className="empty-actions">
            <button
              className="button button--primary button--small"
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
            >
              <RefreshCw
                size={15}
                className={refreshing ? 'icon-spin' : undefined}
                aria-hidden="true"
              />
              {refreshing ? '正在获取…' : '获取喜加一'}
            </button>
          </div>
        </div>
      )}

      <p className="epic-footnote">
        免费游戏详情由 Epic 公共促销接口自动获取；实际领取需要在商店或 Epic 启动器中登录 Epic 账号完成。
      </p>
    </div>
  );
}

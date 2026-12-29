import { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  ChevronRight,
  Dices,
  EyeOff,
  Gift,
  LayoutGrid,
  RefreshCw,
  RotateCcw,
  Settings2,
  Wrench,
} from 'lucide-react';
import { cx, formatClock, initialsOf } from '../lib/utils.js';

const NAV_ITEMS = [
  { id: 'draw', label: '抽签大厅', icon: Dices, countKey: 'eligible' },
  { id: 'library', label: '游戏库', icon: LayoutGrid, countKey: 'library' },
  { id: 'tools', label: '游戏工具', icon: Wrench, countKey: 'tools' },
  { id: 'epic', label: 'Epic 喜加一', icon: Gift, countKey: 'epic', hideZero: true },
  { id: 'blocks', label: '屏蔽与还原', icon: EyeOff, countKey: 'blocked', hideZero: true },
  { id: 'settings', label: '设置', icon: Settings2 },
];

function steamStatus(steam) {
  if (!steam?.installed) return { label: '未安装', tone: 'off' };
  if (steam.running && steam.account) return { label: '已登录', tone: 'online' };
  if (steam.running) return { label: '未登录', tone: 'warn' };
  if (steam.account) return { label: '未运行', tone: 'idle' };
  return { label: '未登录', tone: 'warn' };
}

function ActiveSessionChip({ session, onOpen }) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!session) return undefined;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [session?.id, session?.startedAt]);

  if (!session) return null;
  const elapsed = Math.max(0, Math.floor((now - Date.parse(session.startedAt)) / 1000));

  return (
    <button
      className="active-session-chip"
      type="button"
      title="打开正在进行中的启动台"
      onClick={onOpen}
    >
      <span className="active-session-dot" aria-hidden="true" />
      <span className="active-session-copy">
        <span className="active-session-label">游戏进行中</span>
        <span className="active-session-name" title={session.gameName}>
          {session.gameName}
        </span>
      </span>
      <span className="active-session-time">{formatClock(elapsed)}</span>
    </button>
  );
}

export function Sidebar({
  view,
  state,
  onNavigate,
  disabled,
  onRefreshSteam,
  steamRefreshing,
  onOpenSteam,
  onOpenSteamAccount,
  onOpenActiveSession,
}) {
  const steam = state.steam;
  const status = steamStatus(steam);
  const account = steam.account;

  const countFor = (countKey) => {
    if (countKey === 'eligible') return state.counts.eligible;
    if (countKey === 'library') return state.library.games.length;
    if (countKey === 'tools') return state.tools?.length || 0;
    if (countKey === 'epic') return state.epic?.freeGames?.current?.length || 0;
    return state.counts.blocked;
  };

  return (
    <aside className="sidebar" aria-label="主导航">
      <p className="nav-caption">工作台</p>
      <nav className="nav-list">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const count = item.countKey ? countFor(item.countKey) : null;
          const active = view === item.id;
          const showCount = Boolean(item.countKey) && !(item.hideZero && count === 0);
          return (
            <button
              key={item.id}
              className={cx('nav-item', active && 'is-active')}
              type="button"
              aria-current={active ? 'page' : undefined}
              disabled={disabled}
              onClick={() => onNavigate(item.id)}
            >
              <Icon size={18} aria-hidden="true" />
              <span>{item.label}</span>
              {showCount ? (
                <span
                  className={cx(
                    'nav-badge',
                    item.countKey === 'blocks' && 'nav-badge--alert',
                    item.countKey === 'epic' && 'nav-badge--free',
                  )}
                >
                  {count}
                </span>
              ) : null}
            </button>
          );
        })}
      </nav>

      {state.activeSession ? (
        <ActiveSessionChip session={state.activeSession} onOpen={onOpenActiveSession} />
      ) : null}

      <div className="sidebar-spacer" />

      <section className={cx('steam-card', `steam-card--${status.tone}`)} aria-label="Steam 状态">
        <div className="steam-card-top">
          <span className="steam-word">
            <span className="steam-glyph" aria-hidden="true" />
            STEAM
          </span>
          <span className="steam-top-actions">
            <span className={cx('status-pill', `status-pill--${status.tone}`)}>
              <i aria-hidden="true" />
              {status.label}
            </span>
            <button
              className="icon-button icon-button--small"
              type="button"
              title="刷新 Steam 状态"
              aria-label="刷新 Steam 状态"
              onClick={onRefreshSteam}
              disabled={steamRefreshing}
            >
              <RefreshCw
                size={13}
                className={steamRefreshing ? 'icon-spin' : undefined}
                aria-hidden="true"
              />
            </button>
          </span>
        </div>

        {steam.installed ? (
          <>
            <button
              className="steam-account steam-account--button"
              type="button"
              title="查看 Steam 账户详情"
              aria-label="查看 Steam 账户详情"
              onClick={onOpenSteamAccount}
            >
              {account?.avatar ? (
                <img className="steam-avatar" src={account.avatar} alt="" draggable={false} />
              ) : (
                <span className="steam-avatar steam-avatar--fallback">
                  {account ? initialsOf(account.personaName) : '?'}
                </span>
              )}
              <span className="steam-account-copy">
                <span className="steam-account-name">
                  {account ? account.personaName : steam.running ? '等待登录' : '未检测到账号'}
                </span>
                <span className="steam-account-sub">
                  {account
                    ? steam.running
                      ? 'Steam 正在运行'
                      : '上次登录的账号'
                    : steam.running
                      ? '请先在 Steam 客户端登录'
                      : '打开 Steam 后可自动识别'}
                </span>
              </span>
              <ChevronRight className="steam-account-chevron" size={15} aria-hidden="true" />
            </button>

            {!steam.running ? (
              <button className="steam-open" type="button" onClick={onOpenSteam}>
                打开 Steam
                <ArrowUpRight size={14} aria-hidden="true" />
              </button>
            ) : null}
          </>
        ) : (
          <div className="steam-missing">
            <p>没有找到本机 Steam</p>
            <span>仍然可以添加自定义游戏</span>
            <button
              className="steam-open"
              type="button"
              onClick={onOpenSteamAccount}
            >
              官方下载 Steam
              <ArrowUpRight size={14} aria-hidden="true" />
            </button>
          </div>
        )}

        <p className="steam-footnote">
          <RotateCcw size={11} aria-hidden="true" />
          自动读取本机登录配置与游戏库
        </p>
      </section>

      <p className="sidebar-note">抽签记录与屏蔽列表只保存在这台电脑</p>
    </aside>
  );
}

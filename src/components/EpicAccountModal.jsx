import { useState } from 'react';
import {
  Download,
  ExternalLink,
  Gamepad2,
  LoaderCircle,
  MonitorPlay,
  RefreshCw,
  ShieldCheck,
  UserRound,
  UsersRound,
  X,
} from 'lucide-react';
import { Modal } from './Modal.jsx';
import { cx, formatTime, initialsOf } from '../lib/utils.js';

function shortId(value) {
  if (!value) return '';
  return value.length > 16 ? `${value.slice(0, 8)}…${value.slice(-8)}` : value;
}

function accountTone(epic) {
  if (!epic?.installed) return { label: '未安装启动器', tone: 'off' };
  if (epic.running && epic.loggedIn && epic.account) return { label: '已登录', tone: 'online' };
  if (epic.running) return { label: '未登录', tone: 'warn' };
  if (epic.loggedIn && epic.account) return { label: '登录已缓存', tone: 'idle' };
  if (epic.account) return { label: '检测到账号', tone: 'idle' };
  return { label: '未检测到账号', tone: 'warn' };
}

export function EpicAccountModal({
  epic,
  hasActiveSession,
  onClose,
  onSaveCurrent,
  onSwitchAccount,
  onOpenAccount,
}) {
  const account = epic?.account || null;
  const accounts = Array.isArray(epic?.accounts) ? epic.accounts : [];
  const currentRow = accounts.find((item) => item.current) || null;
  const status = accountTone(epic || {});
  const [saving, setSaving] = useState(false);
  const [switching, setSwitching] = useState(null);
  const [error, setError] = useState('');

  async function handleSave() {
    if (saving) return;
    setError('');
    setSaving(true);
    try {
      const result = await onSaveCurrent();
      if (result && result.ok === false) throw new Error(result.error || '保存 Epic 账号失败');
    } catch (caught) {
      setError(caught?.message || '保存 Epic 账号失败');
    } finally {
      setSaving(false);
    }
  }

  async function handleSwitch(item) {
    if (switching || item.current) return;
    setError('');
    setSwitching(item.key);
    try {
      const result = await onSwitchAccount(item.key);
      if (result && result.ok === false) throw new Error(result.error || 'Epic 账号切换失败');
    } catch (caught) {
      setError(caught?.message || 'Epic 账号切换失败');
    } finally {
      setSwitching(null);
    }
  }

  return (
    <Modal open onClose={onClose} className="modal--account" labelledBy="epic-account-title">
      <div className="modal-card account-modal-card epic-account-modal">
        <div className="modal-head account-modal-head">
          <span className="modal-head-icon" aria-hidden="true">
            <UserRound size={20} />
          </span>
          <div className="modal-head-copy">
            <h2 id="epic-account-title">Epic 账号与拥有游戏</h2>
            <p>账号会话只保存在本机；切换时 Epic 启动器会被关闭并重新启动。</p>
          </div>
          <button className="icon-button modal-close" type="button" aria-label="关闭" onClick={onClose}>
            <X size={17} aria-hidden="true" />
          </button>
        </div>

        <div className="account-profile">
          <span className="account-avatar account-avatar--fallback account-avatar--epic">
            {account ? initialsOf(account.displayName || account.email) : 'EPIC'}
          </span>
          <div className="account-profile-copy">
            <div className="account-name-row">
              <h3>{account?.displayName || (epic?.installed ? '未检测到 Epic 账号' : '未安装 Epic 启动器')}</h3>
              <span className={cx('status-pill', `status-pill--${status.tone}`)}>
                <i aria-hidden="true" />
                {status.label}
              </span>
            </div>
            <p>
              {epic?.installed
                ? `Epic Games Launcher${epic.version ? ` v${epic.version}` : ''}`
                : 'Epic Games Launcher 未安装'}
              {epic?.running ? ' · 运行中' : ' · 未运行'}
            </p>
          </div>
        </div>

        {account ? (
          <dl className="detail-grid">
            <div>
              <dt>Epic 显示名</dt>
              <dd title={account.displayName || ''}>{account.displayName || '未知'}</dd>
            </div>
            <div>
              <dt>邮箱</dt>
              <dd title={account.email || ''}>{account.email || '未知'}</dd>
            </div>
            <div>
              <dt>账号 ID</dt>
              <dd className="is-mono" title={account.accountId || ''}>
                {account.accountId ? shortId(account.accountId) : '未知'}
              </dd>
            </div>
            <div>
              <dt>登录缓存时间</dt>
              <dd>{account.cachedAtMs ? formatTime(account.cachedAtMs) : '未知'}</dd>
            </div>
            <div>
              <dt>已拥有游戏</dt>
              <dd>{epic?.gamesCount ?? 0} 个</dd>
            </div>
            <div>
              <dt>已检测到安装</dt>
              <dd>{epic?.installedGamesCount ?? 0} 个</dd>
            </div>
          </dl>
        ) : (
          <div className="account-empty account-empty--compact">
            <span className="account-empty-icon" aria-hidden="true">
              <Gamepad2 size={22} />
            </span>
            <h3>还没有检测到 Epic 账号</h3>
            <p>打开 Epic Games Launcher 并登录后，PlayPick 会读取登录缓存中的账号信息。</p>
          </div>
        )}

        <section className="account-section" aria-label="切换 Epic 账号">
          <div className="account-section-head">
            <div>
              <span className="eyebrow">SAVED SESSIONS</span>
              <h3>
                <UsersRound size={16} aria-hidden="true" />
                已保存的 Epic 账号
              </h3>
            </div>
            <span className="account-section-meta">{accounts.length} 个</span>
          </div>

          {accounts.length > 0 ? (
            <div className="account-switch-list">
              {accounts.map((item) => (
                <div
                  key={item.key}
                  className={cx('account-switch-row', item.current && 'is-current')}
                >
                  <span className="account-switch-avatar account-avatar--fallback account-avatar--epic">
                    {initialsOf(item.displayName || item.email)}
                  </span>
                  <span className="account-switch-copy">
                    <strong title={item.displayName}>{item.displayName || 'Epic 账号'}</strong>
                    <span title={item.email}>
                      {item.email || '无邮箱信息'}
                      {item.hasLibrary ? ` · ${item.libraryCount || 0} 个游戏` : ''}
                    </span>
                  </span>
                  {item.current ? (
                    <span className="badge badge--live">当前</span>
                  ) : (
                    <button
                      className="button button--outline button--small"
                      type="button"
                      disabled={
                        Boolean(switching) ||
                        (!item.hasCredential && !item.hasSealedSession) ||
                        hasActiveSession
                      }
                      title={
                        hasActiveSession
                          ? '正在计时游戏，请先结束本次计时再切换'
                          : item.hasCredential || item.hasSealedSession
                            ? '关闭并重新启动 Epic 启动器后切换到该账号'
                            : '这个已保存账号缺少登录会话凭据，请先用它登录 Epic 后重新保存'
                      }
                      onClick={() => handleSwitch(item)}
                    >
                      {switching === item.key ? (
                        <LoaderCircle className="icon-spin" size={13} aria-hidden="true" />
                      ) : (
                        <RefreshCw size={13} aria-hidden="true" />
                      )}
                      切换
                    </button>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="account-section-empty">还没有保存的 Epic 账号会话。</p>
          )}

          <div className="epic-account-save-row">
            <button
              className="button button--outline button--small"
              type="button"
              disabled={saving || !epic?.installed || !account}
              onClick={handleSave}
            >
              {saving ? (
                <LoaderCircle className="icon-spin" size={13} aria-hidden="true" />
              ) : (
                <ShieldCheck size={14} aria-hidden="true" />
              )}
              {saving ? '正在保存…' : '保存 / 更新当前账号会话'}
            </button>
            <span className="account-section-meta">
              {account?.savedAccountKey
                ? currentRow?.hasCredential || currentRow?.hasSealedSession
                  ? '当前账号已保存'
                  : '当前账号缺少登录凭据，请重新保存'
                : '当前账号尚未保存'}
            </span>
          </div>

          <p className="account-section-note">
            切换到新账号前，请先在 Epic 启动器中退出登录并用目标账号登录一次；回到这里点击“保存 / 更新当前账号会话”。
            Epic 官方不支持多账号同时在线，PlayPick 会保存每个账号的登录会话，在本机进行切换。
          </p>
        </section>

        {error ? (
          <p className="account-error" role="alert">
            {error}
          </p>
        ) : null}

        <div className="account-actions">
          <button
            className="button button--outline button--small"
            type="button"
            onClick={() => onOpenAccount('browser')}
          >
            <ExternalLink size={14} aria-hidden="true" />
            浏览器打开 Epic 账户
          </button>
          <button
            className="button button--outline button--small"
            type="button"
            disabled={!epic?.installed}
            onClick={() => onOpenAccount('launcher')}
          >
            <MonitorPlay size={15} aria-hidden="true" />
            打开 Epic 启动器
          </button>
          <button
            className="button button--ghost button--small"
            type="button"
            onClick={() => onOpenAccount('download')}
          >
            <Download size={14} aria-hidden="true" />
            官方下载 Epic 客户端
          </button>
        </div>

        <p className="account-note">
          <ShieldCheck size={14} aria-hidden="true" />
          Epic 登录会话（auth 文件与 Windows 凭据副本）只保存在本机 PlayPick 数据目录，不会上传到任何服务器；PlayPick 不保存密码。
        </p>
      </div>
    </Modal>
  );
}

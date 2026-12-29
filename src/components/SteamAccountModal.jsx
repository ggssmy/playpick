import { useState } from 'react';
import {
  Download,
  ExternalLink,
  Gamepad2,
  Globe,
  KeyRound,
  LoaderCircle,
  MonitorPlay,
  RefreshCw,
  ShieldCheck,
  UserRound,
  UsersRound,
  X,
} from 'lucide-react';
import { Modal } from './Modal.jsx';
import { cx, formatTime, initialsOf, steamId3 } from '../lib/utils.js';

function accountTone(steam) {
  if (!steam.installed) return { label: '未安装 Steam', tone: 'off' };
  if (steam.running && steam.account) return { label: '已登录', tone: 'online' };
  if (steam.running) return { label: '未登录', tone: 'warn' };
  if (steam.account) return { label: '上次登录的账号', tone: 'idle' };
  return { label: '未登录', tone: 'warn' };
}

function ownershipLabel(ownership) {
  if (!ownership) return '读取中';
  if (ownership.source === 'api') return 'Steam Web API · 完整拥有列表';
  if (ownership.source === 'local-cache') return '本机 Steam 缓存 · 可能不完整';
  return '仅本机已安装游戏';
}

export function SteamAccountModal({
  steam,
  apiKeySet,
  hasActiveSession,
  onClose,
  onOpenTarget,
  onOpenSteam,
  onSwitchAccount,
  onSaveApiKey,
}) {
  const account = steam?.account || null;
  const accounts = Array.isArray(steam?.accounts) ? steam.accounts : [];
  const status = accountTone(steam || {});
  const ownership = steam?.ownership || null;
  const id3 = account?.steamId ? steamId3(account.steamId) : '';
  const [switching, setSwitching] = useState(null);
  const [savingKey, setSavingKey] = useState(false);
  const [apiKey, setApiKey] = useState('');
  const [error, setError] = useState('');

  const rows = account
    ? [
        { label: '登录账号', value: account.accountName || '未知', mono: true },
        { label: 'Steam 昵称', value: account.personaName || '未知' },
        { label: 'SteamID64', value: account.steamId, mono: true },
        { label: 'SteamID3', value: id3 ? `[U:1:${id3}]` : '未知', mono: true },
        {
          label: '最近登录',
          value: account.timestampMs ? formatTime(account.timestampMs) : '未知',
        },
        { label: '自动登录', value: account.autoLogin ? '已开启' : '未开启' },
      ]
    : [];

  async function handleSwitch(target) {
    if (switching || target.current) return;
    setError('');
    setSwitching(target.accountName);
    try {
      const result = await onSwitchAccount(target.accountName);
      if (result && result.ok === false) throw new Error(result.error || 'Steam 账号切换失败');
    } catch (caught) {
      setError(caught?.message || 'Steam 账号切换失败');
    } finally {
      setSwitching(null);
    }
  }

  async function handleSaveApiKey(clear = false) {
    if (savingKey) return;
    const key = clear ? '' : apiKey.trim();
    if (!clear && !key) return;
    setError('');
    setSavingKey(true);
    try {
      const result = await onSaveApiKey(key);
      if (result && result.ok === false) throw new Error(result.error || '保存 API Key 失败');
      if (!clear) setApiKey('');
    } catch (caught) {
      setError(caught?.message || '保存 API Key 失败');
    } finally {
      setSavingKey(false);
    }
  }

  return (
    <Modal open onClose={onClose} className="modal--account" labelledBy="steam-account-title">
      <div className="modal-card account-modal-card">
        <div className="modal-head account-modal-head">
          <span className="modal-head-icon" aria-hidden="true">
            <UserRound size={20} />
          </span>
          <div className="modal-head-copy">
            <h2 id="steam-account-title">Steam 账号与拥有游戏</h2>
            <p>账号和拥有列表来自本机；切换账号时会关闭并重启 Steam。</p>
          </div>
          <button className="icon-button modal-close" type="button" aria-label="关闭" onClick={onClose}>
            <X size={17} aria-hidden="true" />
          </button>
        </div>

        {account ? (
          <>
            <div className="account-profile">
              {account.avatar ? (
                <img className="account-avatar" src={account.avatar} alt="" draggable={false} />
              ) : (
                <span className="account-avatar account-avatar--fallback">
                  {initialsOf(account.personaName)}
                </span>
              )}
              <div className="account-profile-copy">
                <div className="account-name-row">
                  <h3>{account.personaName || '未命名账号'}</h3>
                  <span className={cx('status-pill', `status-pill--${status.tone}`)}>
                    <i aria-hidden="true" />
                    {status.label}
                  </span>
                </div>
                <p>
                  {steam.installed ? 'Steam 客户端已安装' : '未检测到 Steam 客户端'}
                  {steam.running ? ' · 正在运行' : ' · 当前未运行'}
                  {steam.runningAppId ? ' · 有游戏运行中' : ''}
                </p>
              </div>
            </div>

            <dl className="detail-grid">
              {rows.map((row) => (
                <div key={row.label}>
                  <dt>{row.label}</dt>
                  <dd className={row.mono ? 'is-mono' : undefined} title={String(row.value)}>
                    {row.value}
                  </dd>
                </div>
              ))}
            </dl>
          </>
        ) : null}

        <section className="account-section" aria-label="切换 Steam 账号">
          <div className="account-section-head">
            <div>
              <span className="eyebrow">REMEMBERED ACCOUNTS</span>
              <h3>
                <UsersRound size={16} aria-hidden="true" />
                已记住的 Steam 账号
              </h3>
            </div>
            <span className="account-section-meta">{accounts.length} 个</span>
          </div>

          {accounts.length > 0 ? (
            <div className="account-switch-list">
              {accounts.map((item) => {
                const isCurrent = Boolean(account && account.steamId === item.steamId);
                const disabled =
                  isCurrent ||
                  Boolean(switching) ||
                  !steam.installed ||
                  Boolean(steam.runningAppId) ||
                  hasActiveSession;
                let reason = '切换后 Steam 会重启；若账号没有记住登录，Steam 可能要求重新登录';
                if (isCurrent) reason = '当前正在使用这个账号';
                else if (hasActiveSession) reason = '正在计时游戏，请先结束本次计时再切换';
                else if (steam.runningAppId) reason = 'Steam 正在运行游戏，请退出游戏后再切换';

                return (
                  <div
                    key={item.steamId}
                    className={cx('account-switch-row', isCurrent && 'is-current')}
                  >
                    {item.avatar ? (
                      <img className="account-switch-avatar" src={item.avatar} alt="" draggable={false} />
                    ) : (
                      <span className="account-switch-avatar account-avatar--fallback">
                        {initialsOf(item.personaName)}
                      </span>
                    )}
                    <span className="account-switch-copy">
                      <strong title={item.personaName}>{item.personaName || item.accountName}</strong>
                      <span title={item.accountName}>{item.accountName}</span>
                    </span>
                    {isCurrent ? (
                      <span className="badge badge--live">当前</span>
                    ) : (
                      <button
                        className="button button--outline button--small"
                        type="button"
                        disabled={disabled}
                        title={reason}
                        onClick={() => handleSwitch(item)}
                      >
                        {switching === item.accountName ? (
                          <LoaderCircle className="icon-spin" size={13} aria-hidden="true" />
                        ) : (
                          <RefreshCw size={13} aria-hidden="true" />
                        )}
                        切换
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="account-section-empty">还没有检测到 Steam 账号。</p>
          )}

          <p className="account-section-note">
            要新增可切换账号，请先在 Steam 客户端登录一次并记住登录状态；PlayPick 只读取本机 Steam 配置，不保存密码。
          </p>
        </section>

        <section className="account-section" aria-label="Steam 拥有游戏数据">
          <div className="account-section-head">
            <div>
              <span className="eyebrow">OWNED GAMES</span>
              <h3>
                <KeyRound size={16} aria-hidden="true" />
                当前账号的拥有游戏
              </h3>
            </div>
            <span className="badge badge--tool">{ownershipLabel(ownership)}</span>
          </div>
          <div className="account-ownership-meta">
            <span>
              {ownership && Number.isFinite(ownership.count)
                ? `${ownership.count} 个条目`
                : '尚未读取'}
              {ownership?.fetchedAt ? ` · 更新于 ${formatTime(Date.parse(ownership.fetchedAt))}` : ''}
            </span>
            {ownership?.error ? <em>{ownership.error}</em> : null}
          </div>

          <div className="api-key-row">
            <label htmlFor="steam-api-key" className="sr-only">
              Steam Web API Key
            </label>
            <input
              id="steam-api-key"
              className="input api-key-input"
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={apiKey}
              placeholder={apiKeySet ? '已保存。输入新的 Key 可替换' : '填写 Steam Web API Key（可选）'}
              onChange={(event) => setApiKey(event.target.value)}
              disabled={savingKey}
            />
            <button
              className="button button--primary button--small"
              type="button"
              disabled={savingKey || !apiKey.trim()}
              onClick={() => handleSaveApiKey(false)}
            >
              {savingKey ? (
                <LoaderCircle className="icon-spin" size={13} aria-hidden="true" />
              ) : (
                <KeyRound size={13} aria-hidden="true" />
              )}
              {apiKeySet ? '更新 Key' : '保存 Key'}
            </button>
            {apiKeySet ? (
              <button
                className="button button--ghost button--small"
                type="button"
                disabled={savingKey}
                onClick={() => handleSaveApiKey(true)}
              >
                清除
              </button>
            ) : null}
          </div>

          <p className="account-section-note">
            API Key 只保存在本机，用于通过 Steam 官方接口读取当前账号的完整拥有列表；不填时使用本机缓存，可能缺少从未安装或游玩的游戏。
            <button
              className="inline-link"
              type="button"
              onClick={() => onOpenTarget('browser-apikey')}
            >
              获取 API Key
              <ExternalLink size={11} aria-hidden="true" />
            </button>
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
            onClick={() => onOpenTarget('browser-profile')}
            disabled={!account}
          >
            <ExternalLink size={14} aria-hidden="true" />
            浏览器打开资料
          </button>
          <button
            className="button button--outline button--small"
            type="button"
            disabled={!steam.installed || !account}
            title={steam.installed ? '在 Steam 客户端中打开资料页' : '未检测到 Steam'}
            onClick={() => onOpenTarget('steam-profile')}
          >
            <MonitorPlay size={15} aria-hidden="true" />
            Steam 客户端打开资料
          </button>
          <button
            className="button button--ghost button--small"
            type="button"
            onClick={() => onOpenTarget('browser-account')}
          >
            <Globe size={14} aria-hidden="true" />
            浏览器打开账户明细
          </button>
        </div>

        <div className="account-download-row">
          <button
            className="button button--ghost button--small"
            type="button"
            onClick={() => onOpenTarget('browser-download')}
          >
            <Download size={14} aria-hidden="true" />
            官方下载 Steam 客户端
          </button>
        </div>

        {account ? (
          <p className="account-note">
            <ShieldCheck size={14} aria-hidden="true" />
            资料页与账户明细会交给浏览器或 Steam 客户端打开，PlayPick 不保存 Steam 密码。
          </p>
        ) : (
          <div className="account-empty">
            <span className="account-empty-icon" aria-hidden="true">
              <Gamepad2 size={22} />
            </span>
            <h3>还没有检测到已登录的 Steam 账号</h3>
            <p>打开 Steam 并登录后，PlayPick 会自动读取登录配置。</p>
            <div className="empty-actions">
              {!steam?.running ? (
                <button className="button button--primary button--small" type="button" onClick={onOpenSteam}>
                  <MonitorPlay size={15} aria-hidden="true" />
                  打开 Steam
                </button>
              ) : null}
              <button
                className="button button--outline button--small"
                type="button"
                onClick={() => onOpenTarget('browser-account')}
              >
                <ExternalLink size={14} aria-hidden="true" />
                浏览器打开账户明细
              </button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

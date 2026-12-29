import { useState } from 'react';
import {
  Check,
  FolderOpen,
  HardDrive,
  Image as ImageIcon,
  LoaderCircle,
  Monitor,
  Palette,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { THEME_OPTIONS } from './ThemeSwitcher.jsx';
import { cx, formatSize } from '../lib/utils.js';

function SettingsSwitch({ checked, onChange, label, description, disabled = false }) {
  return (
    <div className="settings-switch-row">
      <span className="settings-switch-copy">
        <strong>{label}</strong>
        {description ? <span>{description}</span> : null}
      </span>
      <button
        className="settings-switch-button"
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
      >
        <span className={cx('switch', checked && 'is-on')} aria-hidden="true">
          <span />
        </span>
      </button>
    </div>
  );
}

export function SettingsView({
  state,
  onThemeChange,
  onUpdateSettings,
  onPickWallpaper,
  onClearWallpaper,
  onCleanMemory,
  onOpenDataDir,
}) {
  const settings = state.settings || {};
  const runtime = state.runtime || {};
  const theme = settings.theme || 'aurora';
  const activeTheme = THEME_OPTIONS.find((option) => option.id === theme) || THEME_OPTIONS[1];
  const themeAccent = activeTheme?.accent || '#67e8f9';
  const accentColor = settings.accentColor || '';
  const wallpaperUrl = settings.wallpaperUrl || null;
  const wallpaperOpacity = Number(settings.wallpaperOpacity) || 0.38;
  const wallpaperBlur = Number(settings.wallpaperBlur) || 0;

  const hardwareDesired = settings.hardwareAcceleration !== false;
  const hardwareActive = runtime.hardwareAccelerationActive;
  const hardwareDifference =
    typeof hardwareActive === 'boolean' && hardwareActive !== hardwareDesired;
  const promptMemory = settings.memoryCleanupPrompt !== false;

  const [cleaning, setCleaning] = useState(false);
  const [memoryResult, setMemoryResult] = useState(null);
  const [wallpaperBusy, setWallpaperBusy] = useState(false);

  async function handleCleanMemory() {
    if (cleaning) return;
    setCleaning(true);
    try {
      const result = await onCleanMemory();
      if (result && result.ok !== false) setMemoryResult(result);
    } finally {
      setCleaning(false);
    }
  }

  async function handlePickWallpaper() {
    if (wallpaperBusy) return;
    setWallpaperBusy(true);
    try {
      await onPickWallpaper();
    } finally {
      setWallpaperBusy(false);
    }
  }

  async function handleClearWallpaper() {
    if (wallpaperBusy) return;
    setWallpaperBusy(true);
    try {
      await onClearWallpaper();
    } finally {
      setWallpaperBusy(false);
    }
  }

  return (
    <div className="view settings-view">
      <div className="page-head">
        <div>
          <span className="eyebrow">SETTINGS</span>
          <h1>设置</h1>
          <p>
            调整界面主题、主色调、自定义壁纸和性能选项。所有设置只保存在这台电脑，并会在下次启动时继续生效。
          </p>
        </div>
      </div>

      <div className="settings-grid">
        <section className="settings-card settings-card--appearance" aria-labelledby="settings-appearance">
          <div className="settings-card-head">
            <span className="settings-card-icon" aria-hidden="true">
              <Palette size={18} />
            </span>
            <div>
              <h2 id="settings-appearance">外观</h2>
              <p>主题、强调色和自定义壁纸。</p>
            </div>
          </div>

          <div className="settings-block">
            <div className="settings-block-head">
              <h3>主题</h3>
              <span>切换后会立即保存</span>
            </div>
            <div className="settings-theme-grid" role="group" aria-label="选择主题">
              {THEME_OPTIONS.map((option) => {
                const active = option.id === theme;
                return (
                  <button
                    key={option.id}
                    className={cx('settings-theme-option', active && 'is-active')}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      if (!active) onThemeChange(option.id);
                    }}
                  >
                    <span className="settings-theme-preview" style={{ background: option.swatch }}>
                      {active ? (
                        <span className="settings-theme-check" aria-hidden="true">
                          <Check size={14} strokeWidth={3.2} />
                        </span>
                      ) : null}
                    </span>
                    <span className="settings-theme-name">
                      {option.label}
                      <small>{option.id}</small>
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="settings-accent-row">
              <div>
                <strong>自定义主色调</strong>
                <span>覆盖当前主题的按钮和高亮颜色；留空则跟随主题。</span>
              </div>
              <div className="settings-accent-controls">
                <label className="settings-color-picker" title="选择主色调">
                  <input
                    type="color"
                    aria-label="自定义主色调"
                    value={accentColor || themeAccent}
                    onChange={(event) => onUpdateSettings({ accentColor: event.target.value })}
                  />
                  <span style={{ background: accentColor || themeAccent }} />
                </label>
                <button
                  className="button button--outline button--small"
                  type="button"
                  disabled={!accentColor}
                  onClick={() => onUpdateSettings({ accentColor: '' })}
                >
                  <RotateCcw size={14} aria-hidden="true" />
                  恢复主题色
                </button>
              </div>
            </div>
          </div>

          <div className="settings-block">
            <div className="settings-block-head">
              <h3>自定义壁纸</h3>
              <span>{wallpaperUrl ? settings.wallpaperName || '已应用' : '未设置'}</span>
            </div>
            <div
              className={cx('settings-wallpaper-preview', !wallpaperUrl && 'is-empty')}
              style={wallpaperUrl ? { backgroundImage: `url("${wallpaperUrl}")` } : undefined}
            >
              {!wallpaperUrl ? (
                <>
                  <ImageIcon size={24} aria-hidden="true" />
                  <span>选择一张图片作为应用背景</span>
                  <small>支持 JPG、PNG、WEBP、BMP、GIF，文件会复制到应用数据目录</small>
                </>
              ) : (
                <span className="settings-wallpaper-label">
                  <ImageIcon size={14} aria-hidden="true" />
                  {settings.wallpaperName || '自定义壁纸'}
                </span>
              )}
            </div>
            <div className="settings-wallpaper-actions">
              <button
                className="button button--primary button--small"
                type="button"
                disabled={wallpaperBusy}
                onClick={handlePickWallpaper}
              >
                {wallpaperBusy ? (
                  <LoaderCircle className="icon-spin" size={15} aria-hidden="true" />
                ) : (
                  <ImageIcon size={15} aria-hidden="true" />
                )}
                {wallpaperUrl ? '更换壁纸' : '选择壁纸'}
              </button>
              {wallpaperUrl ? (
                <button
                  className="button button--outline button--small"
                  type="button"
                  disabled={wallpaperBusy}
                  onClick={handleClearWallpaper}
                >
                  移除壁纸
                </button>
              ) : null}
            </div>
            <div className={cx('settings-sliders', !wallpaperUrl && 'is-disabled')}>
              <label className="settings-slider">
                <span>
                  壁纸透明度 <strong>{Math.round(wallpaperOpacity * 100)}%</strong>
                </span>
                <input
                  type="range"
                  min="5"
                  max="95"
                  step="1"
                  value={Math.round(wallpaperOpacity * 100)}
                  disabled={!wallpaperUrl}
                  onChange={(event) =>
                    onUpdateSettings({ wallpaperOpacity: Number(event.target.value) / 100 })
                  }
                />
              </label>
              <label className="settings-slider">
                <span>
                  壁纸模糊 <strong>{Math.round(wallpaperBlur)} px</strong>
                </span>
                <input
                  type="range"
                  min="0"
                  max="40"
                  step="1"
                  value={Math.round(wallpaperBlur)}
                  disabled={!wallpaperUrl}
                  onChange={(event) =>
                    onUpdateSettings({ wallpaperBlur: Number(event.target.value) })
                  }
                />
              </label>
            </div>
          </div>
        </section>

        <div className="settings-side">
          <section className="settings-card" aria-labelledby="settings-performance">
            <div className="settings-card-head">
              <span className="settings-card-icon" aria-hidden="true">
                <Monitor size={18} />
              </span>
              <div>
                <h2 id="settings-performance">性能</h2>
                <p>渲染与启动前优化。</p>
              </div>
            </div>

            <div className="settings-block">
              <SettingsSwitch
                checked={hardwareDesired}
                onChange={(value) => onUpdateSettings({ hardwareAcceleration: value })}
                label="UI 硬件加速"
                description="使用 GPU 渲染界面。关闭后可以尝试规避部分显卡或远程桌面下的花屏、卡顿。"
              />
              <p className={cx('settings-note', hardwareDifference && 'settings-note--warn')}>
                {hardwareDifference
                  ? `当前运行状态是${hardwareActive ? '已开启' : '已关闭'}，与设置不一致。请完全退出 PlayPick 后重新打开。`
                  : '修改后需要完全退出并重新打开 PlayPick 才会生效。'}
              </p>

              <div className="settings-divider" />

              <SettingsSwitch
                checked={promptMemory}
                onChange={(value) => onUpdateSettings({ memoryCleanupPrompt: value })}
                label="启动游戏前询问是否清理内存"
                description="每次点击启动游戏时先弹出清理请求，可以直接启动、清理后启动或取消。"
              />
              <div className="settings-memory-actions">
                <button
                  className="button button--outline button--small"
                  type="button"
                  disabled={cleaning}
                  onClick={handleCleanMemory}
                >
                  {cleaning ? (
                    <LoaderCircle className="icon-spin" size={15} aria-hidden="true" />
                  ) : (
                    <Sparkles size={15} aria-hidden="true" />
                  )}
                  {cleaning ? '正在清理内存…' : '立即清理内存'}
                </button>
              </div>
              <p className="settings-note">
                PCL 风格内存清理：清理各进程工作集；以管理员身份运行时还会尝试整理系统待机与已修改内存列表。
                清理期间后台程序可能需要重新加载，游戏启动前会自动等待结果。
              </p>
              {memoryResult ? (
                <p className="settings-memory-result">
                  已清理 {memoryResult.trimmedProcesses || 0} 个进程工作集
                  {memoryResult.freedBytes
                    ? `，工作集减少 ${formatSize(memoryResult.freedBytes)}`
                    : ''}
                  {memoryResult.availableAfter
                    ? `；当前可用内存 ${formatSize(memoryResult.availableAfter)}`
                    : ''}
                  {memoryResult.systemPurge ? '；已执行系统缓存清理' : '；系统缓存清理需要管理员权限'}
                  。
                </p>
              ) : null}
            </div>
          </section>

          <section className="settings-card" aria-labelledby="settings-data">
            <div className="settings-card-head">
              <span className="settings-card-icon" aria-hidden="true">
                <HardDrive size={18} />
              </span>
              <div>
                <h2 id="settings-data">数据与关于</h2>
                <p>本机设置和版本信息。</p>
              </div>
            </div>
            <div className="settings-block">
              <div className="settings-data-row">
                <div>
                  <strong>应用数据目录</strong>
                  <span>抽签记录、工具、主题、API Key 和壁纸都保存在这里。</span>
                </div>
                <button
                  className="button button--outline button--small"
                  type="button"
                  onClick={onOpenDataDir}
                >
                  <FolderOpen size={14} aria-hidden="true" />
                  打开目录
                </button>
              </div>
              <code className="settings-data-path">{runtime.dataDir || '本机应用数据目录'}</code>
              <p className="settings-version">
                PlayPick {runtime.version || ''} · 设置会自动保存
              </p>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

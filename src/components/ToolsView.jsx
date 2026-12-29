import { useState } from 'react';
import {
  Ellipsis,
  FolderOpen,
  LoaderCircle,
  Pencil,
  Play,
  Plus,
  Sparkles,
  Trash2,
  Wrench,
} from 'lucide-react';
import { ActionMenu } from './ActionMenu.jsx';
import { GameArt } from './GameArt.jsx';
import { cx, fileNameFromPath } from '../lib/utils.js';

export function ToolsView({
  state,
  onOpenAddTool,
  onEditTool,
  onRequestRemoveTool,
  onTestTool,
  onRevealTool,
  testingToolId,
  onPickBuiltinPath,
  onCleanMemory,
}) {
  const tools = [...(state.tools || [])].sort(
    (left, right) => Number(Boolean(right.builtin)) - Number(Boolean(left.builtin)),
  );
  const builtinTools = state.builtinTools || [];
  const [builtinBusy, setBuiltinBusy] = useState(null);
  const [cleaning, setCleaning] = useState(false);

  async function handleCleanMemory() {
    if (cleaning) return;
    setCleaning(true);
    try {
      await onCleanMemory();
    } finally {
      setCleaning(false);
    }
  }

  async function handleBuiltinPath(kind) {
    if (builtinBusy) return;
    setBuiltinBusy(kind);
    try {
      await onPickBuiltinPath(kind);
    } finally {
      setBuiltinBusy(null);
    }
  }

  return (
    <div className="view tools-view">
      <div className="page-head">
        <div>
          <span className="eyebrow">GAME TOOLS</span>
          <h1>游戏工具</h1>
          <p>
            添加你习惯使用的启动器、加速器、帧率工具或控制器工具。也可以在游戏库卡片的“屏蔽”菜单里
            把现成游戏一键加入游戏工具；加入后它会从游戏库和签池隐藏，移除工具后再恢复。
            启动游戏前可以在启动台逐个确认开关；游戏启动后，无论开启还是关闭，每个工具都会保留自己的板块。
            启动前还会询问是否进行 PCL 风格内存清理，也可以随时点击右上角“清理内存”。
          </p>
        </div>
        <div className="page-actions">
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
            {cleaning ? '正在清理…' : '清理内存'}
          </button>
          <button className="button button--primary button--small" type="button" onClick={onOpenAddTool}>
            <Plus size={16} aria-hidden="true" />
            添加游戏工具
          </button>
        </div>
      </div>

      <div className="tools-intro">
        <span className="tools-intro-icon" aria-hidden="true">
          <Wrench size={18} />
        </span>
        <div>
          <strong>游戏工具不会进入抽签池。</strong>
          <span>
            共 {tools.length} 个工具，其中内置工具会自动识别。每次打开启动台时默认全部关闭，由你在本次启动中手动勾选。
          </span>
        </div>
      </div>

      {builtinTools.length > 0 ? (
        <section className="builtin-tools-panel" aria-label="内置工具">
          <div className="builtin-tools-head">
            <div>
              <span className="eyebrow eyebrow--accent">BUILTIN</span>
              <h2>内置工具</h2>
            </div>
            <p>
              LSFG 与 Watt Toolkit 会自动识别安装状态。已安装时会从游戏库移入游戏工具；未安装时可以在这里指定安装路径。
            </p>
          </div>
          <div className="builtin-tools-grid">
            {builtinTools.map((item) => {
              const busy = builtinBusy === item.id;
              const ready = item.installed && item.toolAvailable;
              return (
                <article className="builtin-tool-card" key={item.id}>
                  <span className="builtin-tool-mark" aria-hidden="true">
                    {item.id === 'lsfg' ? 'LS' : 'WT'}
                  </span>
                  <div className="builtin-tool-copy">
                    <div className="builtin-tool-title">
                      <strong>{item.title}</strong>
                      <span
                        className={cx(
                          'builtin-status',
                          item.installed ? 'is-installed' : 'is-missing',
                        )}
                      >
                        {item.installed ? '已安装' : '未安装'}
                      </span>
                    </div>
                    <span>{item.description}</span>
                    {item.installed && item.path ? (
                      <code title={item.path}>{item.path}</code>
                    ) : (
                      <small>{item.hint}</small>
                    )}
                  </div>
                  <div className="builtin-tool-action">
                    {ready ? (
                      <span className="builtin-added">已自动加入游戏工具</span>
                    ) : (
                      <button
                        className="button button--outline button--small"
                        type="button"
                        disabled={Boolean(builtinBusy)}
                        onClick={() => handleBuiltinPath(item.id)}
                      >
                        {busy ? (
                          <LoaderCircle className="icon-spin" size={14} aria-hidden="true" />
                        ) : (
                          <FolderOpen size={14} aria-hidden="true" />
                        )}
                        {busy ? '选择中…' : '选择安装路径'}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ) : null}

      {tools.length === 0 ? (
        <div className="library-empty tools-empty">
          <span className="empty-icon">
            <Wrench size={26} aria-hidden="true" />
          </span>
          <h2>还没有游戏工具</h2>
          <p>
            可以添加常用于游戏的工具，例如帧率显示、手柄映射、录屏、加速器等。
            在启动台启动游戏时，开启的工具会一起启动。
          </p>
          <div className="empty-actions">
            <button className="button button--primary button--small" type="button" onClick={onOpenAddTool}>
              <Plus size={16} aria-hidden="true" />
              添加第一个游戏工具
            </button>
          </div>
        </div>
      ) : (
        <div className="tool-grid">
          {tools.map((tool) => {
            const testing = testingToolId === tool.id;
            const isSteam = tool.source === 'steam';
            const missingLabel = isSteam ? 'Steam 游戏不可用' : '文件丢失';
            const menuItems = [];
            if (!tool.builtin) {
              menuItems.push({
                label: '编辑信息',
                description: isSteam
                  ? '修改显示名称；来源仍是这个 Steam 游戏'
                  : '名称、源文件或启动参数',
                icon: Pencil,
                onClick: () => onEditTool(tool),
              });
            }
            menuItems.push({
              label: '打开所在位置',
              icon: FolderOpen,
              disabled: !tool.available,
              onClick: () => onRevealTool(tool),
            });
            if (!tool.builtin) {
              menuItems.push(
                { type: 'separator' },
                {
                  label: '移除工具',
                  description: isSteam
                    ? '只移出工具列表，不会影响 Steam 游戏；对应游戏会回到游戏库'
                    : '只移出工具列表，不会删除源文件；对应游戏会回到游戏库',
                  icon: Trash2,
                  tone: 'danger',
                  onClick: () => onRequestRemoveTool(tool),
                },
              );
            }

            return (
              <article
                key={tool.id}
                className={cx('tool-card', tool.builtin && 'is-builtin', !tool.available && 'is-missing')}
              >
                <div className="tool-media">
                  <GameArt
                    game={{
                      id: `tool:${tool.id}`,
                      name: tool.name,
                      icon: isSteam ? null : tool.icon,
                      art: tool.art || { header: null, hero: null, capsule: null },
                    }}
                    variant="header"
                    className="tool-media-art"
                  />
                  <div className="tool-badges">
                    <span className="badge badge--tool">{isSteam ? 'Steam 工具' : '游戏工具'}</span>
                    {tool.builtin ? <span className="badge badge--builtin">内置</span> : null}
                    {!tool.available ? <span className="badge badge--missing">{missingLabel}</span> : null}
                  </div>
                </div>

                <div className="tool-body">
                  <div className="tool-heading">
                    <h3 title={tool.name}>{tool.name}</h3>
                    <p className="tool-path" title={isSteam ? '由 Steam 启动' : tool.path}>
                      {isSteam
                        ? `Steam 游戏 · APP ${tool.appId}`
                        : `${fileNameFromPath(tool.path)}${
                            tool.extension ? ` · ${tool.extension.toUpperCase()}` : ''
                          }`}
                    </p>
                  </div>

                  <div className="tool-actions">
                    <button
                      className="button button--outline button--small tool-run-button"
                      type="button"
                      disabled={!tool.available || testing}
                      title={
                        tool.available
                          ? '只启动这个工具，用来检查能否正常运行'
                          : isSteam
                            ? '该 Steam 游戏当前未安装或不可用'
                            : '源文件不存在'
                      }
                      onClick={() => onTestTool(tool)}
                    >
                      {testing ? (
                        <LoaderCircle className="icon-spin" size={14} aria-hidden="true" />
                      ) : (
                        <Play size={13} fill="currentColor" aria-hidden="true" />
                      )}
                      {testing ? '正在启动…' : '试运行'}
                    </button>
                    <ActionMenu
                      label="管理"
                      icon={Ellipsis}
                      items={menuItems}
                      title="管理这个游戏工具"
                      ariaLabel={`管理工具 ${tool.name}`}
                    />
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <p className="tools-footnote">
        工具源文件会被直接调用，不会复制或移动到应用数据目录。启动游戏时不会自动勾选工具，每次都需要在启动台里手动选择。
        内置工具由安装状态自动管理，不能手动编辑或移除；未安装或路径不可用时可以在上方选择安装路径。
      </p>
    </div>
  );
}

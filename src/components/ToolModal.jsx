import { useState } from 'react';
import {
  FolderOpen,
  LoaderCircle,
  Pencil,
  Plus,
  Wrench,
  X,
} from 'lucide-react';
import { Modal } from './Modal.jsx';
import { gameNameFromPath } from '../lib/utils.js';

export function ToolModal({ mode, tool, onClose, onSaved }) {
  const editing = mode === 'edit' && Boolean(tool);
  const editingSteam = editing && tool.source === 'steam';
  const [name, setName] = useState(editing ? tool.name : '');
  const [filePath, setFilePath] = useState(editing ? tool.path : '');
  const [args, setArgs] = useState(editing ? tool.args || '' : '');
  const [workingDir, setWorkingDir] = useState(editing ? tool.workingDir || '' : '');
  const [nameTouched, setNameTouched] = useState(editing);
  const [pickingFile, setPickingFile] = useState(false);
  const [pickingDir, setPickingDir] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const closeIfIdle = () => {
    if (!saving) onClose?.();
  };

  async function chooseFile() {
    if (saving || pickingFile) return;
    setPickingFile(true);
    setError('');
    try {
      const result = await window.playpick.pickToolFile();
      if (!result.ok) throw new Error(result.error || '没有选择到文件');
      if (result.path) {
        setFilePath(result.path);
        if (!nameTouched || !name.trim()) {
          setName(gameNameFromPath(result.path));
        }
      }
    } catch (err) {
      setError(err.message || '选择文件失败');
    } finally {
      setPickingFile(false);
    }
  }

  async function chooseDirectory() {
    if (saving || pickingDir) return;
    setPickingDir(true);
    setError('');
    try {
      const result = await window.playpick.pickDirectory();
      if (!result.ok) throw new Error(result.error || '没有选择到目录');
      if (result.path) setWorkingDir(result.path);
    } catch (err) {
      setError(err.message || '选择目录失败');
    } finally {
      setPickingDir(false);
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (saving) return;
    setError('');

    if (!editingSteam && !filePath.trim()) {
      setError('请选择工具源文件');
      return;
    }

    const effectiveName =
      name.trim() ||
      (editingSteam ? tool.name : gameNameFromPath(filePath)) ||
      '未命名工具';
    if (!name.trim()) setName(effectiveName);
    setSaving(true);

    try {
      const payload = editingSteam
        ? { toolId: tool.id, name: effectiveName, source: 'steam' }
        : {
            toolId: editing ? tool.id : undefined,
            name: effectiveName,
            path: filePath,
            args,
            workingDir,
          };
      const result = await window.playpick.saveTool(payload);
      if (!result.ok) throw new Error(result.error || '保存失败');
      onSaved(result, { mode: editing ? 'edit' : 'add', name: effectiveName });
    } catch (err) {
      setError(err.message || '保存失败，请检查填写内容');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={closeIfIdle} className="modal--custom" labelledBy="tool-modal-title">
      <form className="modal-card custom-card" onSubmit={handleSubmit} noValidate>
        <div className="modal-head">
          <span className="modal-head-icon" aria-hidden="true">
            {editing ? <Pencil size={20} /> : <Wrench size={20} />}
          </span>
          <div className="modal-head-copy">
            <h2 id="tool-modal-title">{editing ? '编辑游戏工具' : '添加游戏工具'}</h2>
            <p>
              {editingSteam
                ? '这个工具来自 Steam 游戏；这里只能修改显示名称，启动时仍通过 Steam 打开。'
                : '工具会在启动台逐个显示；开启后会随游戏一起启动，关闭时也保留板块。'}
            </p>
          </div>
          <button
            className="icon-button modal-close"
            type="button"
            aria-label="关闭"
            onClick={closeIfIdle}
            disabled={saving}
          >
            <X size={17} aria-hidden="true" />
          </button>
        </div>

        {editingSteam ? (
          <div className="form-field">
            <label>启动来源</label>
            <div className="tool-source-readonly">
              <span className="badge badge--tool">STEAM</span>
              <span>Steam 游戏 · APP {tool.appId}</span>
            </div>
            <p className="form-hint">
              Steam 游戏工具通过 Steam 直连启动，不能在这里改成其他源文件；如需更换，请移除后从游戏库重新添加。
            </p>
          </div>
        ) : (
          <div className="form-field">
            <label htmlFor="tool-file-path">工具源文件路径</label>
            <div className="path-row">
              <input
                id="tool-file-path"
                className="input"
                type="text"
                value={filePath}
                spellCheck={false}
                placeholder="选择或粘贴 .exe / .bat / .cmd / .lnk 文件路径"
                onChange={(event) => setFilePath(event.target.value)}
              />
              <button
                className="button button--outline button--small"
                type="button"
                onClick={chooseFile}
                disabled={pickingFile || saving}
              >
                <FolderOpen size={15} aria-hidden="true" />
                {pickingFile ? '选择中…' : '选择文件'}
              </button>
            </div>
            <p className="form-hint">
              支持 .exe、.bat、.cmd、.com、.lnk。工具不会进入抽签池，只会在启动游戏时按开关启动。
            </p>
          </div>
        )}

        <div className="form-field">
          <label htmlFor="tool-name">工具名称</label>
          <input
            id="tool-name"
            className="input"
            type="text"
            value={name}
            maxLength={80}
            placeholder={editingSteam ? '留空则保留原名称' : '留空则自动使用文件名'}
            onChange={(event) => {
              setName(event.target.value);
              setNameTouched(true);
            }}
          />
        </div>

        {!editingSteam ? (
          <>
            <div className="form-field">
              <label htmlFor="tool-args">启动参数（可选）</label>
              <input
                id="tool-args"
                className="input input--mono"
                type="text"
                value={args}
                spellCheck={false}
                placeholder="例如 --minimized --profile=game"
                onChange={(event) => setArgs(event.target.value)}
              />
              <p className="form-hint">
                带空格的参数请用双引号包起来。快捷方式会解析到目标源文件，这里的参数追加在快捷方式原有参数之后。
              </p>
            </div>

            <div className="form-field">
              <label htmlFor="tool-working-dir">工作目录（可选）</label>
              <div className="path-row">
                <input
                  id="tool-working-dir"
                  className="input"
                  type="text"
                  value={workingDir}
                  spellCheck={false}
                  placeholder="留空则使用源文件所在目录"
                  onChange={(event) => setWorkingDir(event.target.value)}
                />
                <button
                  className="button button--outline button--small"
                  type="button"
                  onClick={chooseDirectory}
                  disabled={pickingDir || saving}
                >
                  <FolderOpen size={15} aria-hidden="true" />
                  {pickingDir ? '选择中…' : '选择目录'}
                </button>
              </div>
            </div>
          </>
        ) : null}

        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}

        <div className="form-actions">
          <button
            className="button button--outline button--small"
            type="button"
            onClick={closeIfIdle}
            disabled={saving}
          >
            取消
          </button>
          <button
            className="button button--primary button--small"
            type="submit"
            disabled={saving}
          >
            {saving ? (
              <LoaderCircle className="icon-spin" size={15} aria-hidden="true" />
            ) : editing ? (
              <Pencil size={15} aria-hidden="true" />
            ) : (
              <Plus size={15} aria-hidden="true" />
            )}
            {saving ? '正在保存…' : editing ? '保存修改' : '添加工具'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

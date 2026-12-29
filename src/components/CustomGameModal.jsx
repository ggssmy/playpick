import { useState } from 'react';
import {
  FolderOpen,
  LoaderCircle,
  Pencil,
  Plus,
  X,
} from 'lucide-react';
import { Modal } from './Modal.jsx';
import { gameNameFromPath } from '../lib/utils.js';

export function CustomGameModal({ mode, game, onClose, onSaved }) {
  const editing = mode === 'edit' && Boolean(game);
  const [name, setName] = useState(editing ? game.name : '');
  const [filePath, setFilePath] = useState(editing ? game.path : '');
  const [args, setArgs] = useState(editing ? game.args || '' : '');
  const [workingDir, setWorkingDir] = useState(editing ? game.workingDir || '' : '');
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
      const result = await window.playpick.pickGameFile();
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

    if (!filePath.trim()) {
      setError('请选择游戏源文件');
      return;
    }

    const effectiveName = name.trim() || gameNameFromPath(filePath) || '未命名游戏';
    if (!name.trim()) setName(effectiveName);
    setSaving(true);

    try {
      const result = await window.playpick.saveCustomGame({
        customId: editing ? game.id : undefined,
        name: effectiveName,
        path: filePath,
        args,
        workingDir,
      });
      if (!result.ok) throw new Error(result.error || '保存失败');
      onSaved(result, { mode: editing ? 'edit' : 'add', name: effectiveName });
    } catch (err) {
      setError(err.message || '保存失败，请检查填写内容');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={closeIfIdle} className="modal--custom" labelledBy="custom-modal-title">
      <form className="modal-card custom-card" onSubmit={handleSubmit} noValidate>
        <div className="modal-head">
          <span className="modal-head-icon" aria-hidden="true">
            {editing ? <Pencil size={20} /> : <Plus size={20} />}
          </span>
          <div className="modal-head-copy">
            <h2 id="custom-modal-title">{editing ? '编辑自定义游戏' : '添加自定义游戏'}</h2>
            <p>直接调用本地源文件。添加时不会复制或移动你的游戏。</p>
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

        <div className="form-field">
          <label htmlFor="custom-file-path">源文件路径</label>
          <div className="path-row">
            <input
              id="custom-file-path"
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
            支持 .exe、.bat、.cmd、.com、.lnk。抽中后点击“启动游戏”会直接调用这个文件。
          </p>
        </div>

        <div className="form-field">
          <label htmlFor="custom-name">游戏名称</label>
          <input
            id="custom-name"
            className="input"
            type="text"
            value={name}
            maxLength={80}
            placeholder="留空则自动使用文件名"
            onChange={(event) => {
              setName(event.target.value);
              setNameTouched(true);
            }}
          />
        </div>

        <div className="form-field">
          <label htmlFor="custom-args">启动参数（可选）</label>
          <input
            id="custom-args"
            className="input input--mono"
            type="text"
            value={args}
            spellCheck={false}
            placeholder="例如 --windowed -lang=zh"
            onChange={(event) => setArgs(event.target.value)}
          />
          <p className="form-hint">
            带空格的参数请用双引号包起来。快捷方式会解析到目标源文件，这里的参数追加在快捷方式原有参数之后。
          </p>
        </div>

        <div className="form-field">
          <label htmlFor="custom-working-dir">工作目录（可选）</label>
          <div className="path-row">
            <input
              id="custom-working-dir"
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
            {saving ? '正在保存…' : editing ? '保存修改' : '添加游戏'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

import { BrandMark } from './BrandMark.jsx';

const VIEW_LABELS = {
  draw: '抽签大厅',
  library: '游戏库',
  tools: '游戏工具',
  epic: 'Epic 喜加一',
  blocks: '屏蔽与还原',
  settings: '设置',
};

export function Topbar({ state, view }) {
  const tools = state?.tools || [];
  const freeNow = state?.epic?.freeGames?.current?.length || 0;
  const upcoming = state?.epic?.freeGames?.upcoming?.length || 0;

  let meta = null;
  if (state) {
    if (view === 'tools') {
      meta = (
        <>
          <span>共 {tools.length} 个工具</span>
          <span className="titlebar-dot" aria-hidden="true" />
          <span>启动台手动勾选</span>
        </>
      );
    } else if (view === 'epic') {
      meta = (
        <>
          <span>{freeNow} 款正在免费</span>
          <span className="titlebar-dot" aria-hidden="true" />
          <span>{upcoming} 款即将免费</span>
        </>
      );
    } else if (view === 'settings') {
      meta = (
        <>
          <span>主题</span>
          <span className="titlebar-dot" aria-hidden="true" />
          <span>壁纸</span>
          <span className="titlebar-dot" aria-hidden="true" />
          <span>性能</span>
        </>
      );
    } else {
      meta = (
        <>
          <span>第 {state.round} 轮</span>
          <span className="titlebar-dot" aria-hidden="true" />
          <span>{state.counts.eligible} 款可抽</span>
        </>
      );
    }
  }

  return (
    <header className="titlebar">
      <div className="brand">
        <BrandMark size={25} />
        <span className="brand-name">玩什么</span>
        <span className="brand-sub">PLAYPICK</span>
      </div>
      <div className="titlebar-center" aria-label="当前状态">
        <span>{VIEW_LABELS[view] || ''}</span>
        {meta ? (
          <>
            <span className="titlebar-dot" aria-hidden="true" />
            {meta}
          </>
        ) : null}
      </div>
    </header>
  );
}

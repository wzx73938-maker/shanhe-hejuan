import { useEffect, useState } from 'react';

/**
 * 离线提示条。
 *
 * 这个应用对网络的依赖比看上去重：地图瓦片、边界、景点、路线全走网络。
 * 断网时页面不会白屏，但会静默地什么都加载不出来 —— 用户只看到一个
 * 不会动的空地图。这里把"现在是离线状态"说清楚，比让人自己猜要好。
 *
 * `online` 事件在恢复时立刻撤掉提示，不要求用户刷新。
 */
export function OfflineBanner() {
  const [offline, setOffline] = useState(() => typeof navigator !== 'undefined' && !navigator.onLine);

  useEffect(() => {
    const goOffline = () => setOffline(true);
    const goOnline = () => setOffline(false);
    window.addEventListener('offline', goOffline);
    window.addEventListener('online', goOnline);
    // 挂载时再核一次：initialState 之后可能已经恢复
    setOffline(!navigator.onLine);
    return () => {
      window.removeEventListener('offline', goOffline);
      window.removeEventListener('online', goOnline);
    };
  }, []);

  if (!offline) return null;
  return (
    <div className="offline-banner" role="alert">
      📡 当前处于离线状态，地图瓦片、行政区边界与路线计算都需要联网。
      <span>（已收藏与行程保存在本地，不受影响）</span>
    </div>
  );
}
import { withSharecode } from '../utils/sharecode';
import { PanelResizer, usePanelResize } from './PanelResizer';
import { PanelDragHandle } from './PanelDrag';
import { useEffect, useState } from 'react';
import { dispatch, useStore, type ProvinceInfo } from '../store/useStore';
import { api } from '../api/client';

const BRANCH_META: { key: keyof ProvinceInfo['branches']; label: string; icon: string }[] = [
  { key: 'attractions', label: '著名景点', icon: '🏔️' },
  { key: 'food', label: '特色美食', icon: '🍜' },
  { key: 'customs', label: '风俗文化', icon: '🏮' },
  { key: 'scenery', label: '自然景色', icon: '🌄' },
  { key: 'universities', label: '知名大学', icon: '🎓' },
  { key: 'economy', label: '经济产业', icon: '🏭' },
  { key: 'humanity', label: '人文历史', icon: '📜' },
];

/**
 * 省级特色面板 —— 点击省版图时展示该省的分支特色：
 * 景点 / 美食 / 风俗 / 景色 / 大学 / 经济 / 人文。
 */
export function ProvinceInfoPanel() {
  const rz = usePanelResize({ selector: '.province-panel', anchor: 'top' });
  const info = useStore((s) => s.selectedProvince);
  const [open, setOpen] = useState<Record<string, boolean>>({});

  // 切换省份时重置折叠
  useEffect(() => {
    setOpen({});
  }, [info?.adcode]);

  if (!info) return null;

  const toggle = (k: string) => setOpen((p) => ({ ...p, [k]: !p[k] }));
  const close = () => dispatch({ type: 'SET_PROVINCE', info: null });

  return (
    <div className="panel province-panel" style={rz.style} data-panel-size={rz.size} data-panel-dragging={rz.dragging ? '1' : '0'}>
      <PanelResizer {...rz.resizerProps} />
      <PanelDragHandle id="province" handle=".province-header" label="省份信息" />
      <div className="province-header">
        <h2 className="detail-title">{info.name}</h2>
        <button className="btn" onClick={close}>✕</button>
      </div>

      {info.images && info.images.length > 0 && (
        <>
          <div className="detail-hero">
            <img src={withSharecode(info.images[0].url)} alt={info.images[0].alt} loading="lazy" />
          </div>
          {info.images.length > 1 && (
            <>
              <div className="panel-sub">真实图片（可点击放大）</div>
              <div className="detail-gallery">
                {info.images.slice(1).map((img) => (
                  <div key={img.url}>
                    <a href={img.url} target="_blank" rel="noopener noreferrer">
                      <img src={withSharecode(img.url)} alt={img.alt} loading="lazy" />
                    </a>
                    <div className="detail-source">{img.source.title}</div>
                  </div>
                ))}
              </div>
            </>
          )}
        </>
      )}

      <p className="detail-summary">{info.overview}</p>

      <div className="panel-sub" style={{ marginTop: 4 }}>特色分支</div>
      {BRANCH_META.map((b) => (
        <div key={b.key} className="detail-section">
          <div className="detail-section-header" onClick={() => toggle(b.key)}>
            <span>{b.icon} {b.label}</span>
            <span>{open[b.key] ? '▾' : '▸'}</span>
          </div>
          {open[b.key] && (
            <div className="detail-section-body">
              <p>{info.branches[b.key] || '暂无信息'}</p>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

/** 从后端加载省份特色信息 */
export async function loadProvinceInfo(adcode: string): Promise<ProvinceInfo | null> {
  try {
    return await api.getProvinceInfo(adcode);
  } catch {
    return null;
  }
}

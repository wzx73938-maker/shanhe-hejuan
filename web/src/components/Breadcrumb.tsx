import { useStore } from '../store/useStore';
import { goToNational, replaceRegionChain, recenterCurrentRegion } from '../store/regionNavigation';
import { LEVEL_LABELS } from './constants';

/** 各层级名称常见后缀——名称已带后缀时不再重复追加层级标签（避免"淮安市市/清江浦区区/县"） */
const LEVEL_SUFFIX: Record<string, string[]> = {
  province: ['省', '自治区', '特别行政区', '市'],
  city: ['市', '自治州', '地区', '盟'],
  district: ['区', '县', '旗', '市', '新区'],
  town: ['镇', '乡', '街道', '苏木'],
  village: ['村', '社区', '嘎查'],
};

function levelLabel(level: string, name: string): string {
  const label = LEVEL_LABELS[level] ?? '';
  const suffixes = LEVEL_SUFFIX[level] ?? [];
  if (!label || suffixes.some((s) => name.endsWith(s))) return '';
  return label;
}

/**
 * 面包屑 —— 显示当前区域链，提供返回上一级入口。
 */
export function Breadcrumb() {
  const regionChain = useStore((s) => s.regionChain);

  // 链首为"中国"根节点时跳过（深链恢复会压入根节点）；
  // 点击下钻的链以省份开头，不能再 slice(1) —— 否则省级从面包屑丢失，
  // 用户只能返回全国（issue：部分省份无法返回上一级）
  const chain = regionChain[0]?.level === 'country' ? regionChain.slice(1) : regionChain;
  const offset = regionChain.length - chain.length; // 根节点占位（0 或 1）

  const handleBack = (index: number) => {
    if (index === regionChain.length - 1) recenterCurrentRegion();
    else replaceRegionChain(regionChain.slice(0, index + 1));
  };

  return (
    <nav className="breadcrumb" aria-label="当前地区路径" title="点击上级返回；点击当前地区重新居中">
      <button className="breadcrumb-item" onClick={goToNational} aria-label="返回全国视图">
        🏠 全国
      </button>
      {chain.map((r, i) => {
        const absoluteIndex = i + offset;
        const isLast = absoluteIndex === regionChain.length - 1;
        return (
          <span key={r.adcode} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <span className="breadcrumb-sep">›</span>
            <button
              className={`breadcrumb-item${isLast ? ' current' : ''}`}
              onClick={() => handleBack(absoluteIndex)}
              aria-current={isLast ? 'location' : undefined}
            >
              {r.name}
              <span style={{ opacity: 0.6, marginLeft: 2, fontSize: 11 }}>
                {levelLabel(r.level, r.name)}
              </span>
            </button>
          </span>
        );
      })}
    </nav>
  );
}

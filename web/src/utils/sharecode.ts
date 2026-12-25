/**
 * 部署平台分享码透传（前端）。
 * WorkBuddy 应用托管会拦截"不带 ?sharecode=" 的子资源请求（JS/CSS/图片/API 一律 403），
 * 因此入口 URL 携带的 sharecode 必须附加到所有同源请求上。本地开发无 sharecode 时原样返回。
 */
export function getSharecode(): string | null {
  if (typeof location === 'undefined') return null;
  const sc = new URLSearchParams(location.search).get('sharecode');
  return sc || null;
}

export function withSharecode(url: string): string {
  const sc = getSharecode();
  if (!sc || !url.startsWith('/')) return url;
  return `${url}${url.includes('?') ? '&' : '?'}sharecode=${encodeURIComponent(sc)}`;
}

import type { CheckinRecord } from './model';

const FONT = '"Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif';
const CARD_WIDTH = 1080;
const PADDING = 72;
const CONTENT_WIDTH = CARD_WIDTH - PADDING * 2;

/** Keep emoji sequences together when wrapping Chinese text for the canvas. */
export function splitShareGraphemes(text: string): string[] {
  if (typeof Intl.Segmenter === 'function') {
    const segmenter = new Intl.Segmenter('zh-CN', { granularity: 'grapheme' });
    return Array.from(segmenter.segment(text), (part) => part.segment);
  }
  const result: string[] = [];
  for (const point of Array.from(text)) {
    const previous = result[result.length - 1];
    const extender = /[\p{Mark}\uFE0E\uFE0F\u{1F3FB}-\u{1F3FF}]/u.test(point);
    const flagPair = /[\u{1F1E6}-\u{1F1FF}]/u.test(point)
      && previous !== undefined && /^[\u{1F1E6}-\u{1F1FF}]$/u.test(previous);
    if (previous !== undefined && (extender || point === '\u200D' || previous.endsWith('\u200D') || flagPair)) {
      result[result.length - 1] += point;
    } else result.push(point);
  }
  return result;
}

function cleanText(text: string): string {
  return text.replace(/\r\n?/g, '\n').replace(/\t/g, ' ').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
}

export interface WrappedShareText { lines: string[]; truncated: boolean }

/** A measurement callback makes wrapping deterministic and testable without a browser. */
export function wrapShareText(
  text: string,
  maxWidth: number,
  measure: (text: string) => number,
  maxLines = Number.POSITIVE_INFINITY,
): WrappedShareText {
  if (!Number.isFinite(maxWidth) || maxWidth <= 0
    || !(maxLines === Number.POSITIVE_INFINITY || Number.isInteger(maxLines) && maxLines > 0)) {
    throw new RangeError('分享图片的文字布局参数无效');
  }
  const value = cleanText(text);
  if (!value) return { lines: [], truncated: false };
  const lines: string[] = [];
  for (const paragraph of value.split('\n')) {
    let line = '';
    if (!paragraph) { lines.push(''); continue; }
    for (const point of splitShareGraphemes(paragraph)) {
      if (line && measure(line + point) > maxWidth) {
        lines.push(line.trimEnd());
        line = point.trimStart();
      } else line += point;
    }
    if (line) lines.push(line.trimEnd());
  }
  const truncated = lines.length > maxLines;
  const visible = lines.slice(0, maxLines);
  if (truncated && visible.length) {
    const last = splitShareGraphemes(visible[visible.length - 1]);
    while (last.length && measure(last.join('') + '…') > maxWidth) last.pop();
    visible[visible.length - 1] = last.join('').trimEnd() + '…';
  }
  return { lines: visible, truncated };
}

/** Plain journal text deliberately excludes GPS, verification distances and app URLs. */
export function formatCheckinShareText(record: CheckinRecord): string {
  const title = cleanText(record.title ?? '');
  const body = cleanText(record.note);
  const photos = record.photos?.length ?? 0;
  return [
    title || `${record.landmark.name} · 到访记录`,
    `${record.landmark.name}｜${record.visitedOn}`,
    `记录方式：${record.kind === 'nearby' ? '附近核验' : '手动记录'}`,
    ...(body ? ['', body] : []),
    '',
    `照片：${photos} 张`,
    '个人旅行记录，尚未公开发布。',
  ].join('\n');
}

export function checkinShareFileName(record: CheckinRecord): string {
  const name = Array.from(record.landmark.name.replace(/[<>:"/\\|?*\u0000-\u001F\u007F]/g, '').trim()).slice(0, 48).join('');
  return `${record.visitedOn}-${name || '旅行地标'}-打卡分享.png`;
}

async function readCover(record: CheckinRecord): Promise<HTMLImageElement | null> {
  const cover = record.photos?.[0];
  if (!cover) return null;
  let dataUrl: string;
  try {
    const { readCheckinPhoto } = await import('./store');
    dataUrl = await readCheckinPhoto(cover.id);
    if (typeof dataUrl !== 'string' || !/^data:image\/jpeg;base64,/i.test(dataUrl)) throw new Error('照片格式无效');
  } catch {
    throw new Error('封面照片无法读取，分享图尚未生成。请先确认记录中的照片完好，再重试。');
  }
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const photo = new Image();
    const timer = window.setTimeout(() => {
      clear();
      photo.src = '';
      reject(new Error('封面照片读取超时，分享图尚未生成，请稍后重试。'));
    }, 12_000);
    const clear = () => {
      window.clearTimeout(timer);
      photo.onload = null;
      photo.onerror = null;
    };
    photo.onload = () => {
      clear();
      if (photo.naturalWidth > 0 && photo.naturalHeight > 0) resolve(photo);
      else reject(new Error('封面照片已损坏，分享图尚未生成。请更换照片后重试。'));
    };
    photo.onerror = () => {
      clear();
      reject(new Error('封面照片已损坏，分享图尚未生成。请更换照片后重试。'));
    };
    photo.decoding = 'async';
    photo.src = dataUrl;
  });
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + width - radius, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
  ctx.lineTo(x + width, y + height - radius);
  ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  ctx.lineTo(x + radius, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

/** Build a local PNG only. Nothing is uploaded, published, or sent to another person. */
export async function createCheckinShareCard(record: CheckinRecord): Promise<Blob> {
  if (typeof document === 'undefined') throw new Error('当前环境无法生成分享图片，请在浏览器中重试。');
  const cover = await readCover(record);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('当前浏览器无法生成分享图片，可复制游记文字自行分享。');
  const measure = (value: string) => ctx.measureText(value).width;
  ctx.font = `600 54px ${FONT}`;
  const place = wrapShareText(record.landmark.name, CONTENT_WIDTH, measure, 3);
  ctx.font = `600 42px ${FONT}`;
  const title = wrapShareText(record.title ?? '', CONTENT_WIDTH, measure, 3);
  ctx.font = `32px ${FONT}`;
  const body = wrapShareText(record.note, CONTENT_WIDTH, measure, 12);
  const coverHeight = cover ? Math.round(Math.min(1050, Math.max(540, CARD_WIDTH * cover.naturalHeight / cover.naturalWidth))) : 270;
  const placeHeight = place.lines.length * 74;
  const titleHeight = title.lines.length ? title.lines.length * 60 + 34 : 0;
  const bodyHeight = body.lines.length ? body.lines.length * 52 : 54;
  const footerHeight = body.truncated ? 210 : 185;
  canvas.width = CARD_WIDTH;
  canvas.height = coverHeight + 76 + placeHeight + 100 + titleHeight + bodyHeight + footerHeight;
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#F6F3EA';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (cover) {
    ctx.fillStyle = '#DCE6DF';
    ctx.fillRect(0, 0, CARD_WIDTH, coverHeight);
    // Preserve the full landscape, including tall photos, rather than inventing a crop.
    const scale = Math.min(CARD_WIDTH / cover.naturalWidth, coverHeight / cover.naturalHeight);
    const width = cover.naturalWidth * scale;
    const height = cover.naturalHeight * scale;
    ctx.drawImage(cover, (CARD_WIDTH - width) / 2, (coverHeight - height) / 2, width, height);
  } else {
    ctx.fillStyle = '#E0EAE1';
    ctx.fillRect(0, 0, CARD_WIDTH, coverHeight);
    ctx.fillStyle = '#1D6151';
    ctx.font = `600 46px ${FONT}`;
    ctx.fillText('把这一站，留在记忆里', PADDING, 80);
    ctx.font = `28px ${FONT}`;
    ctx.fillStyle = '#62766A';
    ctx.fillText('文字旅行卡 · 本次未添加照片', PADDING, 154);
  }
  let y = coverHeight + 38;
  ctx.font = `25px ${FONT}`;
  ctx.fillStyle = '#657568';
  const photoCount = record.photos?.length ?? 0;
  ctx.fillText(`我的旅行足迹  ·  ${photoCount} 张照片${photoCount > 1 ? '，封面为第 1 张' : ''}`, PADDING, y);
  y += 55;
  ctx.fillStyle = '#163D32';
  ctx.font = `600 54px ${FONT}`;
  for (const line of place.lines) { ctx.fillText(line, PADDING, y); y += 74; }
  y += 11;
  ctx.font = `28px ${FONT}`;
  ctx.fillStyle = '#657568';
  ctx.fillText(record.visitedOn, PADDING, y + 8);
  const badge = record.kind === 'nearby' ? '附近核验' : '手动记录';
  const badgeWidth = ctx.measureText(badge).width + 38;
  ctx.fillStyle = record.kind === 'nearby' ? '#D9E9DC' : '#EAE1CE';
  roundedRect(ctx, PADDING + 233, y - 1, badgeWidth, 51, 12);
  ctx.fill();
  ctx.fillStyle = record.kind === 'nearby' ? '#2C6A48' : '#7F643C';
  ctx.fillText(badge, PADDING + 252, y + 9);
  y += 77;
  ctx.strokeStyle = '#D6DDD1';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(PADDING, y); ctx.lineTo(CARD_WIDTH - PADDING, y); ctx.stroke();
  y += 36;
  if (title.lines.length) {
    ctx.font = `600 42px ${FONT}`;
    ctx.fillStyle = '#254E3E';
    for (const line of title.lines) { ctx.fillText(line, PADDING, y); y += 60; }
    y += 34;
  }
  ctx.font = `32px ${FONT}`;
  ctx.fillStyle = '#40594B';
  if (body.lines.length) {
    for (const line of body.lines) { ctx.fillText(line, PADDING, y); y += 52; }
  } else {
    ctx.fillStyle = '#748174';
    ctx.fillText('这次到访暂未填写游记。', PADDING, y);
    y += 54;
  }
  y += 34;
  ctx.font = `25px ${FONT}`;
  ctx.fillStyle = '#738170';
  ctx.fillText(body.truncated ? '正文已节选，完整游记见本人记录。' : '完整游记与照片保存在本人记录。', PADDING, y);
  y += 39;
  ctx.font = `23px ${FONT}`;
  ctx.fillText('个人旅行足迹 · 附近核验仅供个人记录，不作为到访证明', PADDING, y);
  return new Promise<Blob>((resolve, reject) => {
    try {
      canvas.toBlob((blob) => {
        if (blob && blob.size > 0) resolve(blob);
        else reject(new Error('分享图片生成失败，请重试。游记内容仍保留在本人记录中。'));
      }, 'image/png');
    } catch {
      reject(new Error('分享图片无法导出，请重试，或复制游记文字自行分享。'));
    }
  });
}

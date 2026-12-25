import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { CheckinPhoto, CheckinPhotoDraft } from '../checkin/model';
import { readCheckinPhoto } from '../checkin/store';

type DisplayPhoto = CheckinPhoto | CheckinPhotoDraft;
let scrollLocks = 0;
let previousBodyOverflow = '';

export function lockCheckinPageScroll(): () => void {
  if (scrollLocks === 0) previousBodyOverflow = document.body.style.overflow;
  scrollLocks++;
  document.body.style.overflow = 'hidden';
  let released = false;
  return () => {
    if (released) return;
    released = true;
    scrollLocks = Math.max(0, scrollLocks - 1);
    if (scrollLocks === 0) document.body.style.overflow = previousBodyOverflow;
  };
}

export function CheckinPhotoImage({ photo, alt, className = '' }: { photo: DisplayPhoto; alt?: string; className?: string }) {
  const dataUrl = 'dataUrl' in photo ? photo.dataUrl : undefined;
  const [source, setSource] = useState(dataUrl ?? '');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true;
    setSource(dataUrl ?? '');
    setFailed(false);
    if (!dataUrl) {
      void readCheckinPhoto(photo.id).then((value) => {
        if (current) setSource(value);
      }).catch(() => {
        if (current) setFailed(true);
      });
    }
    return () => { current = false; };
  }, [photo.id, dataUrl]);
  if (failed) return <span className={`checkin-image-placeholder ${className}`}>图片暂不可用</span>;
  if (!source) return <span className={`checkin-image-placeholder ${className}`}>正在读取照片…</span>;
  return <img className={className} src={source} alt={alt ?? (photo.caption || '到访时记录的风景')} loading="lazy" onError={() => setFailed(true)} />;
}

export function CheckinPhotoGallery({ photos, initialIndex = 0, title, onClose }: {
  photos: readonly DisplayPhoto[];
  initialIndex?: number;
  title: string;
  onClose: () => void;
}) {
  const [index, setIndex] = useState(Math.min(Math.max(0, initialIndex), Math.max(0, photos.length - 1)));
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const releaseScroll = lockCheckinPageScroll();
    dialogRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeRef.current(); }
      if (event.key === 'ArrowLeft') { event.preventDefault(); setIndex((value) => Math.max(0, value - 1)); }
      if (event.key === 'ArrowRight') { event.preventDefault(); setIndex((value) => Math.min(photos.length - 1, value + 1)); }
      if (event.key === 'Tab') {
        const elements = dialogRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), [tabindex="0"]');
        if (!elements?.length) { event.preventDefault(); return; }
        const first = elements[0];
        const last = elements[elements.length - 1];
        if (event.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      releaseScroll();
      previous?.focus();
    };
  }, [photos.length]);
  const photo = photos[index];
  if (!photo) return null;
  return createPortal(
    <div className="checkin-gallery-backdrop" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="checkin-gallery-dialog" role="dialog" aria-modal="true" aria-label={`${title}照片预览`} tabIndex={-1} ref={dialogRef}>
        <div className="checkin-gallery-heading"><strong>{title}</strong><span>{index + 1} / {photos.length}</span><button type="button" onClick={onClose} aria-label="关闭照片预览">✕</button></div>
        <div className="checkin-gallery-stage"><CheckinPhotoImage key={photo.id} photo={photo} className="checkin-gallery-image" /></div>
        <p className="checkin-gallery-caption">{photo.caption || '这一刻的风景，值得记下来。'}</p>
        {photos.length > 1 && <div className="checkin-gallery-navigation"><button type="button" disabled={index === 0} onClick={() => setIndex((value) => value - 1)}>上一张</button><button type="button" disabled={index === photos.length - 1} onClick={() => setIndex((value) => value + 1)}>下一张</button></div>}
      </div>
    </div>, document.body,
  );
}

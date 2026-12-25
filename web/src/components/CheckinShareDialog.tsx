import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { CheckinRecord } from '../checkin/model';
import { checkinShareFileName, createCheckinShareCard, formatCheckinShareText } from '../checkin/share';
import '../styles/checkin-share.css';

interface ShareCard {
  record: CheckinRecord;
  url: string;
  file: File | null;
}

export function CheckinShareDialog({ record, onClose }: { record: CheckinRecord; onClose: () => void }) {
  const [card, setCard] = useState<ShareCard | null>(null);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [retry, setRetry] = useState(0);
  const [sharing, setSharing] = useState(false);
  const [showText, setShowText] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const mountedRef = useRef(false);
  const generationRef = useRef(0);
  const shareBusyRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const descriptionId = useId();
  const currentCard = card?.record === record ? card : null;
  const plainText = formatCheckinShareText(record);

  useEffect(() => {
    mountedRef.current = true;
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = Array.from(dialogRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], input:not([disabled]), textarea:not([disabled]), summary, [tabindex="0"]',
      ) ?? []).filter((element) => element.getClientRects().length > 0);
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) { event.preventDefault(); dialogRef.current?.focus(); return; }
      if (event.shiftKey && (document.activeElement === first || !dialogRef.current?.contains(document.activeElement))) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !dialogRef.current?.contains(document.activeElement))) {
        event.preventDefault(); first.focus();
      }
    };
    document.addEventListener('keydown', keydown, true);
    return () => {
      mountedRef.current = false;
      generationRef.current++;
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', keydown, true);
      if (trigger?.isConnected) trigger.focus();
    };
  }, []);

  useEffect(() => {
    const generation = ++generationRef.current;
    let disposed = false;
    let objectUrl: string | null = null;
    setCard(null);
    setError('');
    setFeedback('');
    setShowText(false);
    setSharing(false);
    shareBusyRef.current = false;
    const current = () => mountedRef.current && !disposed && generationRef.current === generation;
    void createCheckinShareCard(record).then((blob) => {
      if (!current()) return;
      objectUrl = URL.createObjectURL(blob);
      const file = typeof File === 'function' ? new File([blob], checkinShareFileName(record), { type: 'image/png' }) : null;
      setCard({ record, url: objectUrl, file });
    }).catch((cause: unknown) => {
      if (current()) setError(cause instanceof Error ? cause.message : '分享图尚未生成，请重试。');
    });
    return () => {
      disposed = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [record, retry]);

  useEffect(() => {
    if (showText) { textRef.current?.focus(); textRef.current?.select(); }
  }, [showText]);

  let canShareFile = false;
  if (currentCard?.file && typeof navigator.canShare === 'function' && typeof navigator.share === 'function') {
    try { canShareFile = navigator.canShare({ files: [currentCard.file] }); } catch { /* Download remains available. */ }
  }

  const copyText = async () => {
    const generation = generationRef.current;
    try {
      if (!navigator.clipboard?.writeText) throw new Error('剪贴板不可用');
      await navigator.clipboard.writeText(plainText);
      if (mountedRef.current && generation === generationRef.current) setFeedback('游记文字已复制，可粘贴到你选择的应用。');
    } catch {
      if (mountedRef.current && generation === generationRef.current) {
        setShowText(true);
        setFeedback('当前浏览器无法自动复制，请从下方文本框中手动复制。');
      }
    }
  };

  const shareFile = async () => {
    if (!currentCard?.file || !canShareFile || shareBusyRef.current) return;
    const generation = generationRef.current;
    shareBusyRef.current = true;
    setSharing(true);
    setFeedback('');
    try {
      // The PNG already exists: share is called directly from this button gesture.
      await navigator.share({ files: [currentCard.file], title: record.title?.trim() || record.landmark.name });
      if (mountedRef.current && generation === generationRef.current) setFeedback('已交给系统分享功能处理，是否发送以所选应用为准。');
    } catch (cause) {
      if (!mountedRef.current || generation !== generationRef.current) return;
      if (!(cause instanceof Error && cause.name === 'AbortError')) {
        setFeedback('系统分享暂不可用，请下载图片后自行转发。');
      }
    } finally {
      if (mountedRef.current && generation === generationRef.current) {
        shareBusyRef.current = false;
        setSharing(false);
      }
    }
  };

  return createPortal(
    <div className="checkin-share-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="checkin-share-dialog" ref={dialogRef} role="dialog" aria-modal="true" aria-label="分享图文" aria-describedby={descriptionId} tabIndex={-1}>
        <div className="checkin-share-heading"><div><h2>分享图文</h2><p>{record.landmark.name} · {record.visitedOn}</p></div><button className="checkin-share-close" ref={closeRef} type="button" onClick={onClose} aria-label="关闭分享图文">✕</button></div>
        <p className="checkin-share-explanation" id={descriptionId}>生成图片后可自行发送；尚未公开发布。分享图不包含你的定位坐标或核验距离。</p>
        <div className={`checkin-share-preview${currentCard ? ' has-card' : ''}`} aria-busy={!currentCard && !error}>
          {currentCard ? <img src={currentCard.url} alt={`${record.landmark.name}的旅行图文分享卡预览`} onError={() => { setCard(null); setError('分享图片预览失败，请重新生成，或复制游记文字自行分享。'); }} />
            : error ? <div className="checkin-share-error" role="alert"><strong>分享图尚未生成</strong><p>{error}</p><button type="button" onClick={() => setRetry((value) => value + 1)}>重新生成</button></div>
              : <p className="checkin-share-loading" role="status">正在本机生成分享图片…</p>}
        </div>
        <div className="checkin-share-actions">
          {currentCard ? <a className="checkin-share-primary" href={currentCard.url} download={checkinShareFileName(record)} onClick={() => setFeedback('图片保存已发起，请在浏览器下载记录中确认。')}>下载 PNG 图片</a> : <button className="checkin-share-primary" type="button" disabled>下载 PNG 图片</button>}
          <button type="button" onClick={() => { void copyText(); }}>复制游记文字</button>
          {canShareFile && <button type="button" disabled={sharing} onClick={() => { void shareFile(); }}>{sharing ? '系统分享中…' : '使用系统分享'}</button>}
        </div>
        <p className="checkin-share-explanation">保存图片后，可在微信等应用中自行选择并发送。{currentCard && !canShareFile && '当前浏览器不支持图片系统分享，请使用下载图片。'}</p>
        <button className="checkin-share-text-toggle" type="button" onClick={() => setShowText((value) => !value)} aria-expanded={showText}>{showText ? '收起游记文字' : '查看可复制的游记文字'}</button>
        {showText && <label className="checkin-share-text"><span>游记纯文本</span><textarea ref={textRef} readOnly rows={7} value={plainText} /></label>}
        {feedback && <p className="checkin-share-feedback" role="status" aria-live="polite">{feedback}</p>}
      </div>
    </div>,
    document.body,
  );
}

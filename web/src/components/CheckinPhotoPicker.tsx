import { useEffect, useRef, useState } from 'react';
import type { CheckinPhotoDraft } from '../checkin/model';
import { prepareCheckinPhotos } from '../checkin/photos';
import { CheckinPhotoGallery } from './CheckinPhotoGallery';

const PHOTO_LIMIT = 6;

export function CheckinPhotoPicker({ photos, onChange, scopeKey, disabled = false, onBusyChange }: {
  photos: readonly CheckinPhotoDraft[];
  onChange: (photos: CheckinPhotoDraft[]) => void;
  scopeKey: string;
  disabled?: boolean;
  onBusyChange?: (busy: boolean) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const operationRef = useRef(0);
  const busyRef = useRef(false);
  const scopeRef = useRef(scopeKey);
  const disabledRef = useRef(disabled);
  const callbacksRef = useRef({ onChange, onBusyChange });
  scopeRef.current = scopeKey;
  disabledRef.current = disabled;
  callbacksRef.current = { onChange, onBusyChange };
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);

  useEffect(() => {
    operationRef.current++;
    busyRef.current = false;
    setBusy(false);
    setError('');
    setProgress('');
    setPreviewIndex(null);
    callbacksRef.current.onBusyChange?.(false);
    return () => { operationRef.current++; busyRef.current = false; callbacksRef.current.onBusyChange?.(false); };
  }, [scopeKey]);

  useEffect(() => {
    if (!photos.length && !busy) setProgress('');
  }, [photos.length, busy]);

  const choose = async (files: readonly File[]) => {
    if (!files.length || disabledRef.current || busyRef.current) return;
    if (files.length + photos.length > PHOTO_LIMIT) {
      setError(`每篇最多 ${PHOTO_LIMIT} 张照片，还可以添加 ${Math.max(0, PHOTO_LIMIT - photos.length)} 张。原有照片已保留。`);
      return;
    }
    const operation = ++operationRef.current;
    const scope = scopeKey;
    const existing = photos.slice();
    const current = () => operation === operationRef.current && scope === scopeRef.current;
    busyRef.current = true;
    setBusy(true);
    setError('');
    callbacksRef.current.onBusyChange?.(true);
    try {
      const prepared: CheckinPhotoDraft[] = [];
      for (let index = 0; index < files.length; index++) {
        if (!current()) return;
        setProgress(`正在处理照片 ${index + 1}/${files.length}，请稍候…`);
        prepared.push(...await prepareCheckinPhotos([files[index]]));
      }
      if (!current() || disabledRef.current) return;
      callbacksRef.current.onChange([...existing, ...prepared]);
      setProgress(`已添加 ${prepared.length} 张照片，第一张将作为封面。`);
    } catch (failure) {
      if (current()) { setProgress(''); setError(`照片未添加：${failure instanceof Error ? failure.message : '处理失败，请重试'}。已有照片和文字均已保留。`); }
    } finally {
      if (current()) {
        busyRef.current = false;
        setBusy(false);
        callbacksRef.current.onBusyChange?.(false);
      }
    }
  };

  const locked = disabled || busy;
  return (
    <section className="checkin-photo-picker" aria-label="添加风景照片">
      <div className="checkin-photo-picker-heading"><span>风景相册 <small>{photos.length}/{PHOTO_LIMIT}</small></span><button type="button" className="btn-plain" disabled={locked || photos.length >= PHOTO_LIMIT} onClick={() => inputRef.current?.click()}>{busy ? '处理照片中…' : '＋ 添加照片'}</button></div>
      <input ref={inputRef} className="checkin-file-input" type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" multiple disabled={locked} onChange={(event) => { const files = Array.from(event.currentTarget.files ?? []); if (!files.length) return; event.currentTarget.value = ''; void choose(files); }} />
      <p className="checkin-muted">选填，最多 6 张。支持 JPG / PNG / WebP，单张原图不超过 12 MB；会压缩后保存在本机，不自动上传。动画会保存为静态照片。</p>
      {progress && <p className="checkin-photo-progress" role="status" aria-live="polite">{progress}</p>}
      {error && <p className="checkin-storage-error" role="alert">{error}</p>}
      {!!photos.length && <div className="checkin-photo-draft-grid">{photos.map((photo, index) => <div className="checkin-photo-draft" key={photo.id}>
        <button type="button" className="checkin-photo-preview" onClick={() => setPreviewIndex(index)} aria-label={`预览第 ${index + 1} 张照片`}><img src={photo.dataUrl} alt={photo.caption || `待保存的风景照片 ${index + 1}`} />{index === 0 && <span>封面</span>}</button>
        <div className="checkin-photo-draft-actions"><button type="button" disabled={locked || index === 0} onClick={() => callbacksRef.current.onChange([photo, ...photos.filter((_, position) => position !== index)])}>{index === 0 ? '当前封面' : '设为封面'}</button><button type="button" disabled={locked} aria-label={`移除第 ${index + 1} 张照片`} onClick={() => callbacksRef.current.onChange(photos.filter((_, position) => position !== index))}>移除</button></div>
        <label className="checkin-photo-caption-field"><span>照片说明 <small>{photo.caption.length}/120</small></span><textarea rows={2} maxLength={120} disabled={locked} value={photo.caption} placeholder="这张照片里的故事（选填）" onChange={(event) => callbacksRef.current.onChange(photos.map((item, position) => position === index ? { ...item, caption: event.target.value } : item))} /></label>
      </div>)}</div>}
      {previewIndex !== null && <CheckinPhotoGallery photos={photos} initialIndex={previewIndex} title="待保存的风景相册" onClose={() => setPreviewIndex(null)} />}
    </section>
  );
}

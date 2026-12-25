import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { CheckinPhotoDraft, CheckinRecord } from '../checkin/model';
import { readCheckinPhoto, updateCheckin, useCheckinError } from '../checkin/store';
import { CheckinPhotoPicker } from './CheckinPhotoPicker';
import { lockCheckinPageScroll } from './CheckinPhotoGallery';

export function CheckinJournalEditor({ record, onClose }: { record: CheckinRecord; onClose: () => void }) {
  const storageError = useCheckinError();
  const [title, setTitle] = useState(record.title ?? '');
  const [note, setNote] = useState(record.note);
  const [photos, setPhotos] = useState<CheckinPhotoDraft[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const epochRef = useRef(0);
  const saveRef = useRef(false);
  const photoBusyRef = useRef(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const recordIdRef = useRef(record.id);
  recordIdRef.current = record.id;

  useEffect(() => {
    const epoch = ++epochRef.current;
    setLoading(true);
    setLoadFailed(false);
    setError('');
    void Promise.all((record.photos ?? []).map(async (photo) => ({ ...photo, dataUrl: await readCheckinPhoto(photo.id) }))).then((drafts) => {
      if (epoch !== epochRef.current || recordIdRef.current !== record.id) return;
      setPhotos(drafts);
      setLoading(false);
    }).catch((failure) => {
      if (epoch !== epochRef.current || recordIdRef.current !== record.id) return;
      setLoadFailed(true);
      setLoading(false);
      setError(`照片读取失败：${failure instanceof Error ? failure.message : '请重试'}。尚未修改这篇游记。`);
    });
    return () => { epochRef.current++; };
  }, [record.id, record.photos, loadAttempt]);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const releaseScroll = lockCheckinPageScroll();
    dialogRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (document.querySelector('.checkin-gallery-backdrop')) return;
      if (event.key === 'Escape' && !saveRef.current) { event.preventDefault(); event.stopPropagation(); closeRef.current(); }
      if (event.key === 'Tab') {
        const nodes = dialogRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled):not([type="file"]), textarea:not(:disabled), [tabindex="0"]');
        if (!nodes?.length) { event.preventDefault(); return; }
        const first = nodes[0];
        const last = nodes[nodes.length - 1];
        if (event.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('keydown', onKey, true); releaseScroll(); previous?.focus(); };
  }, []);

  const save = async () => {
    if (saveRef.current || photoBusyRef.current || loading || loadFailed || storageError) return;
    saveRef.current = true;
    setSaving(true);
    setError('');
    const epoch = epochRef.current;
    const id = record.id;
    const draft = { title: title.trim(), note: note.trim(), photos: photos.map((photo) => ({ ...photo })) };
    try {
      await updateCheckin(id, draft);
      if (epoch === epochRef.current && id === recordIdRef.current) closeRef.current();
    } catch (failure) {
      if (epoch === epochRef.current && id === recordIdRef.current) setError(`保存失败：${failure instanceof Error ? failure.message : '请重试'}。文字与照片草稿已保留。`);
    } finally {
      if (epoch === epochRef.current && id === recordIdRef.current) { saveRef.current = false; setSaving(false); }
    }
  };

  return createPortal(<div className="checkin-journal-backdrop"><div className="checkin-journal-dialog" role="dialog" aria-modal="true" aria-label="编辑打卡图文" tabIndex={-1} ref={dialogRef}>
    <div className="checkin-journal-heading"><div><h2>编辑图文游记</h2><p>{record.landmark.name} · {record.visitedOn}</p></div><button type="button" className="panel-collapse" disabled={saving} aria-label="关闭图文编辑" onClick={onClose}>✕</button></div>
    <p className="checkin-explanation">修改标题、照片和游记内容；原有到访日期与核验方式会保留。内容仅保存到本机。</p>
    {storageError && <p className="checkin-storage-error" role="alert">{storageError}。暂时无法写入，请先备份现有记录。</p>}
    {loading && <p className="checkin-photo-progress" role="status">正在读取这篇游记的照片…</p>}
    {error && <p className="checkin-storage-error" role="alert">{error}</p>}
    {loadFailed && <button type="button" className="btn-plain" onClick={() => setLoadAttempt((value) => value + 1)}>重试读取照片</button>}
    <label className="checkin-field"><span>游记标题 <small>选填 · {title.length}/80</small></span><input type="text" maxLength={80} disabled={saving || loading || loadFailed} value={title} placeholder="给这段风景取个名字" onChange={(event) => setTitle(event.target.value)} /></label>
    <label className="checkin-field"><span>游记正文 <small>{note.length}/2000</small></span><textarea rows={7} maxLength={2000} disabled={saving || loading || loadFailed} value={note} placeholder="写下心情、眼前的风景，或想分享的小攻略…" onChange={(event) => setNote(event.target.value)} /></label>
    {!loading && !loadFailed && <CheckinPhotoPicker scopeKey={`edit-${record.id}`} photos={photos} onChange={setPhotos} disabled={saving} onBusyChange={(value) => { photoBusyRef.current = value; setPhotoBusy(value); }} />}
    <div className="checkin-journal-save"><button type="button" className="btn checkin-primary" disabled={saving || photoBusy || loading || loadFailed || Boolean(storageError)} onClick={() => { void save(); }}>{saving ? '正在保存到本机…' : photoBusy ? '照片处理中…' : '保存图文到本机'}</button><button type="button" className="btn-plain" disabled={saving} onClick={onClose}>取消</button></div>
  </div></div>, document.body);
}

import { useEffect, useMemo, useRef, useState } from 'react';
import { PanelResizer, usePanelResize } from './PanelResizer';
import { PanelDragHandle } from './PanelDrag';
import { api } from '../api/client';
import { dispatch, getState } from '../store/useStore';
import { captureRegionNavigation } from '../store/regionNavigation';
import { toast } from '../store/toast';
import { exportCheckins, importCheckins, removeCheckin, useCheckinError, useCheckins } from '../checkin/store';
import { localDay } from '../checkin/model';
import type { CheckinRecord } from '../checkin/model';
import { CheckinPhotoGallery, CheckinPhotoImage } from './CheckinPhotoGallery';
import { CheckinJournalEditor } from './CheckinJournalEditor';
import { CheckinShareDialog } from './CheckinShareDialog';
import '../styles/checkin.css';

type Filter = 'all' | 'nearby' | 'manual';
const MAX_BACKUP_FILE_BYTES = 60 * 1024 * 1024;

function downloadBackup(raw: string): void {
  const url = URL.createObjectURL(new Blob([raw], { type: 'application/json;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `地标打卡-图文备份-${localDay()}.json`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function CheckinPanel({ onClose }: { onClose: () => void }) {
  const rz = usePanelResize({ selector: '.checkin-panel', anchor: 'top' });
  const records = useCheckins();
  const storageError = useCheckinError();
  const [filter, setFilter] = useState<Filter>('all');
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deletedRecord, setDeletedRecord] = useState<CheckinRecord | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [backupMode, setBackupMode] = useState<'export' | 'import' | null>(null);
  const [backupText, setBackupText] = useState('');
  const [showBackupText, setShowBackupText] = useState(false);
  const [importFileName, setImportFileName] = useState('');
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState('');
  const [editRecord, setEditRecord] = useState<CheckinRecord | null>(null);
  const [shareRecord, setShareRecord] = useState<CheckinRecord | null>(null);
  const [galleryRecord, setGalleryRecord] = useState<CheckinRecord | null>(null);
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(() => new Set());
  const fileInputRef = useRef<HTMLInputElement>(null);
  const requestRef = useRef(0);
  const operationRef = useRef(0);
  const mountedRef = useRef(false);
  const closedRef = useRef(false);
  const busyRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    closedRef.current = false;
    return () => { mountedRef.current = false; requestRef.current++; operationRef.current++; };
  }, []);

  const ordered = useMemo(() => records.slice().sort((a, b) => b.visitedOn.localeCompare(a.visitedOn) || b.createdAt - a.createdAt), [records]);
  const visible = ordered.filter((record) => filter === 'all' || record.kind === filter);
  const landmarkCount = new Set(records.map((record) => record.landmark.id)).size;
  const photoCount = records.reduce((sum, record) => sum + (record.photos?.length ?? 0), 0);
  const close = () => { closedRef.current = true; requestRef.current++; operationRef.current++; onClose(); };
  const beginOperation = (label: string) => {
    if (busyRef.current) return null;
    busyRef.current = true;
    setBusy(label);
    const operation = ++operationRef.current;
    const current = () => mountedRef.current && !closedRef.current && operation === operationRef.current;
    return { current, end: () => { if (current()) { busyRef.current = false; setBusy(''); } } };
  };

  const openDetail = async (record: CheckinRecord) => {
    const request = ++requestRef.current;
    const stillCurrent = captureRegionNavigation();
    setOpeningId(record.id);
    try {
      const attraction = await api.getAttraction(record.landmark.id);
      if (!mountedRef.current || closedRef.current || request !== requestRef.current || !stillCurrent()) return;
      if (window.matchMedia('(max-width: 768px)').matches) {
        window.dispatchEvent(new CustomEvent('travelmap:mobile-tool', { detail: 'detail' }));
        if (getState().measureMode) dispatch({ type: 'SET_MEASURE_MODE', on: false });
      }
      dispatch({ type: 'SELECT_ATTRACTION', attraction });
      dispatch({ type: 'MAP_FOCUS', center: attraction.location, zoom: 12 });
      close();
    } catch {
      if (mountedRef.current && !closedRef.current && request === requestRef.current && stillCurrent()) toast.err('地点详情暂时无法加载，打卡记录仍然保留');
    } finally {
      if (mountedRef.current && !closedRef.current && request === requestRef.current) setOpeningId(null);
    }
  };

  const remove = async (id: string) => {
    if (storageError) return;
    const operation = beginOperation('正在删除记录…');
    if (!operation) return;
    const target = records.find((record) => record.id === id);
    try {
      await removeCheckin(id);
      if (!operation.current()) return;
      setDeletedRecord(target ?? null);
      setDeleteId(null);
      setFeedback('这条图文打卡已删除，关闭面板前可以撤销最近一次删除。');
    } catch (error) {
      if (operation.current()) setFeedback(`删除失败：${error instanceof Error ? error.message : '请重试'}`);
    } finally { operation.end(); }
  };

  const undoRemove = async () => {
    if (!deletedRecord || storageError) return;
    const operation = beginOperation('正在恢复图文记录…');
    if (!operation) return;
    const target = deletedRecord;
    try {
      await importCheckins(JSON.stringify({ v: 1, items: [target] }));
      if (!operation.current()) return;
      setDeletedRecord(null);
      setFeedback('打卡、图文与照片已恢复。');
    } catch (error) {
      if (operation.current()) setFeedback(`恢复失败：${error instanceof Error ? error.message : '请重试'}。仍可重试撤销。`);
    } finally { operation.end(); }
  };

  const exportBackup = async () => {
    const operation = beginOperation('正在打包图文和照片，请稍候…');
    if (!operation) return;
    setFeedback('');
    try {
      const raw = await exportCheckins();
      if (!operation.current()) return;
      setBackupText(raw);
      setBackupMode('export');
      setShowBackupText(false);
      downloadBackup(raw);
      setFeedback('已生成完整 JSON 备份并发起下载，包含图文与照片。请在浏览器下载列表中确认文件已保存。');
    } catch (error) {
      if (operation.current()) setFeedback(`备份未完成：${error instanceof Error ? error.message : '请重试'}。现有记录没有修改。`);
    } finally { operation.end(); }
  };

  const beginImport = () => {
    if (busyRef.current) return;
    setBackupText('');
    setImportFileName('');
    setBackupMode('import');
    setShowBackupText(false);
    setFeedback('');
  };

  const readBackupFile = async (file: File) => {
    const operation = beginOperation('正在读取备份文件…');
    if (!operation) return;
    try {
      if (file.size > MAX_BACKUP_FILE_BYTES) throw new Error('备份文件超过 60 MB，请使用较小的打卡备份');
      const raw = await file.text();
      if (!operation.current()) return;
      setBackupText(raw);
      setImportFileName(file.name);
      setShowBackupText(false);
      setFeedback('备份文件已读入，点击“合并到我的打卡”后才会写入。');
    } catch (error) {
      if (operation.current()) setFeedback(`读取文件失败：${error instanceof Error ? error.message : '请重试'}。原有记录和已填内容已保留。`);
    } finally { operation.end(); }
  };

  const copyBackup = async () => {
    const operation = beginOperation('正在复制备份…');
    if (!operation) return;
    try {
      await navigator.clipboard.writeText(backupText);
      if (operation.current()) setFeedback('完整备份已复制，包含照片。建议同时保存下载的 JSON 文件。');
    } catch {
      if (operation.current()) {
        if (backupText.length < 1024 * 1024) setShowBackupText(true);
        setFeedback('当前浏览器无法自动复制。请下载 JSON 文件，或点“展开备份文本”后手动全选复制。');
      }
    } finally { operation.end(); }
  };

  const restore = async () => {
    if (storageError) return;
    if (!backupText.trim()) { setFeedback('请先选择 JSON 备份文件，或粘贴之前的备份内容。'); return; }
    const operation = beginOperation('正在校验并合并照片与记录，请勿重复操作…');
    if (!operation) return;
    const raw = backupText;
    try {
      const added = await importCheckins(raw);
      if (!operation.current()) return;
      setFeedback(`备份已合并，新增 ${added} 条记录；同地点同日期自动去重。`);
      setBackupMode(null);
      setBackupText('');
      setImportFileName('');
    } catch (error) {
      if (operation.current()) setFeedback(`恢复失败：${error instanceof Error ? error.message : '备份内容无效'}。备份输入已保留，请检查后重试。`);
    } finally { operation.end(); }
  };

  const toggleExpanded = (id: string) => setExpandedIds((previous) => {
    const next = new Set(previous);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  return (
    <div className="panel trip-panel checkin-panel" role="dialog" aria-label="我的打卡与图文游记" style={rz.style} data-panel-size={rz.size} data-panel-dragging={rz.dragging ? '1' : '0'}>
      <PanelResizer {...rz.resizerProps} />
      <div className="panel-title"><span>我的打卡 · 风景游记</span><button className="panel-collapse" type="button" onClick={close} title="关闭" aria-label="关闭我的打卡面板">✕</button></div>
      <div className="checkin-stats"><div><strong>{landmarkCount}</strong><span>到访地标</span></div><div><strong>{records.length}</strong><span>图文记录</span></div><div><strong>{photoCount}</strong><span>风景照片</span></div></div>
      <p className="checkin-explanation">图文与照片保存在当前浏览器，尚未公开发布。更换设备、浏览器或清除网站数据前，请下载完整备份。</p>
      {storageError && <p className="checkin-storage-error" role="alert">{storageError}。已暂停保存、删除和合并恢复，避免覆盖现有数据；仍可尝试下载备份。</p>}
      <div className="checkin-filters" role="group" aria-label="按打卡方式筛选">
        {([{ key: 'all', label: '全部' }, { key: 'nearby', label: '附近核验' }, { key: 'manual', label: '手动记录' }] as const).map(({ key, label }) => <button type="button" key={key} className={filter === key ? 'on' : ''} aria-pressed={filter === key} onClick={() => { setFilter(key); setDeleteId(null); }}>{label}</button>)}
      </div>
      <div className="checkin-backup-actions"><button className="btn-plain" type="button" disabled={Boolean(busy)} onClick={() => { void exportBackup(); }}>下载完整备份</button><button className="btn-plain" type="button" disabled={Boolean(busy)} onClick={beginImport}>合并恢复</button></div>
      {backupMode && <section className="checkin-backup" aria-label={backupMode === 'export' ? '打卡图文备份' : '恢复打卡图文备份'}>
        {backupMode === 'export' ? <>
          <h3>包含照片的完整备份</h3><p className="checkin-explanation">JSON 文件同时保存到访记录、游记正文和照片。下载后可在另一台电脑导入；不会上传到服务器。</p>
          <div className="checkin-actions"><button type="button" className="btn checkin-primary" disabled={Boolean(busy)} onClick={() => { try { downloadBackup(backupText); } catch { setFeedback('下载未能发起，请尝试复制备份内容。'); } }}>再次下载 JSON</button><button type="button" className="btn-plain" disabled={Boolean(busy)} onClick={() => { void copyBackup(); }}>复制备份内容</button></div>
          <button className="checkin-text-toggle" type="button" disabled={Boolean(busy)} onClick={() => setShowBackupText((value) => !value)}>{showBackupText ? '收起备份文本' : '展开备份文本（含照片时可能很长）'}</button>
          {showBackupText && <label className="checkin-field"><span>可手动全选复制</span><textarea rows={6} readOnly value={backupText} spellCheck={false} /></label>}
        </> : <>
          <h3>合并恢复图文与照片</h3>
          <input className="checkin-file-input" ref={fileInputRef} type="file" accept=".json,application/json" disabled={Boolean(busy)} onChange={(event) => { const file = event.currentTarget.files?.[0]; if (!file) return; event.currentTarget.value = ''; void readBackupFile(file); }} />
          <button className="btn-plain" type="button" disabled={Boolean(busy)} onClick={() => fileInputRef.current?.click()}>选择 JSON 备份文件</button>
          {importFileName && <p className="checkin-selected-file">已选择：{importFileName}</p>}
          <button className="checkin-text-toggle" type="button" disabled={Boolean(busy)} onClick={() => setShowBackupText((value) => !value)}>{showBackupText ? '收起文本输入' : '或粘贴以前的 JSON 备份'}</button>
          {showBackupText && <label className="checkin-field"><span>粘贴备份 JSON（兼容旧版）</span><textarea rows={5} disabled={Boolean(busy)} value={backupText} onChange={(event) => { setBackupText(event.target.value); setImportFileName(''); }} spellCheck={false} placeholder="将旧版或新版打卡 JSON 粘贴到这里" /></label>}
          <p className="checkin-explanation">只合并有效记录，不清空现有打卡。导入的附近核验标记属于备份信息，不是本次实时核验。</p>
          <button className="btn checkin-primary" type="button" disabled={Boolean(busy) || Boolean(storageError) || !backupText.trim()} onClick={() => { void restore(); }}>合并到我的打卡</button>
        </>}
        <button className="checkin-text-toggle" type="button" disabled={Boolean(busy)} onClick={() => { setBackupMode(null); setBackupText(''); setImportFileName(''); }}>收起备份区域</button>
      </section>}
      {busy && <p className="checkin-photo-progress" role="status" aria-live="polite">{busy}</p>}
      {feedback && <p className="checkin-feedback" role="status" aria-live="polite">{feedback}</p>}
      {deletedRecord && <button className="btn-plain" type="button" disabled={Boolean(storageError) || Boolean(busy)} onClick={() => { void undoRemove(); }}>撤销删除：{deletedRecord.landmark.name}</button>}
      {!records.length ? <div className="checkin-empty"><span className="checkin-empty-mark" aria-hidden="true">◎</span><h3>把到过的地方，写成自己的风景册</h3><ol><li>在地图中找到一个地标，打开详情。</li><li>定位核验，或手动补记到访日期。</li><li>添加风景照片与游记，保存到本机。</li></ol><p>之后随时编辑图文、查看相册和生成分享图。</p></div> : !visible.length ? <p className="trip-empty">还没有这种方式的打卡，试试切换筛选。</p> : <div className="checkin-record-list">{visible.map((record) => <article className="checkin-record checkin-journal-record" key={record.id}>
        {!!record.photos?.length && <button type="button" className="checkin-record-cover" aria-label={`查看${record.landmark.name}的 ${record.photos.length} 张风景照片`} onClick={() => setGalleryRecord(record)}><CheckinPhotoImage photo={record.photos[0]} alt={record.photos[0].caption || `${record.landmark.name}游记封面`} /><span>{record.photos.length} 张照片 · 查看相册</span></button>}
        <div className="checkin-record-top"><span className={`checkin-badge ${record.kind}`}>{record.kind === 'nearby' ? '附近核验' : '手动记录'}</span><time dateTime={record.visitedOn}>{record.visitedOn}</time></div>
        <h3>{record.title || record.landmark.name}</h3>
        {record.title && <p className="checkin-record-place">{record.landmark.name}</p>}
        {record.kind === 'nearby' && record.verification && <p className="checkin-muted">保存时距记录点约 {Math.round(record.verification.distanceMeters)} 米 · 精度 ±{Math.ceil(record.verification.accuracyMeters)} 米</p>}
        {record.note && <><p className={`checkin-record-note${expandedIds.has(record.id) ? ' expanded' : (record.note.length > 160 || record.note.split('\n').length > 4) ? ' collapsed' : ''}`}>{record.note}</p>{(record.note.length > 160 || record.note.split('\n').length > 4) && <button type="button" className="checkin-text-toggle" onClick={() => toggleExpanded(record.id)}>{expandedIds.has(record.id) ? '收起全文' : '展开全文'}</button>}</>}
        {deleteId === record.id ? <div className="checkin-delete-confirm"><p>删除这条图文打卡？关闭面板前可以撤销最近一次删除。</p><div className="checkin-actions"><button type="button" className="btn-danger" disabled={Boolean(storageError) || Boolean(busy)} onClick={() => { void remove(record.id); }}>确认删除</button><button type="button" className="btn-plain" disabled={Boolean(busy)} onClick={() => setDeleteId(null)}>取消</button></div></div> : <div className="checkin-record-actions"><div className="checkin-record-tools"><button className="btn-plain" type="button" disabled={Boolean(busy)} onClick={() => setEditRecord(record)}>编辑图文</button><button className="btn-plain" type="button" disabled={Boolean(busy)} onClick={() => setShareRecord(record)}>分享图文</button><button className="btn-plain" type="button" disabled={openingId === record.id || Boolean(busy)} onClick={() => { void openDetail(record); }}>{openingId === record.id ? '加载中…' : '查看地点'}</button></div><button className="checkin-delete" type="button" disabled={Boolean(storageError) || Boolean(busy)} aria-label={`删除${record.landmark.name} ${record.visitedOn}的图文打卡`} onClick={() => setDeleteId(record.id)}>删除</button></div>}
      </article>)}</div>}
      <p className="checkin-footer-note">附近核验基于单次定位与记录点距离，不作为到访证明。照片与游记属于本机私人记录。</p>
      {editRecord && <CheckinJournalEditor key={editRecord.id} record={editRecord} onClose={() => setEditRecord(null)} />}
      {shareRecord && <CheckinShareDialog record={shareRecord} onClose={() => setShareRecord(null)} />}
      {galleryRecord && <CheckinPhotoGallery photos={galleryRecord.photos ?? []} title={galleryRecord.title || galleryRecord.landmark.name} onClose={() => setGalleryRecord(null)} />}
    </div>
  );
}
<PanelDragHandle id="checkin" handle=".panel-title" label="我的打卡" />

import { useEffect, useRef, useState } from 'react';
import type { CheckinLandmark, CheckinPhotoDraft, CheckinRecord } from '../checkin/model';
import { localDay } from '../checkin/model';
import { saveCheckin, useCheckinError, useCheckins } from '../checkin/store';
import { CHECKIN_RADIUS_METERS, evaluateProximity } from '../checkin/geo';
import type { PositionFix, ProximityResult } from '../checkin/geo';
import { CheckinPhotoPicker } from './CheckinPhotoPicker';
import '../styles/checkin.css';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : '保存失败，请重试';
}

export function LandmarkCheckin({ landmark }: { landmark: CheckinLandmark }) {
  const records = useCheckins();
  const storageError = useCheckinError();
  const [locating, setLocating] = useState(false);
  const [fix, setFix] = useState<PositionFix | null>(null);
  const [result, setResult] = useState<ProximityResult | null>(null);
  const [message, setMessage] = useState('');
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [photos, setPhotos] = useState<CheckinPhotoDraft[]>([]);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [visitedOn, setVisitedOn] = useState(() => localDay());
  const [saving, setSaving] = useState(false);
  const requestRef = useRef(0);
  const saveRequestRef = useRef(0);
  const savingRef = useRef(false);
  const photoBusyRef = useRef(false);
  const mountedRef = useRef(false);
  const landmarkKey = `${landmark.id}|${landmark.location[0]}|${landmark.location[1]}`;
  const landmarkKeyRef = useRef(landmarkKey);
  landmarkKeyRef.current = landmarkKey;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestRef.current++;
      saveRequestRef.current++;
    };
  }, []);

  useEffect(() => {
    requestRef.current++;
    saveRequestRef.current++;
    savingRef.current = false;
    photoBusyRef.current = false;
    setLocating(false);
    setSaving(false);
    setPhotoBusy(false);
    setFix(null);
    setResult(null);
    setMessage('');
    setTitle('');
    setNote('');
    setPhotos([]);
    setVisitedOn(localDay());
  }, [landmarkKey]);

  const latest = records
    .filter((record) => record.landmark.id === landmark.id)
    .slice()
    .sort((a, b) => b.visitedOn.localeCompare(a.visitedOn) || b.createdAt - a.createdAt)[0];

  const locate = () => {
    const request = ++requestRef.current;
    const key = landmarkKey;
    const current = () => mountedRef.current && request === requestRef.current && landmarkKeyRef.current === key;
    setFix(null);
    setResult(null);
    setMessage('');
    if (!window.isSecureContext) {
      setMessage('当前地址无法使用定位，请通过 HTTPS 或本机 localhost 打开。也可以手动记录到访。');
      return;
    }
    if (!navigator.geolocation) {
      setMessage('当前浏览器不支持定位，可以使用“手动记录到访”。');
      return;
    }
    setLocating(true);
    try {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          if (!current()) return;
          const nextFix: PositionFix = {
            longitude: position.coords.longitude,
            latitude: position.coords.latitude,
            accuracy: position.coords.accuracy,
            timestamp: position.timestamp,
          };
          setFix(nextFix);
          setResult(evaluateProximity(landmark.location, nextFix));
          setLocating(false);
        },
        (error) => {
          if (!current()) return;
          setLocating(false);
          setMessage(error.code === 1
            ? '定位权限未开启。可以在浏览器地址栏授权后重试，或手动记录到访。'
            : error.code === 3
              ? '定位超时，尚未记录打卡。可以到开阔处重试，或手动记录到访。'
              : '暂时无法获取位置，尚未记录打卡。请稍后重试，或手动记录到访。');
        },
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
      );
    } catch {
      if (!current()) return;
      setLocating(false);
      setMessage('定位请求未能发起，请检查浏览器权限，或手动记录到访。');
    }
  };

  const cancelLocate = () => {
    requestRef.current++;
    setLocating(false);
    setFix(null);
    setResult(null);
    setMessage('已取消本次核验，未保存打卡。');
  };

  const save = async (nearby: boolean) => {
    if (savingRef.current || photoBusyRef.current || storageError) return;
    setMessage('');
    let verification: CheckinRecord['verification'];
    if (nearby) {
      if (!fix) {
        setMessage('请先定位核验，再保存记录。');
        return;
      }
      const checked = evaluateProximity(landmark.location, fix);
      setResult(checked);
      if (checked.status !== 'nearby' || checked.distanceMeters === undefined || checked.accuracyMeters === undefined) {
        setMessage('本次核验已失效或不满足附近条件，请重新定位。');
        setFix(null);
        return;
      }
      verification = {
        distanceMeters: checked.distanceMeters,
        accuracyMeters: checked.accuracyMeters,
        radiusMeters: checked.radiusMeters,
        verifiedAt: fix.timestamp,
        coordinateMethod: 'wgs84-to-gcj02-approx' as const,
      };
    }
    const day = nearby ? localDay() : visitedOn;
    if (!day || day > localDay()) {
      setMessage('请选择今天或之前的到访日期。');
      return;
    }
    const key = landmarkKey;
    const operation = ++saveRequestRef.current;
    const current = () => mountedRef.current && key === landmarkKeyRef.current && operation === saveRequestRef.current;
    const draft = {
      landmark: { ...landmark, location: [...landmark.location] as [number, number] },
      visitedOn: day,
      title: title.trim(),
      note: note.trim(),
      photos: photos.map((photo) => ({ ...photo })),
      verification,
    };
    savingRef.current = true;
    setSaving(true);
    try {
      const saved = await saveCheckin(draft);
      if (!current()) return;
      setMessage(saved.duplicate ? '已保存到本机，已合并到这个地点当天的打卡中。可在“我的打卡”编辑图文或生成分享图。' : '打卡与图文已保存到本机，可在“我的打卡”查看、编辑和生成分享图。');
      setTitle('');
      setNote('');
      setPhotos([]);
      setFix(null);
      setResult(null);
    } catch (error) {
      // 底层错误消息可能自带句号，拼接时再补一个会出现「。。」。
      // 统一剥掉尾句号后再拼，保证任何失败原因都只有一处句读。
      const detail = errorMessage(error).replace(/[。.!！?？]\s*$/u, '');
      if (current()) setMessage(`未保存：${detail}。标题、正文和照片草稿已保留。`);
    } finally {
      if (current()) { savingRef.current = false; setSaving(false); }
    }
  };

  return (
    <section className="landmark-checkin" aria-label={`${landmark.name}地标打卡`}>
      <div className="checkin-section-heading">
        <h3>地标打卡 · 图文游记</h3>
        {latest && <span className={`checkin-badge ${latest.kind}`}>{latest.kind === 'nearby' ? '附近核验' : '手动记录'}</span>}
      </div>
      {latest && <p className="checkin-last">最近到访：{latest.visitedOn} · 已留下一枚足迹</p>}
      <p className="checkin-explanation">在记录点附近留下一枚足迹。定位核验半径 {CHECKIN_RADIUS_METERS / 1000} 公里，以地标记录点为准，不代表景区边界或到访证明。</p>
      {storageError && <p className="checkin-storage-error" role="alert">{storageError}。保存已暂停，请先在“我的打卡”中备份现有记录。</p>}
      <div className="checkin-actions">
        <button className="btn checkin-primary" type="button" disabled={locating || saving} onClick={locate}>{locating ? '正在获取位置…' : '定位核验打卡'}</button>
        {locating && <button className="btn-plain" type="button" onClick={cancelLocate}>取消核验</button>}
      </div>
      <p className="checkin-privacy">仅在点击后获取一次位置；经纬度只用于本次核验，不保存、不上传。</p>
      {result && <div className={`checkin-result ${result.status}`} role="status">
        <strong>{result.status === 'nearby' ? '已在记录点附近，等待保存' : '本次未通过附近核验'}</strong>
        <p>{result.message}</p>
        {result.status === 'nearby' && <>
          <p className="checkin-muted">请在定位后 60 秒内保存，超时需重新核验。</p>
          <button className="btn checkin-primary" type="button" disabled={saving || photoBusy || Boolean(storageError)} onClick={() => { void save(true); }}>{saving ? '正在保存到本机…' : photoBusy ? '照片处理中…' : '保存核验与图文到本机'}</button>
        </>}
      </div>}
      <label className="checkin-field"><span>游记标题 <small>选填 · {title.length}/80</small></span><input type="text" maxLength={80} disabled={saving} value={title} placeholder="给这段风景取个名字" onChange={(event) => setTitle(event.target.value)} /></label>
      <label className="checkin-field"><span>游记正文 <small>选填 · {note.length}/2000</small></span><textarea rows={5} maxLength={2000} disabled={saving} value={note} placeholder="记录到访心情、眼前风景，或写一份自己的小攻略…" onChange={(event) => setNote(event.target.value)} /></label>
      <CheckinPhotoPicker key={landmarkKey} scopeKey={landmarkKey} photos={photos} onChange={setPhotos} disabled={saving} onBusyChange={(value) => { photoBusyRef.current = value; setPhotoBusy(value); }} />
      <p className="checkin-muted">同一地标同一天会合并记录，照片累计最多 6 张。需要替换封面、删旧图或清空文字时，请在“我的打卡”里编辑图文。</p>
      <details className="checkin-manual">
        <summary>手动记录到访</summary>
        <p className="checkin-explanation">适合补记曾经到访的地方。手动记录会明确标注，不包含定位核验。</p>
        <label className="checkin-field"><span>到访日期</span><input type="date" value={visitedOn} max={localDay()} disabled={saving} required onChange={(event) => setVisitedOn(event.target.value)} /></label>
        <button className="btn checkin-primary" type="button" disabled={saving || locating || photoBusy || Boolean(storageError)} onClick={() => { void save(false); }}>{saving ? '正在保存到本机…' : photoBusy ? '照片处理中…' : '保存手动记录与图文到本机'}</button>
      </details>
      {message && <p className="checkin-feedback" role="status" aria-live="polite">{message}</p>}
    </section>
  );
}

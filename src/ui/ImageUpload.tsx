import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { inTauri } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { useSettings } from '../lib/settings';
import { Button, Checkbox, SelectField } from './controls';
import { getTools, TOOL_MB, toolsFailed, useTools } from './photoTools';
import { whiteBackground } from './whiteBackground';
import { Icon } from './Icon';
import { Dialog, useToast } from './popups';

/**
 * A picture field used anywhere a record has one picture (an engineer's
 * photo now; bureau logos and staff pictures later). It shows the picture,
 * takes one from the PC (button or drag and drop) or the camera, lets the
 * user frame it, and hands back a small JPEG.
 */
export type ImageFieldProps = {
  label?: string;
  /** The current picture (a link or data URL), or null. */
  url: string | null;
  /** Width / height of the saved picture: 3/4 for a passport photo, 1 for a square. */
  aspect?: number;
  /** Longest side of the saved picture in pixels. */
  maxSide?: number;
  /** Height of the shown frame. */
  height?: number;
  hint?: string;
  disabled?: boolean;
  busy?: boolean;
  /** A camera is offered when true (default). */
  camera?: boolean;
  onPick: (picture: Blob) => void;
  onRemove?: () => void;
  /** Buttons under the frame instead of beside it (narrow group boxes). */
  stacked?: boolean;
};

export function ImageField({ label, url, aspect = 3 / 4, maxSide = 900, height = 168, hint, disabled, busy, camera = true, onPick, onRemove, stacked }: ImageFieldProps) {
  const { t } = useI18n();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [source, setSource] = useState<string | null>(null);
  const [shooting, setShooting] = useState(false);
  const [over, setOver] = useState(false);
  const width = Math.round(height * aspect);

  const take = (file: File | Blob | undefined | null) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) { toast(t('imgNotPicture'), 'bad'); return; }
    setSource(URL.createObjectURL(file));
  };
  useEffect(() => () => { if (source) URL.revokeObjectURL(source); }, [source]);

  return (
    <div className="imgfield">
      {label && <span className="imgfield-label">{label}</span>}
      <div className={stacked ? 'imgfield-stack' : 'row'} style={stacked ? undefined : { gap: 14, alignItems: 'flex-start' }}>
        <div
          className={`imgfield-frame ${over ? 'over' : ''} ${url ? 'has' : ''}`}
          style={{ width, height }}
          onDragOver={(e) => { if (disabled) return; e.preventDefault(); setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); if (!disabled) take(e.dataTransfer.files[0]); }}
        >
          {url ? <img src={url} alt="" /> : (
            <span className="imgfield-empty"><Icon name="image" size={34} /><span>{over ? t('imgDrop') : t('imgNone')}</span></span>
          )}
          {busy && <span className="imgfield-busy"><span className="spinner" style={{ width: 18, height: 18 }} /></span>}
        </div>
        {stacked ? (
          <>
            <div className="imgfield-btns">
              <Button size="sm" icon="upload" disabled={disabled || busy} onClick={() => input.current?.click()}>{t('imgFromPc')}</Button>
              {camera && <Button size="sm" icon="camera" disabled={disabled || busy} onClick={() => setShooting(true)} aria-label={t('imgCamera')} title={t('imgCamera')} />}
              {url && onRemove && <Button size="sm" icon="trash" disabled={disabled || busy} onClick={onRemove} aria-label={t('imgRemove')} title={t('imgRemove')} />}
            </div>
            {hint && <span className="muted small imgfield-hint">{hint}</span>}
          </>
        ) : (
          <div className="col" style={{ gap: 6, minWidth: 0 }}>
            <Button size="sm" icon="upload" disabled={disabled || busy} onClick={() => input.current?.click()}>{t('imgFromPc')}</Button>
            {camera && <Button size="sm" icon="camera" disabled={disabled || busy} onClick={() => setShooting(true)}>{t('imgCamera')}</Button>}
            {url && onRemove && <Button size="sm" icon="trash" disabled={disabled || busy} onClick={onRemove}>{t('imgRemove')}</Button>}
            {hint && <span className="muted small" style={{ maxWidth: 200 }}>{hint}</span>}
            {!disabled && <span className="muted small">{t('imgDrop')}</span>}
          </div>
        )}
      </div>
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/bmp" hidden onChange={(e) => { take(e.target.files?.[0]); e.target.value = ''; }} />
      {shooting && <CameraShot aspect={aspect} onClose={() => setShooting(false)} onShot={(b) => { setShooting(false); take(b); }} />}
      {source && <ImageCropDialog src={source} aspect={aspect} maxSide={maxSide} onClose={() => setSource(null)} onDone={(b) => { setSource(null); onPick(b); }} />}
    </div>
  );
}

/* ---- Framing ------------------------------------------------------------- */

const VIEW_H = 420;

/** Move, zoom, turn and brighten a picture inside a fixed frame; returns a JPEG of the frame. */
export function ImageCropDialog({ src: original, aspect, maxSide = 900, onDone, onClose }: { src: string; aspect: number; maxSide?: number; onDone: (b: Blob) => void; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const [white, setWhite] = useState(false);
  const [cut, setCut] = useState<string | null>(null);
  const src = white && cut ? cut : original;
  const tools = useTools();
  const ready = tools.state === 'ready';
  const working = white && !cut && ready;
  useEffect(() => { if (white) void getTools(); }, [white]);
  useEffect(() => {
    if (!white || cut || !ready) return;
    let gone = false;
    whiteBackground(original)
      .then((b) => { if (!gone) setCut(URL.createObjectURL(b)); })
      .catch((e) => { if (!gone) { setWhite(false); toast(t(e instanceof Error && e.message === 'no-person' ? 'imgWhiteFailed' : 'imgWhiteError'), 'bad'); } toolsFailed(e); });
    return () => { gone = true; };
  }, [white, cut, ready, original, t, toast]);
  useEffect(() => () => { if (cut) URL.revokeObjectURL(cut); }, [cut]);
  const img = useRef<HTMLImageElement | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [turn, setTurn] = useState(0);
  const [light, setLight] = useState(100);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const frameH = VIEW_H - 60;
  const frameW = Math.round(frameH * aspect);

  useEffect(() => {
    const im = new Image();
    im.onload = () => { img.current = im; setSize({ w: im.naturalWidth, h: im.naturalHeight }); };
    im.src = src;
  }, [src]);

  // The picture's size on screen (turned a quarter: width and height swap). At zoom 1 it just covers the frame.
  const turned = turn % 180 !== 0;
  const iw = size ? (turned ? size.h : size.w) : 1;
  const ih = size ? (turned ? size.w : size.h) : 1;
  const cover = Math.max(frameW / iw, frameH / ih);
  const scale = cover * zoom;
  // Keep the frame covered: the picture can't be dragged past its edges.
  const limit = (p: { x: number; y: number }) => {
    const mx = Math.max(0, (iw * scale - frameW) / 2);
    const my = Math.max(0, (ih * scale - frameH) / 2);
    return { x: Math.min(mx, Math.max(-mx, p.x)), y: Math.min(my, Math.max(-my, p.y)) };
  };
  useEffect(() => { setPos((p) => limit(p)); }, [zoom, turn, size]); // eslint-disable-line react-hooks/exhaustive-deps

  const down = (e: RPointerEvent) => { (e.target as HTMLElement).setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, px: pos.x, py: pos.y }; };
  const move = (e: RPointerEvent) => { const d = drag.current; if (d) setPos(limit({ x: d.px + e.clientX - d.x, y: d.py + e.clientY - d.y })); };

  const done = () => {
    const im = img.current;
    if (!im || !size) return;
    const outH = Math.min(maxSide, Math.round(frameH / scale));
    const k = outH / frameH;
    const c = document.createElement('canvas');
    c.width = Math.round(frameW * k);
    c.height = Math.round(frameH * k);
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.filter = `brightness(${light}%)`;
    ctx.translate(c.width / 2 + pos.x * k, c.height / 2 + pos.y * k);
    ctx.rotate((turn * Math.PI) / 180);
    ctx.scale(scale * k, scale * k);
    ctx.drawImage(im, -size.w / 2, -size.h / 2);
    c.toBlob((b) => b && onDone(b), 'image/jpeg', 0.9);
  };

  return (
    <Dialog icon="crop" title={t('imgAdjust')} width={640} closeOnOverlay={false} onClose={onClose}
      footer={<><span className="grow" /><Button onClick={onClose}>{t('cancel')}</Button><Button variant="primary" icon="check" disabled={!size || working || (white && (tools.state === 'loading' || tools.state === 'unknown'))} onClick={done}>{t('imgUse')}</Button></>}>
      <div className="col" style={{ gap: 12 }}>
        <span className="muted small">{t('imgAdjustHint')}</span>
        <div className="imgcrop" style={{ height: VIEW_H }}
          onWheel={(e) => setZoom((z) => Math.min(4, Math.max(1, z * (e.deltaY < 0 ? 1.08 : 1 / 1.08))))}
          onPointerDown={down} onPointerMove={move} onPointerUp={() => { drag.current = null; }}>
          {size && (
            <img src={src} alt="" draggable={false} style={{
              width: size.w, height: size.h, filter: `brightness(${light}%)`,
              transform: `translate(-50%, -50%) translate(${pos.x}px, ${pos.y}px) rotate(${turn}deg) scale(${scale})`,
            }} />
          )}
          <div className="imgcrop-frame" style={{ width: frameW, height: frameH }}><i className="imgcrop-face" /></div>
          {working && <span className="imgfield-busy"><span className="spinner" style={{ width: 26, height: 26 }} /></span>}
        </div>
        {inTauri && <div className="row" style={{ gap: 12, alignItems: 'center' }}><Checkbox label={t('imgWhite')} checked={white} onValue={setWhite} /><span className="muted small">{working ? t('imgWhiteWorking') : t('imgWhiteHint')}</span></div>}
        {white && tools.state === 'loading' && (
          <div className="im-progress">
            <div className="row small"><b className="grow">{t('toolGetting')}</b><span className="ltr">{Math.min(tools.done, TOOL_MB).toFixed(1)} / {TOOL_MB} MB</span></div>
            <div className="fm-bar"><span className="ok" style={{ width: `${(tools.done / TOOL_MB) * 100}%` }} /></div>
            <div className="row small"><span className="muted grow">{t('toolOnce')}</span><button type="button" className="link-btn" onClick={() => setWhite(false)}>{t('toolSkip')}</button></div>
          </div>
        )}
        {white && tools.state === 'failed' && (
          <div className="note-box tool-bad">
            <Icon name="alert" size={16} /><span className="grow">{t(tools.disk ? 'toolDisk' : 'toolFailed')}</span>
            <Button size="sm" icon="refresh" onClick={getTools}>{t('toolRetry')}</Button>
          </div>
        )}
        <div className="row" style={{ gap: 16, alignItems: 'center' }}>
          <label className="row small" style={{ gap: 8, flex: 1 }}><Icon name="zoomin" size={16} />{t('imgZoom')}<input type="range" min={1} max={4} step={0.01} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} style={{ flex: 1 }} /></label>
          <label className="row small" style={{ gap: 8, flex: 1 }}><Icon name="sun" size={16} />{t('imgBrightness')}<input type="range" min={60} max={150} value={light} onChange={(e) => setLight(Number(e.target.value))} style={{ flex: 1 }} /></label>
          <Button size="sm" icon="rotate" onClick={() => setTurn((r) => (r + 90) % 360)}>{t('imgRotate')}</Button>
        </div>
      </div>
    </Dialog>
  );
}

/* ---- Camera --------------------------------------------------------------- */

/** One photo from the PC's camera, with an oval guide for the face. */
export function CameraShot({ aspect, onShot, onClose }: { aspect: number; onShot: (b: Blob) => void; onClose: () => void }) {
  const { t } = useI18n();
  const s = useSettings();
  const video = useRef<HTMLVideoElement>(null);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [camera, setCamera] = useState(s.cameraId);
  const [error, setError] = useState('');

  useEffect(() => {
    let stream: MediaStream | null = null;
    let stopped = false;
    setError('');
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: camera ? { deviceId: { exact: camera }, width: { ideal: 1920 } } : { width: { ideal: 1920 } } });
        if (stopped) { stream.getTracks().forEach((tr) => tr.stop()); return; }
        if (video.current) video.current.srcObject = stream;
        setCameras((await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput'));
      } catch (e) {
        setError(e instanceof DOMException && e.name === 'NotFoundError' ? t('dmNoCamera') : e instanceof DOMException && e.name === 'NotAllowedError' ? t('dmCameraBlocked') : t('dmCameraFailed'));
      }
    })();
    return () => { stopped = true; stream?.getTracks().forEach((tr) => tr.stop()); };
  }, [camera, t]);

  const shoot = () => {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    const c = document.createElement('canvas');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext('2d')!.drawImage(v, 0, 0);
    c.toBlob((b) => b && onShot(b), 'image/jpeg', 0.92);
  };

  return (
    <Dialog icon="camera" iconTone="violet" title={t('imgCamera')} width={720} closeOnOverlay={false} onClose={onClose}
      onKeyDown={(e) => { if (e.key === ' ' && !(e.target as HTMLElement).closest('select, button')) { e.preventDefault(); shoot(); } }}
      footer={<>
        <div style={{ width: 220 }}>
          <SelectField aria-label={t('dmCamera')} value={camera} onValue={(v) => { setCamera(v); s.update({ cameraId: v }); }}
            options={[{ value: '', label: t('dmDefaultCamera') }, ...cameras.map((c, i) => ({ value: c.deviceId, label: c.label || `${t('dmCamera')} ${i + 1}` }))]} />
        </div>
        <span className="grow" />
        <Button onClick={onClose}>{t('cancel')}</Button>
        <Button variant="primary" icon="camera" shortcut={t('dmSpaceKey')} disabled={!!error} onClick={shoot}>{t('imgTake')}</Button>
      </>}>
      <div className="imgcam">
        {error ? <div className="fm-live-msg"><Icon name="camera" size={34} /><span>{error}</span></div> : <video ref={video} autoPlay playsInline muted />}
        {!error && <div className="imgcam-guide" style={{ aspectRatio: String(aspect) }}><i /></div>}
        {!error && <span className="imgcam-tip">{t('imgFaceGuide')}</span>}
      </div>
    </Dialog>
  );
}

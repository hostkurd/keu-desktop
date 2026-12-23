import type { ImageSegmenter } from '@mediapipe/tasks-vision';
import loader from '@mediapipe/tasks-vision/vision_wasm_internal.js?url';
import { toolFile } from './photoTools';

/**
 * Puts a white background behind the person in a photo. Runs on this PC
 * (WebAssembly): the photo is never sent anywhere. The model and the engine
 * come from the tools folder next to the .exe (photoTools.ts); only the small
 * loader is part of the app.
 */
const SIDE = 1400;
let loading: Promise<ImageSegmenter> | null = null;

async function load(): Promise<ImageSegmenter> {
  const [{ ImageSegmenter: S }, model, engine] = await Promise.all([import('@mediapipe/tasks-vision'), toolFile('person.tflite'), toolFile('vision_wasm_internal.wasm')]);
  const wasm = URL.createObjectURL(new Blob([engine], { type: 'application/wasm' }));
  try {
    return await S.createFromOptions(
      { wasmLoaderPath: loader, wasmBinaryPath: wasm },
      { baseOptions: { modelAssetBuffer: new Uint8Array(model), delegate: 'CPU' }, runningMode: 'IMAGE', outputConfidenceMasks: true, outputCategoryMask: false },
    );
  } finally {
    URL.revokeObjectURL(wasm);
  }
}
function segmenter() {
  loading ??= load().catch((e) => { loading = null; throw e; });
  return loading;
}

/** Mean over a (2r+1) square, edges included. */
function box(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
  for (let y = 0; y < h; y++) {
    let sum = 0, n = 0;
    for (let x = 0; x <= Math.min(r, w - 1); x++) { sum += src[y * w + x]; n++; }
    for (let x = 0; x < w; x++) {
      tmp[y * w + x] = sum / n;
      if (x + r + 1 < w) { sum += src[y * w + x + r + 1]; n++; }
      if (x - r >= 0) { sum -= src[y * w + x - r]; n--; }
    }
  }
  for (let x = 0; x < w; x++) {
    let sum = 0, n = 0;
    for (let y = 0; y <= Math.min(r, h - 1); y++) { sum += tmp[y * w + x]; n++; }
    for (let y = 0; y < h; y++) {
      out[y * w + x] = sum / n;
      if (y + r + 1 < h) { sum += tmp[(y + r + 1) * w + x]; n++; }
      if (y - r >= 0) { sum -= tmp[(y - r) * w + x]; n--; }
    }
  }
  return out;
}

/** Guided filter: makes the coarse mask follow the photo's own edges. */
function refine(mask: Float32Array, grey: Float32Array, w: number, h: number, r: number, eps: number): Float32Array {
  const n = mask.length, ip = new Float32Array(n), ii = new Float32Array(n);
  for (let i = 0; i < n; i++) { ip[i] = grey[i] * mask[i]; ii[i] = grey[i] * grey[i]; }
  const mi = box(grey, w, h, r), mp = box(mask, w, h, r), mip = box(ip, w, h, r), mii = box(ii, w, h, r);
  const a = new Float32Array(n), b = new Float32Array(n);
  for (let i = 0; i < n; i++) { a[i] = (mip[i] - mi[i] * mp[i]) / (mii[i] - mi[i] * mi[i] + eps); b[i] = mp[i] - a[i] * mi[i]; }
  const ma = box(a, w, h, r), mb = box(b, w, h, r), out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = ma[i] * grey[i] + mb[i];
  return out;
}

/** Drops small far-away specks: only parts at least a tenth of the biggest one stay. `bg` is the background's share. */
function keepLargest(bg: Float32Array, w: number, h: number) {
  const id = new Int32Array(bg.length), size = [0], stack: number[] = [];
  for (let s = 0; s < bg.length; s++) {
    if (id[s] || bg[s] > 0.8) continue;
    const n = size.push(0) - 1;
    id[s] = n; stack.push(s);
    while (stack.length) {
      const i = stack.pop()!, x = i % w;
      size[n]++;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < w * h && !id[j] && bg[j] <= 0.8) { id[j] = n; stack.push(j); }
    }
  }
  const min = size.reduce((a, b) => Math.max(a, b), 0) / 10;
  for (let i = 0; i < bg.length; i++) if (id[i] && size[id[i]] < min) bg[i] = 1;
}

const smooth = (x: number, lo: number, hi: number) => { const t = Math.min(1, Math.max(0, (x - lo) / (hi - lo))); return t * t * (3 - 2 * t); };

/** The same photo with everything but the person white. Throws 'no-person' when nobody is found. */
export async function whiteBackground(url: string): Promise<Blob> {
  const img = new Image();
  img.src = url;
  await img.decode();
  const k = Math.min(1, SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.round(img.naturalWidth * k), h = Math.round(img.naturalHeight * k);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h);

  const seg = await segmenter();
  const res = seg.segment(c);
  const bg = res.confidenceMasks![0];
  const mw = bg.width, mh = bg.height, raw = bg.getAsFloat32Array().slice();
  res.close();
  keepLargest(raw, mw, mh);

  // The mask, scaled to the photo.
  const mask = new Float32Array(w * h), grey = new Float32Array(w * h);
  let area = 0;
  for (let y = 0; y < h; y++) {
    const fy = Math.max(0, Math.min(mh - 1, ((y + 0.5) * mh) / h - 0.5)), y0 = Math.floor(fy), y1 = Math.min(mh - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.max(0, Math.min(mw - 1, ((x + 0.5) * mw) / w - 0.5)), x0 = Math.floor(fx), x1 = Math.min(mw - 1, x0 + 1), tx = fx - x0;
      const v = (raw[y0 * mw + x0] * (1 - tx) + raw[y0 * mw + x1] * tx) * (1 - ty) + (raw[y1 * mw + x0] * (1 - tx) + raw[y1 * mw + x1] * tx) * ty;
      const i = y * w + x;
      mask[i] = 1 - v; area += mask[i];
      grey[i] = (px.data[i * 4] * 0.299 + px.data[i * 4 + 1] * 0.587 + px.data[i * 4 + 2] * 0.114) / 255;
    }
  }
  if (area / mask.length < 0.03) throw new Error('no-person');

  const r = Math.max(4, Math.round(Math.max(w, h) / 160));
  const alpha = refine(mask, grey, w, h, r, 0.0008);
  for (let i = 0; i < alpha.length; i++) alpha[i] = smooth(alpha[i], 0.25, 0.9);

  // Colours at the soft edge come from inside the person, so no old background shows as a rim.
  const solid = new Float32Array(alpha.length);
  for (let i = 0; i < solid.length; i++) solid[i] = alpha[i] > 0.97 ? 1 : 0;
  const near = box(solid, w, h, r);
  for (let ch = 0; ch < 3; ch++) {
    const v = new Float32Array(solid.length);
    for (let i = 0; i < v.length; i++) v[i] = solid[i] * px.data[i * 4 + ch];
    const m = box(v, w, h, r);
    for (let i = 0; i < v.length; i++) {
      const a = alpha[i];
      const own = px.data[i * 4 + ch];
      const inside = near[i] > 0.02 ? m[i] / near[i] : own;
      const col = a > 0.97 ? own : own * a + inside * (1 - a);
      px.data[i * 4 + ch] = col * a + 255 * (1 - a);
    }
  }
  ctx.putImageData(px, 0, 0);
  return new Promise((ok, bad) => c.toBlob((b) => (b ? ok(b) : bad(new Error('blob'))), 'image/jpeg', 0.94));
}

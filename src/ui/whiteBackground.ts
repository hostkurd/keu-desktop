import { findPerson } from './photoTools';

/**
 * Puts a white background behind the person in a photo. The person is found on
 * this PC (src-tauri/src/photo_cut.rs): the photo is never sent anywhere.
 */
const SIDE = 1400;
/** The size of photo the model works on. */
const MODEL = 512;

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

/** Drops small far-away specks: only parts at least a tenth of the biggest one stay, with the soft edge around them. */
function keepLargest(mask: Uint8Array, w: number, h: number) {
  const id = new Int32Array(mask.length), size = [0], stack: number[] = [];
  for (let s = 0; s < mask.length; s++) {
    if (id[s] || mask[s] < 50) continue;
    const n = size.push(0) - 1;
    id[s] = n; stack.push(s);
    while (stack.length) {
      const i = stack.pop()!, x = i % w;
      size[n]++;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < w * h && !id[j] && mask[j] >= 50) { id[j] = n; stack.push(j); }
    }
  }
  const min = size.reduce((a, b) => Math.max(a, b), 0) / 10;
  const near = box(Float32Array.from(id, (n) => (n && size[n] >= min ? 1 : 0)), w, h, 10);
  for (let i = 0; i < mask.length; i++) if (near[i] < 1e-4 || (id[i] && size[id[i]] < min)) mask[i] = 0;
}

/** The photo squeezed to the model's square, as RGB bytes. */
function small(photo: HTMLCanvasElement): Uint8Array {
  const c = document.createElement('canvas');
  c.width = c.height = MODEL;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(photo, 0, 0, MODEL, MODEL);
  const px = ctx.getImageData(0, 0, MODEL, MODEL).data, rgb = new Uint8Array(MODEL * MODEL * 3);
  for (let i = 0; i < MODEL * MODEL; i++) for (let k = 0; k < 3; k++) rgb[i * 3 + k] = px[i * 4 + k];
  return rgb;
}

/** The mask scaled to the photo, 0 to 1. */
function enlarge(mask: Uint8Array, w: number, h: number): Float32Array {
  const c = document.createElement('canvas');
  c.width = c.height = MODEL;
  const px = new ImageData(MODEL, MODEL);
  for (let i = 0; i < mask.length; i++) { px.data[i * 4] = mask[i]; px.data[i * 4 + 3] = 255; }
  c.getContext('2d')!.putImageData(px, 0, 0);
  const big = document.createElement('canvas');
  big.width = w; big.height = h;
  const ctx = big.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(c, 0, 0, w, h);
  const out = ctx.getImageData(0, 0, w, h).data, alpha = new Float32Array(w * h);
  for (let i = 0; i < alpha.length; i++) alpha[i] = out[i * 4] / 255;
  return alpha;
}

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

  const mask = await findPerson(small(c));
  if (mask.reduce((a, b) => a + b, 0) / mask.length < 0.03 * 255) throw new Error('no-person');
  keepLargest(mask, MODEL, MODEL);
  const alpha = enlarge(mask, w, h);
  const r = Math.max(4, Math.round(Math.max(w, h) / 160));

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

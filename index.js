/*! image-squeeze | MIT License | https://github.com/devpack-app/image-squeeze */

const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/avif': 'avif' };
const LOSSY = new Set(['image/jpeg', 'image/webp', 'image/avif']);
const hasDocument = typeof document !== 'undefined' && typeof document.createElement === 'function';

function makeCanvas(width, height) {
  const w = Math.max(1, Math.round(width)), h = Math.max(1, Math.round(height));
  if (hasDocument) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  throw new Error('image-squeeze needs a browser or a Web Worker with OffscreenCanvas.');
}

function encode(canvas, type, quality) {
  if (typeof canvas.convertToBlob === 'function') return canvas.convertToBlob({ type, quality });
  return new Promise((resolve, reject) =>
    canvas.toBlob(b => (b ? resolve(b) : reject(new Error(`This browser could not encode ${type}.`))), type, quality));
}

const support = new Map();
/**
 * Whether this browser can encode the given image type (e.g. 'image/webp', 'image/avif').
 * Browsers that can't encode a type silently return PNG instead, so this checks the result.
 */
export function canEncode(type) {
  if (!support.has(type)) {
    support.set(type, (async () => {
      try {
        const c = makeCanvas(2, 2);
        c.getContext('2d').fillRect(0, 0, 1, 1);
        const b = await encode(c, type, 0.5);
        return !!b && b.type === type;
      } catch { return false; }
    })());
  }
  return support.get(type);
}

async function decode(blob) {
  if (typeof createImageBitmap === 'function') {
    // imageOrientation: 'from-image' applies EXIF rotation, so phone photos don't come out sideways.
    try { return await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch {}
    try { return await createImageBitmap(blob); } catch {}
  }
  if (!hasDocument) throw new Error('This browser could not decode the image.');
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('This browser could not decode the image.'));
      i.src = url;
    });
    // <img> also honors EXIF orientation in current browsers
    const c = makeCanvas(img.naturalWidth, img.naturalHeight);
    c.getContext('2d').drawImage(img, 0, 0);
    return c;
  } finally { URL.revokeObjectURL(url); }
}

// Halve step by step before the final draw. One big downscale in a canvas skips pixels and looks jagged.
function draw(src, width, height, background, colorSpace) {
  const opts = colorSpace === 'display-p3' ? { colorSpace } : undefined;
  let cur = src, cw = src.width, ch = src.height;
  while (cw > width * 2 && ch > height * 2) {
    const nw = Math.round(cw / 2), nh = Math.round(ch / 2);
    const c = makeCanvas(nw, nh), x = c.getContext('2d', opts);
    x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
    x.drawImage(cur, 0, 0, cw, ch, 0, 0, nw, nh);
    cur = c; cw = nw; ch = nh;
  }
  const out = makeCanvas(width, height), ctx = out.getContext('2d', opts);
  if (background !== null) {
    // Canvas ignores invalid fillStyle assignments, including in workers.
    ctx.fillStyle = '#ffffff';
    if (typeof background === 'string') ctx.fillStyle = background;
    ctx.fillRect(0, 0, out.width, out.height);
  }
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(cur, 0, 0, cw, ch, 0, 0, out.width, out.height);
  return out;
}

function positiveLimit(value, fallback) {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function qualityOption(name, value, fallback) {
  if (value == null) return fallback;
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    console.warn(`image-squeeze: ${name} must be a number from 0 to 1.`);
  }
  return Number.isFinite(value) ? Math.max(0.01, Math.min(1, value)) : fallback;
}

async function pickType(want, inputType) {
  if (want && want !== 'auto') {
    if (await canEncode(want)) return want;
    if (want === 'image/avif' && await canEncode('image/webp')) return 'image/webp';
    return want === 'image/png' ? 'image/png' : 'image/jpeg';
  }
  if (inputType === 'image/jpeg' || inputType === 'image/png') return inputType;
  if ((inputType === 'image/webp' || inputType === 'image/avif') && await canEncode(inputType)) return inputType;
  return 'image/png'; // GIF, BMP, ICO and the rest: PNG is lossless and keeps transparency
}

let p3; // whether canvases can work in Display P3 (Chrome, Edge, Safari)
function canUseP3() {
  if (p3 === undefined) {
    try {
      const x = makeCanvas(1, 1).getContext('2d', { colorSpace: 'display-p3' });
      p3 = !!x && typeof x.getContextAttributes === 'function' && x.getContextAttributes().colorSpace === 'display-p3';
    } catch { p3 = false; }
  }
  return p3;
}

// iPhones and many Android phones save photos in Display P3. Look for a P3 color profile in the file's header.
const P3_NAMES = ['Display P3', 'DCI-P3', 'P3-D65', 'P3 D65'];
async function isWideGamut(blob) {
  try {
    const b = new Uint8Array(await blob.slice(0, 256 * 1024).arrayBuffer());
    const needles = P3_NAMES.flatMap(n => [[...n].map(c => c.charCodeAt(0)), [...n].flatMap(c => [0, c.charCodeAt(0)])]);
    for (const n of needles) {
      outer: for (let i = 0; i <= b.length - n.length; i++) {
        for (let j = 0; j < n.length; j++) if (b[i + j] !== n[j]) continue outer;
        return true;
      }
    }
  } catch {}
  return false;
}

// Some file pickers (Android, certain drag sources) give an empty or generic type. Read the real format from the first bytes.
async function realType(blob) {
  if (/^image\/(jpeg|png|webp|avif|gif|bmp|heic|heif)$/.test(blob.type)) return blob.type === 'image/heif' ? 'image/heic' : blob.type;
  try {
    const b = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
    const at = (o, s) => [...s].every((ch, i) => b[o + i] === ch.charCodeAt(0));
    if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
    if (b[0] === 0x89 && at(1, 'PNG')) return 'image/png';
    if (at(0, 'RIFF') && at(8, 'WEBP')) return 'image/webp';
    if (at(4, 'ftypavif') || at(4, 'ftypavis')) return 'image/avif';
    if (at(0, 'GIF8')) return 'image/gif';
    if (at(0, 'BM')) return 'image/bmp';
    if (at(4, 'ftyp') && /^(heic|heix|hevc|heim|heis|mif1|msf1)$/.test(String.fromCharCode(...b.slice(8, 12)))) return 'image/heic';
  } catch {}
  return blob.type;
}

function check(signal) {
  if (signal && signal.aborted) throw signal.reason || new DOMException('Aborted', 'AbortError');
}

function outName(input, type) {
  const name = typeof input.name === 'string' && input.name ? input.name : 'image';
  return `${name.replace(/\.[a-z0-9]+$/i, '') || 'image'}.${EXT[type] || 'img'}`;
}

/**
 * Compress and resize an image in the browser.
 * @param {Blob} input A File or Blob (JPEG, PNG, WebP, AVIF, GIF, BMP… anything the browser can decode)
 * @param {import('./index').CompressOptions} [options]
 * @returns {Promise<import('./index').CompressResult>}
 */
export async function compressImage(input, options = {}) {
  if (!input || typeof input.arrayBuffer !== 'function') throw new TypeError('compressImage expects a File or Blob.');
  const o = options ?? {};
  const { signal } = o;
  check(signal);
  const wantType = o.type ?? 'auto';
  if (wantType !== 'auto' && wantType !== 'image/png' && !LOSSY.has(wantType)) {
    throw new TypeError('image-squeeze: type must be auto, image/jpeg, image/png, image/webp or image/avif.');
  }
  const maxWidth = positiveLimit(o.maxWidth, Infinity);
  const maxHeight = positiveLimit(o.maxHeight, Infinity);
  const maxSize = positiveLimit(o.maxSize, 0);
  const q = qualityOption('quality', o.quality, 0.8);
  const qMin = Math.min(q, qualityOption('minQuality', o.minQuality, 0.3));
  const background = o.background ?? '#ffffff';
  const keepOriginalIfSmaller = o.keepOriginalIfSmaller ?? true;
  const wantSpace = o.colorSpace ?? 'auto';

  const inputType = await realType(input);
  let bitmap;
  try { bitmap = await decode(input); } catch (err) {
    if (inputType === 'image/heic') throw new Error('This browser can\'t decode HEIC photos (only Safari can). Ask for JPEG, or set the iPhone camera to "Most Compatible".');
    throw err;
  }
  try {
    check(signal);
    const srcW = bitmap.width, srcH = bitmap.height;
    const scale = Math.min(1, maxWidth / srcW, maxHeight / srcH);
    let width = Math.max(1, Math.round(srcW * scale)), height = Math.max(1, Math.round(srcH * scale));
    const type = await pickType(wantType, inputType);
    // Keep wide-gamut colors: a P3 photo drawn on a normal (sRGB) canvas loses its most saturated reds, oranges and greens
    const space = (wantSpace === 'display-p3' || (wantSpace === 'auto' && await isWideGamut(input))) && canUseP3() ? 'display-p3' : 'srgb';
    const lossy = LOSSY.has(type);
    const fill = type === 'image/jpeg' ? background : null; // JPEG has no transparency

    let best = null; // smallest result seen, used if the target can't be reached
    const keep = (blob, w, h, usedQ) => {
      if (!best || blob.size < best.blob.size) best = { blob, width: w, height: h, quality: usedQ };
    };

    let result = null;
    for (let round = 0; round < 8 && !result; round++) {
      const canvas = draw(bitmap, width, height, fill, space);
      check(signal);
      const top = await encode(canvas, type, lossy ? q : undefined);
      keep(top, width, height, lossy ? q : null);
      if (!maxSize || top.size <= maxSize) { result = best = { blob: top, width, height, quality: lossy ? q : null }; break; }

      if (lossy) {
        // Binary search for the highest quality that still fits under maxSize
        let lo = qMin, hi = q, fit = null;
        const low = await encode(canvas, type, lo);
        keep(low, width, height, lo);
        if (low.size <= maxSize) {
          fit = { blob: low, width, height, quality: lo };
          for (let i = 0; i < 6; i++) {
            check(signal);
            const mid = (lo + hi) / 2, b = await encode(canvas, type, mid);
            keep(b, width, height, mid);
            if (b.size <= maxSize) { fit = { blob: b, width, height, quality: mid }; lo = mid; } else hi = mid;
          }
        }
        if (fit) { result = fit; break; }
      }

      // Too big even at the lowest quality: shrink the dimensions in proportion to how far off we are
      const k = Math.max(0.5, Math.min(0.9, Math.sqrt(maxSize / best.blob.size) * 0.95));
      if (Math.min(width, height) * k < 16) break;
      width = Math.max(1, Math.round(width * k)); height = Math.max(1, Math.round(height * k));
    }

    const out = result || best;
    const reachedTarget = !maxSize || out.blob.size <= maxSize;
    const sameSize = out.width === srcW && out.height === srcH;
    // Re-encoding an already compressed photo can make it bigger. Then the original is the better answer.
    if (keepOriginalIfSmaller && sameSize && inputType === type && input.size <= out.blob.size) {
      // re-label a file that arrived with an empty type, so it uploads with the right MIME type
      const blob = input.type === type ? input : new Blob([input], { type });
      return { blob, name: outName(input, type), width: srcW, height: srcH, type, quality: null, original: true, colorSpace: space,
        reachedTarget: !maxSize || input.size <= maxSize, originalSize: input.size };
    }
    return { blob: out.blob, name: outName(input, out.blob.type || type), width: out.width, height: out.height,
      type: out.blob.type || type, quality: out.quality, original: false, colorSpace: space, reachedTarget, originalSize: input.size };
  } finally {
    if (typeof bitmap.close === 'function') bitmap.close();
  }
}

export default compressImage;

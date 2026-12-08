import { compressImage } from '../index.js';

self.onmessage = async e => {
  try {
    const r = await compressImage(e.data, { maxWidth: 1000, type: 'image/webp' });
    self.postMessage({ ok: true, width: r.width, height: r.height, type: r.type, size: r.blob.size });
  } catch (err) {
    self.postMessage({ ok: false, error: String(err && err.message || err) });
  }
};

# image-squeeze

Compress and resize images in the browser before you upload them. No dependencies, about 4 KB gzipped, with TypeScript types.

- Resizes to a maximum width and height and keeps the aspect ratio
- Hits a target file size: lowers quality first, then shrinks the dimensions only if it has to
- Outputs JPEG, WebP, AVIF or PNG, and falls back when the browser can't encode the format
- Fixes phone photos that come out sideways (applies EXIF orientation)
- Keeps the colors of iPhone and other wide-gamut (Display P3) photos instead of dulling them
- Downscales in steps, so resized photos stay sharp instead of jagged
- Returns your original file when re-saving it would make it bigger
- Reads the real format from the file's bytes when the browser gives an empty MIME type (some Android pickers do)
- Works on the main thread and in Web Workers (OffscreenCanvas), and can be cancelled with an AbortSignal

**Try it online:** [devpack Image Compressor](https://devpack.app/image-compressor) is a free web app built on the same approach. Drop in a batch of photos, pick a size or a format, and download them as a ZIP. Nothing is uploaded.

The web app also reduces PNGs to a palette of up to 256 colors. This package does not quantize PNGs, so its files can be larger.

## Install

```sh
npm install image-squeeze
```

Or without a build step:

```html
<script type="module">
  import { compressImage } from 'https://cdn.jsdelivr.net/npm/image-squeeze/index.js';
</script>
```

## Usage

```js
import { compressImage } from 'image-squeeze';

input.addEventListener('change', async () => {
  const file = input.files[0];
  const result = await compressImage(file, {
    maxWidth: 1920,
    maxHeight: 1920,
    maxSize: 500 * 1024, // 500 KB
    type: 'image/webp',
  });

  const form = new FormData();
  form.append('photo', result.blob, result.name); // e.g. "IMG_2041.webp"
  await fetch('/upload', { method: 'POST', body: form });

  console.log(`${file.size} -> ${result.blob.size} bytes, ${result.width}x${result.height}`);
});
```

### Options

| Option | Default | What it does |
| --- | --- | --- |
| `quality` | `0.8` | Encoder quality from 0 to 1 (JPEG, WebP, AVIF) |
| `maxWidth` | none | Largest width in pixels. Images are never enlarged. |
| `maxHeight` | none | Largest height in pixels |
| `maxSize` | none | Target size in bytes. Quality goes down first (binary search), then the dimensions shrink. |
| `minQuality` | `0.3` | Lowest quality the size search may use |
| `type` | `'auto'` | `'image/jpeg'`, `'image/webp'`, `'image/avif'`, `'image/png'` or `'auto'` (keeps JPEG, PNG, WebP and AVIF; other formats become PNG) |
| `background` | `'#ffffff'` | Fill color for transparent areas when the output is JPEG |
| `keepOriginalIfSmaller` | `true` | Return the input unchanged when re-encoding it at the same dimensions would make it bigger |
| `colorSpace` | `'auto'` | `'auto'` uses Display P3 when the photo has a P3 profile and the browser supports P3 canvases; `'srgb'` or `'display-p3'` to force one |
| `signal` | none | An `AbortSignal` to cancel |

Pass `null` or omit an option to use its default. Only positive finite numbers limit width, height or file size. Invalid JPEG background colors fall back to white. Quality values outside 0–1 trigger a warning and are clamped to 0.01–1. Non-finite or nonnumeric quality values warn and use the default.

Unknown output types reject with a `TypeError`. Use `image/webp`, for example, instead of `webp`. Browser fallback still applies for recognized formats.

### Result

```ts
{
  blob: Blob;            // the compressed image, or the input itself when original is true
  name: string;          // input name with the new extension, e.g. "photo.webp"
  width: number;
  height: number;
  type: string;          // MIME type of blob
  quality: number | null; // quality used, null for PNG or a returned original
  original: boolean;      // true when the input was already smaller
  reachedTarget: boolean; // false when maxSize was set and couldn't be reached
  originalSize: number;   // input size in bytes
  colorSpace: 'srgb' | 'display-p3'; // color space it was re-encoded in
}
```

### Check format support

```js
import { canEncode } from 'image-squeeze';

const type = (await canEncode('image/avif')) ? 'image/avif' : 'image/webp';
```

Browsers that can't encode a format quietly return PNG instead. `canEncode` checks what actually comes back. If you ask `compressImage` for a format the browser can't encode, AVIF falls back to WebP and the rest fall back to JPEG.

### In a Web Worker

```js
// worker.js
import { compressImage } from 'image-squeeze';

self.onmessage = async e => {
  const { blob, name } = await compressImage(e.data, { maxWidth: 1600, type: 'image/webp' });
  self.postMessage({ blob, name });
};
```

## Tips

- **Photos from phones and WhatsApp are often already compressed.** Re-saving them at quality 0.8 can make them bigger. That's why `keepOriginalIfSmaller` is on by default. Resizing or switching to WebP saves far more.
- **Smaller dimensions save the most.** A 4000×3000 photo resized to 1920 wide has about a quarter of the pixels.
- **PNG has no quality setting.** With `maxSize` and PNG output, only the dimensions shrink. Use WebP when you need transparency at a small size.
- **iPhone photos are usually Display P3.** A normal canvas is sRGB, so re-encoding clips the most saturated colors and the photo looks a little duller. image-squeeze detects the P3 profile and re-encodes in P3 where the browser supports it (Chrome, Edge, Safari), keeping the profile in the output. On a real iPhone 13 Pro Max photo, the share of strongly saturated pixels went from 0.88% in the original to 0.17% with an sRGB canvas, and 0.83% with P3.
- **HEIC** (the iPhone default) only decodes in Safari. Other browsers get a clear error; ask users for JPEG or have them set the camera to "Most Compatible".
- **AVIF encoding** depends on the browser. Check with `canEncode('image/avif')`.

## Coming from browser-image-compression

| browser-image-compression | image-squeeze |
| --- | --- |
| `maxSizeMB: 1` | `maxSize: 1024 * 1024` |
| `maxWidthOrHeight: 1920` | `maxWidth: 1920, maxHeight: 1920` |
| `fileType: 'image/webp'` | `type: 'image/webp'` |
| `initialQuality: 0.8` | `quality: 0.8` |
| `useWebWorker: true` | call it inside your own worker (see above) |
| returns a `File` | returns `{ blob, name, ... }`, so use `new File([result.blob], result.name, { type: result.type })` |

## Tests

The tests run in a real browser (Chrome or Edge). They include an end-to-end case: a phone-style JPEG with camera EXIF, a sideways orientation and an empty MIME type is compressed, uploaded as multipart to a local server that checks the declared type, the real bytes, the file extension and the size limit, and the uploaded result is checked to decode upright.

```sh
npm install
npm test            # or: node test/run.mjs "/path/to/chrome"
```

## License

MIT © Madhushanka Rathnayake. Made by the people behind [devpack](https://devpack.app), free browser tools for developers.

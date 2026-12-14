export type OutputType = 'auto' | 'image/jpeg' | 'image/webp' | 'image/avif' | 'image/png';

export interface CompressOptions {
  /** Encoder quality from 0 to 1 for JPEG, WebP and AVIF. Default 0.8. */
  quality?: number | null;
  /** Lowest quality the size search may go down to when `maxSize` is set. Default 0.3. */
  minQuality?: number | null;
  /** Largest output width in pixels. The aspect ratio is kept. The image is never enlarged. */
  maxWidth?: number | null;
  /** Largest output height in pixels. The aspect ratio is kept. The image is never enlarged. */
  maxHeight?: number | null;
  /** Target size in bytes. Quality goes down first, then the dimensions shrink until it fits. */
  maxSize?: number | null;
  /**
   * Output format. 'auto' (default) keeps JPEG, PNG, WebP and AVIF and turns other formats into PNG.
   * If the browser can't encode the format you ask for, AVIF falls back to WebP and other types fall back to JPEG.
   */
  type?: OutputType | null;
  /** Fill color for transparent areas when the output is JPEG. Default '#ffffff'. */
  background?: string | null;
  /** Return the input unchanged when re-encoding it at the same size would make it bigger. Default true. */
  keepOriginalIfSmaller?: boolean | null;
  /**
   * Color space of the canvas used for re-encoding. 'auto' (default) uses Display P3 when the photo has a P3 color profile
   * (iPhones and many Android phones) and the browser supports P3 canvases, so saturated colors aren't clipped. Otherwise sRGB.
   */
  colorSpace?: 'auto' | 'srgb' | 'display-p3' | null;
  /** Cancels the work. The promise rejects with the signal's reason. */
  signal?: AbortSignal | null;
}

export interface CompressResult {
  /** The compressed image (or the input itself when `original` is true). */
  blob: Blob;
  /** The input's file name with the extension of the output type, e.g. 'photo.webp'. 'image.<ext>' for a plain Blob. */
  name: string;
  width: number;
  height: number;
  /** MIME type of `blob`. */
  type: string;
  /** Quality the image was saved at, or null for PNG and for a returned original. */
  quality: number | null;
  /** True when the input was returned because it was already smaller. */
  original: boolean;
  /** False when `maxSize` was set and even the smallest version is bigger. */
  reachedTarget: boolean;
  /** Color space the image was re-encoded in. */
  colorSpace: 'srgb' | 'display-p3';
  /** Size of the input in bytes. */
  originalSize: number;
}

/** Compress and resize an image in the browser. Works on the main thread and in Web Workers. */
export function compressImage(input: Blob, options?: CompressOptions | null): Promise<CompressResult>;

/** Whether this browser can encode the given type, e.g. canEncode('image/avif'). */
export function canEncode(type: string): Promise<boolean>;

export default compressImage;

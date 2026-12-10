/*
  A warning, before upload, that a photo may be too blurry to read. The
  variance of the Laplacian: sharp edges give large second differences, so a
  sharp photo has a high variance and a blurred one a low variance. It is a
  rough guide, so it only ever warns; the student can always upload anyway.
*/

/** Below this the photo is called possibly blurry. A heuristic for phone photos at MAX_SIDE. */
export const BLUR_VARIANCE_THRESHOLD = 100;
/** Photos are shrunk to this many pixels on the long side first, so the check is quick on a phone. */
const MAX_SIDE = 512;
const RGBA = 4;
const LUMA = [0.299, 0.587, 0.114] as const;

/** Grey levels (0 to 255) from RGBA pixels, as a canvas returns them. */
export function toGrey(rgba: ArrayLike<number>): Float64Array {
  const grey = new Float64Array(Math.floor(rgba.length / RGBA));
  for (let pixel = 0; pixel < grey.length; pixel += 1) {
    const at = pixel * RGBA;
    grey[pixel] =
      LUMA[0] * (rgba[at] ?? 0) + LUMA[1] * (rgba[at + 1] ?? 0) + LUMA[2] * (rgba[at + 2] ?? 0);
  }
  return grey;
}

/** The variance of the 4-neighbour Laplacian over the inner pixels of a grey image. */
export function laplacianVariance(grey: ArrayLike<number>, width: number, height: number): number {
  const at = (x: number, y: number) => grey[y * width + x] ?? 0;
  let sum = 0;
  let sumOfSquares = 0;
  let count = 0;
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const value = at(x - 1, y) + at(x + 1, y) + at(x, y - 1) + at(x, y + 1) - 4 * at(x, y);
      sum += value;
      sumOfSquares += value * value;
      count += 1;
    }
  }
  if (count === 0) return 0;
  const mean = sum / count;
  return sumOfSquares / count - mean * mean;
}

/**
 * Measures a photo in the browser. PDFs, and images the browser cannot
 * decode (HEIC on most phones), are not measured.
 *
 * @returns The variance, or null when the file could not be measured
 */
export async function measureSharpness(file: File): Promise<number | null> {
  if (!file.type.startsWith('image/')) return null;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const context = new OffscreenCanvas(width, height).getContext('2d');
    if (!context) return null;
    context.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    return laplacianVariance(toGrey(context.getImageData(0, 0, width, height).data), width, height);
  } catch {
    return null;
  }
}

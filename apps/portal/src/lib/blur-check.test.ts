import { describe, expect, it } from 'vitest';
import { BLUR_VARIANCE_THRESHOLD, laplacianVariance, measureSharpness, toGrey } from './blur-check';

const SIZE = 16;

/** A synthetic grey image from a function of x and y. */
function image(value: (x: number, y: number) => number): number[] {
  return Array.from({ length: SIZE * SIZE }, (_, index) =>
    value(index % SIZE, Math.floor(index / SIZE)),
  );
}

describe('toGrey', () => {
  it('turns white, black and pure green RGBA pixels into grey levels', () => {
    const grey = toGrey([255, 255, 255, 255, 0, 0, 0, 255, 0, 255, 0, 255]);
    expect(Array.from(grey).map(Math.round)).toEqual([255, 0, 150]);
  });
});

describe('laplacianVariance', () => {
  it('is zero for a flat image', () => {
    expect(
      laplacianVariance(
        image(() => 128),
        SIZE,
        SIZE,
      ),
    ).toBe(0);
  });

  it('is zero for a smooth gradient, which has no edges', () => {
    expect(
      laplacianVariance(
        image((x) => x * 8),
        SIZE,
        SIZE,
      ),
    ).toBeCloseTo(0);
  });

  it('is high for a sharp checkerboard, well above the warning line', () => {
    const checkerboard = image((x, y) => ((x + y) % 2 === 0 ? 0 : 255));
    expect(laplacianVariance(checkerboard, SIZE, SIZE)).toBeGreaterThan(BLUR_VARIANCE_THRESHOLD);
  });

  it('is lower for a blurred edge than for the same edge kept sharp', () => {
    const sharp = image((x) => (x < SIZE / 2 ? 0 : 255));
    const blurred = image((x) => Math.min(255, Math.max(0, (x - 4) * 32)));
    expect(laplacianVariance(blurred, SIZE, SIZE)).toBeLessThan(
      laplacianVariance(sharp, SIZE, SIZE),
    );
  });

  it('is zero for an image too small to have inner pixels', () => {
    expect(laplacianVariance([0, 255, 0, 255], 2, 2)).toBe(0);
  });
});

describe('measureSharpness', () => {
  it('does not measure a PDF', async () => {
    const pdf = new File(['synthetic'], 'synthetic.pdf', { type: 'application/pdf' });
    await expect(measureSharpness(pdf)).resolves.toBeNull();
  });

  it('gives up quietly when the browser cannot decode the image', async () => {
    const photo = new File(['not an image'], 'synthetic.jpg', { type: 'image/jpeg' });
    await expect(measureSharpness(photo)).resolves.toBeNull();
  });
});

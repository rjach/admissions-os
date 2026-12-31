/**
 * A QR code for one short link, made in the browser. The link holds a two-factor
 * secret, so it must never go to an image service.
 *
 * Only what a sign-in link needs (ISO/IEC 18004): byte mode, version 8, error correction
 * level L, mask 0. One fixed size keeps the standard's tables down to the constants below.
 */

/** Modules along one side of a version 8 code. */
export const QR_SIZE = 49;

const BLOCKS = 2;
const DATA_PER_BLOCK = 97;
const CORRECTION_PER_BLOCK = 24;
const DATA_CODEWORDS = BLOCKS * DATA_PER_BLOCK;
/** Four bits of mode, eight of length and four of terminator leave this much text. */
const MAX_TEXT_BYTES = DATA_CODEWORDS - 2;

const BYTE_MODE = 0b0100;
const PAD_CODEWORDS = [0xec, 0x11] as const;
/** Level L with mask 0, and version 8, each with its own check bits (Annexes C and D). */
const FORMAT_BITS = 0x77c4;
const VERSION_BITS = 0x085bc;
const ALIGNMENT_CENTRES = [6, 24, 42] as const;
const TIMING_LINE = 6;
/** x^8 + x^4 + x^3 + x^2 + 1, the field QR error correction works in. */
const FIELD_POLYNOMIAL = 0x11d;

type SetModule = (x: number, y: number, dark: boolean) => void;

function bitOf(value: number, index: number): boolean {
  return ((value >>> index) & 1) === 1;
}

function multiplyInField(left: number, right: number): number {
  let product = 0;
  for (let bit = 7; bit >= 0; bit -= 1) {
    product = (product << 1) ^ ((product >>> 7) * FIELD_POLYNOMIAL);
    if (bitOf(right, bit)) product ^= left;
  }
  return product;
}

/** The Reed-Solomon generator polynomial, highest power first, without its leading 1. */
function correctionDivisor(): number[] {
  let divisor = [1];
  let root = 1;
  for (let degree = 0; degree < CORRECTION_PER_BLOCK; degree += 1) {
    const shifted = [...divisor, 0];
    divisor = shifted.map(
      (term, index) => term ^ (index > 0 ? multiplyInField(divisor[index - 1] ?? 0, root) : 0),
    );
    root = multiplyInField(root, 2);
  }
  return divisor.slice(1);
}

function correctionFor(block: number[], divisor: number[]): number[] {
  let remainder = divisor.map(() => 0);
  for (const codeword of block) {
    const factor = codeword ^ (remainder[0] ?? 0);
    remainder = divisor.map(
      (term, index) => (remainder[index + 1] ?? 0) ^ multiplyInField(term, factor),
    );
  }
  return remainder;
}

/** Mode, length, text and padding, packed into the data codewords. */
function dataCodewords(text: Uint8Array): number[] {
  // The mode takes four bits, so every byte after it straddles two codewords.
  const nibbles = [BYTE_MODE, text.length >>> 4, text.length & 0xf];
  for (const byte of text) nibbles.push(byte >>> 4, byte & 0xf);
  nibbles.push(0);

  const codewords: number[] = [];
  for (let index = 0; index < nibbles.length; index += 2) {
    codewords.push(((nibbles[index] ?? 0) << 4) | (nibbles[index + 1] ?? 0));
  }
  for (let pad = 0; codewords.length < DATA_CODEWORDS; pad += 1) {
    codewords.push(PAD_CODEWORDS[pad % 2 === 0 ? 0 : 1]);
  }
  return codewords;
}

/** Takes one codeword from each block in turn, so damage to one spot is shared between them. */
function interleave(blocks: number[][]): number[] {
  const longest = blocks[0]?.length ?? 0;
  return Array.from({ length: longest }, (_, index) =>
    blocks.map((block) => block[index] ?? 0),
  ).flat();
}

function allCodewords(text: Uint8Array): number[] {
  const data = dataCodewords(text);
  const blocks = Array.from({ length: BLOCKS }, (_, index) =>
    data.slice(index * DATA_PER_BLOCK, (index + 1) * DATA_PER_BLOCK),
  );
  const divisor = correctionDivisor();
  return [
    ...interleave(blocks),
    ...interleave(blocks.map((block) => correctionFor(block, divisor))),
  ];
}

/** A square ring pattern: light at the listed distances from the centre, dark elsewhere. */
function drawRings(set: SetModule, x: number, y: number, radius: number, light: number[]): void {
  for (let dy = -radius; dy <= radius; dy += 1) {
    for (let dx = -radius; dx <= radius; dx += 1) {
      set(x + dx, y + dy, !light.includes(Math.max(Math.abs(dx), Math.abs(dy))));
    }
  }
}

function drawAlignment(set: SetModule): void {
  const last = ALIGNMENT_CENTRES[2];
  for (const x of ALIGNMENT_CENTRES) {
    for (const y of ALIGNMENT_CENTRES) {
      const isFinderCorner =
        (x === TIMING_LINE && y === TIMING_LINE) ||
        (x === TIMING_LINE && y === last) ||
        (x === last && y === TIMING_LINE);
      if (!isFinderCorner) drawRings(set, x, y, 2, [1]);
    }
  }
}

function drawFormat(set: SetModule): void {
  for (let bit = 0; bit < 15; bit += 1) {
    const dark = bitOf(FORMAT_BITS, bit);
    // Around the top-left finder, stepping over the timing lines.
    if (bit < 6) set(8, bit, dark);
    else if (bit < 8) set(8, bit + 1, dark);
    else if (bit === 8) set(7, 8, dark);
    else set(14 - bit, 8, dark);
    // The second copy, split between the other two finders.
    if (bit < 8) set(QR_SIZE - 1 - bit, 8, dark);
    else set(8, QR_SIZE - 15 + bit, dark);
  }
  set(8, QR_SIZE - 8, true);
}

function drawVersion(set: SetModule): void {
  for (let bit = 0; bit < 18; bit += 1) {
    const along = QR_SIZE - 11 + (bit % 3);
    const across = Math.floor(bit / 3);
    set(along, across, bitOf(VERSION_BITS, bit));
    set(across, along, bitOf(VERSION_BITS, bit));
  }
}

function drawFixedPatterns(set: SetModule): void {
  for (let index = 0; index < QR_SIZE; index += 1) {
    set(TIMING_LINE, index, index % 2 === 0);
    set(index, TIMING_LINE, index % 2 === 0);
  }
  for (const [x, y] of [
    [3, 3],
    [QR_SIZE - 4, 3],
    [3, QR_SIZE - 4],
  ] as const) {
    drawRings(set, x, y, 4, [2, 4]);
  }
  drawAlignment(set);
  drawFormat(set);
  drawVersion(set);
}

/** Every module in the order data is laid: column pairs from the right, up then down. */
function* dataPath(): Generator<[x: number, y: number]> {
  let upwards = true;
  for (let right = QR_SIZE - 1; right > 0; right -= 2) {
    if (right === TIMING_LINE) right -= 1;
    for (let step = 0; step < QR_SIZE; step += 1) {
      const y = upwards ? QR_SIZE - 1 - step : step;
      yield [right, y];
      yield [right - 1, y];
    }
    upwards = !upwards;
  }
}

/**
 * Makes the QR code of a short text.
 *
 * @param text - The text a scanner reads back
 * @returns Rows of modules, true for dark, or null when the text does not fit
 */
export function qrMatrix(text: string): boolean[][] | null {
  const bytes = new TextEncoder().encode(text);
  if (bytes.length > MAX_TEXT_BYTES) return null;

  const modules = Array.from({ length: QR_SIZE }, () =>
    new Array<boolean | null>(QR_SIZE).fill(null),
  );
  const set: SetModule = (x, y, dark) => {
    const row = modules[y];
    // The finders' light border runs past the edge of the code.
    if (row && x >= 0 && x < QR_SIZE) row[x] = dark;
  };
  drawFixedPatterns(set);

  const codewords = allCodewords(bytes);
  let position = 0;
  for (const [x, y] of dataPath()) {
    if (modules[y]?.[x] !== null) continue;
    const dark = bitOf(codewords[position >>> 3] ?? 0, 7 - (position & 7));
    const masked = (x + y) % 2 === 0;
    set(x, y, dark !== masked);
    position += 1;
  }
  return modules.map((row) => row.map((dark) => dark === true));
}

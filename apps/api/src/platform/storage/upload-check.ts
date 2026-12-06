/**
 * The upload policy: which files may leave quarantine.
 *
 * Pure functions only. The type of a file is read from its first bytes, never
 * from its name or the content type the browser sent, because both are chosen
 * by whoever uploads it. See the "Malicious upload" row in docs/08-security-soc2.md.
 */

export type AllowedFileType = 'pdf' | 'jpeg' | 'png' | 'heic';

export type RejectionReason = 'type' | 'size' | 'pages' | 'malware' | 'unreadable';

/** What a check decided. Holds no file name and nothing read from the file. */
export type UploadCheckResult =
  { status: 'clean' } | { status: 'rejected'; reason: RejectionReason };

/** What the store reports about a file, before any byte of it is read. */
export interface StoredFileFacts {
  bytes: number;
  /** The format the store detected, such as `pdf` or `jpg`. Empty when it detected none. */
  format: string;
  /** Present for multi-page files. */
  pages?: number;
}

const BYTES_PER_MEGABYTE = 1024 * 1024;
const MAX_UPLOAD_MEGABYTES = 20;
export const MAX_UPLOAD_BYTES = MAX_UPLOAD_MEGABYTES * BYTES_PER_MEGABYTE;
export const MAX_UPLOAD_PAGES = 50;

/** How many leading bytes the type check reads. Enough for every signature below. */
export const SNIFF_BYTES = 16;

const PDF_SIGNATURE = [0x25, 0x50, 0x44, 0x46, 0x2d]; // "%PDF-"
const JPEG_SIGNATURE = [0xff, 0xd8, 0xff];
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

// HEIC and HEIF are ISO media files: a 4-byte box size, the box type `ftyp`,
// then a 4-byte brand. MP4 and AVIF share the layout, so the brand decides.
const ISO_BOX_TYPE_OFFSET = 4;
const ISO_BRAND_OFFSET = 8;
const ISO_BRAND_LENGTH = 4;
const ISO_FILE_TYPE_BOX = 'ftyp';
const HEIF_BRANDS = new Set(['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1']);

/** Format names the store may report for each allowed type. */
const STORED_FORMATS: Record<AllowedFileType, readonly string[]> = {
  pdf: ['pdf'],
  jpeg: ['jpg', 'jpeg'],
  png: ['png'],
  heic: ['heic', 'heif'],
};

/** Types that have pages. The store must report a count for them, or the file cannot be judged. */
const PAGED_TYPES: ReadonlySet<AllowedFileType> = new Set(['pdf']);

function startsWith(prefix: Uint8Array, signature: readonly number[]): boolean {
  return (
    prefix.length >= signature.length && signature.every((byte, index) => prefix[index] === byte)
  );
}

function asciiAt(prefix: Uint8Array, offset: number, length: number): string {
  return String.fromCharCode(...prefix.subarray(offset, offset + length));
}

function isHeif(prefix: Uint8Array): boolean {
  if (prefix.length < ISO_BRAND_OFFSET + ISO_BRAND_LENGTH) return false;
  if (asciiAt(prefix, ISO_BOX_TYPE_OFFSET, ISO_BRAND_LENGTH) !== ISO_FILE_TYPE_BOX) return false;
  return HEIF_BRANDS.has(asciiAt(prefix, ISO_BRAND_OFFSET, ISO_BRAND_LENGTH));
}

/**
 * Reads a file's type from its first bytes.
 *
 * @param prefix - The first bytes of the file; `SNIFF_BYTES` are enough
 * @returns The allowed type the bytes match, or undefined for anything else
 */
export function detectFileType(prefix: Uint8Array): AllowedFileType | undefined {
  if (startsWith(prefix, PDF_SIGNATURE)) return 'pdf';
  if (startsWith(prefix, JPEG_SIGNATURE)) return 'jpeg';
  if (startsWith(prefix, PNG_SIGNATURE)) return 'png';
  if (isHeif(prefix)) return 'heic';
  return undefined;
}

function allowedTypeOfStoredFormat(format: string): AllowedFileType | undefined {
  const normalised = format.toLowerCase();
  const types = Object.keys(STORED_FORMATS) as AllowedFileType[];
  return types.find((type) => STORED_FORMATS[type].includes(normalised));
}

/**
 * Judges what the store reports, before any byte is downloaded.
 *
 * @param facts - Size, format and page count from the store
 * @returns The reason to reject, or undefined when the file may go on to be read and scanned
 */
export function judgeStoredFacts(facts: StoredFileFacts): RejectionReason | undefined {
  const storedType = allowedTypeOfStoredFormat(facts.format);
  if (storedType === undefined) return 'type';
  if (facts.bytes <= 0) return 'unreadable';
  if (facts.bytes > MAX_UPLOAD_BYTES) return 'size';
  if (facts.pages === undefined) return PAGED_TYPES.has(storedType) ? 'unreadable' : undefined;
  return facts.pages > MAX_UPLOAD_PAGES ? 'pages' : undefined;
}

/**
 * Judges a file's first bytes against the format the store reported. Both must
 * name the same allowed type, so a file cannot pass as one type to the store
 * and be another underneath.
 *
 * @param prefix - The first bytes of the file
 * @param storedFormat - The format the store reported
 * @returns `type` when the bytes are not an allowed type or disagree with the store, otherwise undefined
 */
export function judgeContent(
  prefix: Uint8Array,
  storedFormat: string,
): RejectionReason | undefined {
  const detected = detectFileType(prefix);
  if (detected === undefined) return 'type';
  return allowedTypeOfStoredFormat(storedFormat) === detected ? undefined : 'type';
}

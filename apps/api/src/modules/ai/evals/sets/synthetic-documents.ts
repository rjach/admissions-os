import { type AiAttachment } from '../../gateway';

/**
 * Synthetic documents for evaluation sets: plain PDFs with typed lines, one
 * page per array. Every name, number and date in them is invented and in an
 * obviously invalid format.
 *
 * Built by hand because no PDF library is on the allowlist. The standard
 * Helvetica font covers Latin text only, so Devanagari, handwriting, stamps
 * and phone photos cannot be made here; those cases wait for documents made
 * by a person (see the set's notes).
 */

const PAGE_WIDTH = 595;
const PAGE_HEIGHT = 842;
const LEFT_MARGIN = 50;
const TOP_LINE = 790;
const FONT_SIZE = 12;
const LINE_HEIGHT = 18;
const XREF_OFFSET_DIGITS = 10;
const PDF_MEDIA_TYPE = 'application/pdf';

/** Escapes the characters a PDF string literal treats specially. */
function pdfString(text: string): string {
  return `(${text.replace(/[\\()]/g, (character) => `\\${character}`)})`;
}

function pageContent(lines: readonly string[]): string {
  const shown = lines.map((line) => `${pdfString(line)} Tj T*`).join('\n');
  return `BT\n/F1 ${String(FONT_SIZE)} Tf\n${String(LINE_HEIGHT)} TL\n${String(LEFT_MARGIN)} ${String(TOP_LINE)} Td\n${shown}\nET`;
}

/**
 * Builds a PDF with one page of typed lines per entry.
 *
 * @param pages - The lines of each page, Latin text only
 * @returns The file's bytes
 * @throws Error when a line has a character outside Latin-1, which the font cannot show
 */
export function syntheticPdf(pages: readonly (readonly string[])[]): Uint8Array {
  for (const line of pages.flat()) {
    if (!/^[ -ÿ]*$/.test(line)) {
      throw new Error('A synthetic PDF line has a character the standard font cannot show');
    }
  }
  const fontId = 3;
  const firstPageId = 4;
  const pageIds = pages.map((_lines, index) => firstPageId + index * 2);
  const objects: string[] = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${String(id)} 0 R`).join(' ')}] /Count ${String(pages.length)} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  pages.forEach((lines, index) => {
    const contentId = (pageIds[index] ?? 0) + 1;
    const content = pageContent(lines);
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${String(PAGE_WIDTH)} ${String(PAGE_HEIGHT)}] /Contents ${String(contentId)} 0 R /Resources << /Font << /F1 ${String(fontId)} 0 R >> >> >>`,
      `<< /Length ${String(Buffer.byteLength(content, 'latin1'))} >>\nstream\n${content}\nendstream`,
    );
  });

  let body = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(body, 'latin1'));
    body += `${String(index + 1)} 0 obj\n${object}\nendobj\n`;
  });
  const xrefOffset = Buffer.byteLength(body, 'latin1');
  const entries = offsets.map(
    (offset) => `${String(offset).padStart(XREF_OFFSET_DIGITS, '0')} 00000 n \n`,
  );
  body +=
    `xref\n0 ${String(objects.length + 1)}\n0000000000 65535 f \n${entries.join('')}` +
    `trailer\n<< /Size ${String(objects.length + 1)} /Root 1 0 R >>\n` +
    `startxref\n${String(xrefOffset)}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(body, 'latin1'));
}

/**
 * A synthetic PDF as a gateway attachment.
 *
 * @param pages - The lines of each page
 * @returns The attachment
 */
export function syntheticPdfAttachment(pages: readonly (readonly string[])[]): AiAttachment {
  return { mediaType: PDF_MEDIA_TYPE, bytes: syntheticPdf(pages), pages: pages.length };
}

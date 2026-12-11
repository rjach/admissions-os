import { describe, expect, it } from 'vitest';
import { CONSENT_NOTICE, MESSAGE_READING_NOTICE_VERSION, NOTICE_VERSIONS } from './consent-notice';

describe('the consent notice', () => {
  it('is the newest version in the version list', () => {
    expect(NOTICE_VERSIONS.at(-1)).toBe(CONSENT_NOTICE.version);
  });

  it('lists each version once', () => {
    expect(new Set(NOTICE_VERSIONS).size).toBe(NOTICE_VERSIONS.length);
  });

  it('names the version that first asked about messages in the list', () => {
    expect(NOTICE_VERSIONS).toContain(MESSAGE_READING_NOTICE_VERSION);
  });

  it('names Meta as a recipient of WhatsApp messages', () => {
    const text = CONSENT_NOTICE.sections.flatMap((section) => section.paragraphs).join(' ');
    expect(text).toMatch(/Meta, which runs WhatsApp/);
  });

  it('says AI reads WhatsApp messages for drafts and summaries, sends nothing and trains nothing', () => {
    const ai = CONSENT_NOTICE.sections
      .flatMap((section) => section.paragraphs)
      .find((paragraph) => paragraph.startsWith('If you tick the AI reading box'));
    expect(ai).toMatch(/WhatsApp messages/);
    expect(ai).toMatch(/reply drafts and summaries/);
    expect(ai).toMatch(/Nothing it drafts is sent automatically/);
    expect(ai).toMatch(/not used to train AI models/);
  });
});

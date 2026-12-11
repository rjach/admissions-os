import type { ConsentNotice } from '@aos/shared';

/**
 * The consent notice a student or guardian reads before consenting
 * (founder's decision, area 8; docs/03-workflows.md, Onboarding).
 *
 * AWAITING COUNSEL REVIEW. This is a plain-language draft written by the
 * product team, not legal text. It must be reviewed by counsel in Nepal and
 * Australia before real students see it. English only: Nepali text needs a
 * native speaker (CLAUDE.md, "Writing style").
 *
 * Every change to the wording is a new version. A consent record stores the
 * version it was given to, and the portal refuses a consent to any other
 * version than this one. No figures, promises or outcomes here
 * (.claude/rules/claims-and-wording.md).
 *
 * draft-3 (9 December 2026) added AI reading of WhatsApp messages and Meta as a
 * recipient. A consent to an earlier version still covers AI reading of
 * documents, but not of messages (consent.service.ts, aiConsentCovers).
 */
export const CONSENT_NOTICE: ConsentNotice = {
  version: '2026-12-09.draft-3',
  language: 'en',
  title: 'How your consultancy uses your information',
  sections: [
    {
      heading: 'What we collect',
      paragraphs: [
        'Your name, contact details, date of birth and passport details.',
        'Your study history, test results, work history and travel history.',
        'Documents you or your family give us, such as academic records, bank statements, ' +
          'income and property papers, and family records.',
        'Details of your sponsors, if someone is paying for your studies.',
      ],
    },
    {
      heading: 'Why we use it',
      paragraphs: [
        'To give you the services in your service agreement: choosing courses, applying to ' +
          'education providers, preparing your student visa application and keeping your file ' +
          'in order.',
        'To keep the records the law requires us to keep about our work for you.',
        'We do not sell your information, and we do not use it to advertise to you.',
      ],
    },
    {
      heading: 'Who receives it',
      paragraphs: [
        'The staff of this consultancy who work on your file.',
        'The education providers you choose to apply to.',
        'The Australian Government, when your visa application is lodged.',
        'Admissions OS, the software company that runs this portal for the consultancy. It ' +
          'stores your information for the consultancy and does not use it for anything else.',
        'Meta, which runs WhatsApp, for the messages you exchange with the consultancy through ' +
          'its WhatsApp number.',
        'If you tick the AI reading box: an AI service that reads your documents to help staff ' +
          'find missing or mismatched details, and reads your WhatsApp messages with the ' +
          'consultancy to give staff reply drafts and summaries of the conversation. Staff check ' +
          'everything it finds. Nothing it drafts is sent automatically: a member of staff reads ' +
          'and edits each reply and sends it themselves. It is not used to train AI models.',
      ],
    },
    {
      heading: 'Where it is stored',
      paragraphs: [
        'On servers run by the software company and its technology providers. Some of these ' +
          'are outside Nepal. Your information also goes to Australia when you apply to an ' +
          'Australian education provider or for an Australian visa. This is why we ask you to ' +
          'agree separately to sending your information abroad.',
        'The technology providers and the countries they use are listed on the subprocessor ' +
          'list on the Admissions OS website.',
      ],
    },
    {
      heading: 'How long we keep it',
      paragraphs: [
        'While we work on your file and while you study abroad, and for a period after that. ' +
          'Then your documents are deleted and only a short record of our work for you is kept, ' +
          'for as long as the law requires.',
      ],
    },
    {
      heading: 'Your choices',
      paragraphs: [
        'You can see the information we hold about you, ask us to correct it, or ask us to ' +
          'delete it, from the Privacy page of this portal.',
        'You can withdraw your consent at any time from the Privacy page. After you withdraw, ' +
          'AI reading of your documents and messages stops. If your file has not reached the Documents ' +
          'step, it will not move on until you consent again. If it has, tell your counsellor ' +
          'what you want to happen next.',
        'Withdrawing does not delete information already held. To ask for deletion, send a ' +
          'request from the Privacy page. Records the law requires us to keep are kept.',
        'AI reading is optional. Saying no does not stop the service. Staff check your ' +
          'documents and write their replies by hand instead.',
        'If you are under 18, a parent or guardian gives this consent for you.',
      ],
    },
  ],
};

/**
 * Every version of the notice ever shown, oldest first. A consent record names
 * one of these. Append a new version here when the wording changes; never
 * reorder or remove one, because the AI consent check compares positions.
 */
export const NOTICE_VERSIONS: readonly string[] = [
  '2026-12-08.draft-1',
  '2026-12-08.draft-2',
  '2026-12-09.draft-3',
];

/** The first notice that asked for AI reading of WhatsApp messages. */
export const MESSAGE_READING_NOTICE_VERSION = '2026-12-09.draft-3';

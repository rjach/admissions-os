import { pino, type DestinationStream, type Logger } from 'pino';

export const REDACTED = '[redacted]';
export const UNMATCHED_ROUTE = 'unmatched';

/**
 * Field names that hold secrets or personal data. They are removed wherever
 * they appear at the top level of a log entry or one level down, which covers
 * `logger.info({ student })` and `logger.info({ body: { student } })`.
 *
 * Adding a field that holds personal data: add its name here in the same change.
 * See .claude/rules/personal-data.md.
 */
const SENSITIVE_FIELDS = [
  'password',
  'passwordHash',
  'token',
  'tokenHash',
  'payloadSealed',
  'deliveryKey',
  'claimId',
  'clientAddress',
  'userAgent',
  // Support sessions (Release 1, area 11).
  'handoffCodeHash',
  'inviteTokenHash',
  'inviteUrl',
  'totpSecretEncrypted',
  'otpauthUri',
  'secret',
  'authorization',
  'cookie',
  'email',
  'phone',
  'name',
  'displayName',
  'fullName',
  'address',
  'dateOfBirth',
  'passportNumber',
  'citizenshipNumber',
  'accountNumber',
  'balance',
  'income',
  'documentText',
  // Students core (Release 1, area 1).
  'phoneKey',
  'dateOfBirthSealed',
  'passportNumberSealed',
  // Free text that can name people: notes, contact summaries, next actions, task titles,
  // and search text.
  'text',
  'summary',
  'nextAction',
  'title',
  // Free text an admin writes about a tenant; it can name people.
  'reason',
  // Documents, templates and agreements (Release 1, area 2): reasons a student reads,
  // sealed checklist facts and finding values, generated agreement text, and the
  // signed links and form fields of uploads and downloads. (`signature` stays readable:
  // the upload check logs the malware signature name under it.)
  'statusReason',
  'decisionReason',
  'revokeReason',
  'resolutionNote',
  'factsSealed',
  'facts',
  'valuesSealed',
  'renderedText',
  'services',
  'fees',
  'institutions',
  'uploadUrl',
  'url',
  'fields',
  // AI document reading (Release 1, area 3): values copied from a document, and the
  // name pairs sent for comparison across scripts.
  'valueAsWritten',
  'namePairs',
  // Providers and applications (Release 1, area 4): free text that can name people, and
  // the provider's ID for one student's application.
  'allocationNote',
  'note',
  'externalReference',
  // NOC, visa cases and funds worksheets (Release 1, area 5): identifiers and dates of one
  // student's NOC, CoE, OSHC, lodgement and grant; sealed health, refusal and funds values;
  // and the worksheet's amounts and family counts as sent in a body.
  'nocNumber',
  'nocAppliedOn',
  'nocIssuedOn',
  'coeNumber',
  'coe',
  'oshc',
  'oshcStartsOn',
  'oshcEndsOn',
  'healthExamination',
  'healthExaminationSealed',
  'biometricsOn',
  'lodgement',
  'lodgedOn',
  'lodgementReference',
  'grantedOn',
  'visaExpiresOn',
  'conditions',
  'grantConditions',
  'refusal',
  'refusalSealed',
  'categories',
  'amountsSealed',
  'evidence',
  'exchangeRate',
  'partnerCount',
  'childCount',
  'tuitionFirstYearAudMinor',
  'travelAudMinor',
  // Fees (Release 1, area 6): amounts charged, paid and refunded to one student, bank and
  // transaction references, and free text on overrides, voids and refund decisions.
  'amountMinor',
  'subtotalMinor',
  'vatMinor',
  'totalMinor',
  'receivedMinor',
  'owedMinor',
  'lines',
  'bankReference',
  'reference',
  'bank',
  'paidOn',
  'overrideReason',
  'voidReason',
  'decisionNote',
  // Compliance hub (Release 1, area 7): the person who complained and how to reach them,
  // the resolution, a colleague's degree or training, a report's frozen student list, and
  // CSV exports (student names, amounts).
  'complainant',
  'complainantName',
  'complainantContact',
  'resolution',
  'institution',
  'provider',
  'snapshot',
  'content',
  'studentsSent',
  'remittances',
  'outstandingMinor',
  'csv',
  // Student portal (Release 1, area 8): one-time code and session hashes, the masked
  // address a code went to, and the name of a guardian who gave consent.
  'codeHash',
  'secretHash',
  'maskedEmail',
  'guardianName',
  // Student portal, part 2: the profile lists the student writes (sponsors, education, work,
  // tests, travel and the sealed visa history with refusal notes), portal messages, the name
  // typed to accept an agreement, data requests and their decisions, and the privacy export.
  'sponsors',
  'education',
  'work',
  'tests',
  'travel',
  'visaHistory',
  'visaHistorySealed',
  'refusalNote',
  'relationship',
  'employer',
  'score',
  'body',
  'typedName',
  'signedTypedName',
  'signedName',
  'details',
  'profile',
  'contact',
  'messages',
  // WhatsApp (Release 1, area 9): the contact's WhatsApp ID, number and profile name, the
  // sealed webhook batch, the business's access token sealed and in clear, Meta's OAuth code
  // sealed, and the connect state's hashes.
  'waId',
  'contactWaId',
  'contactPhone',
  'profileName',
  'batch',
  'batchSealed',
  'accessToken',
  'tokenSealed',
  'codeSealed',
  'stateHash',
  'sessionBinding',
  // WhatsApp inbox, part B: a template's variables as typed and as stored, and the AI inputs
  // (the conversation as the model reads it, the fee schedule and the pack requirements).
  'parameters',
  'templateParameters',
  'transcript',
  'feeSchedule',
  'requirements',
];

const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  ...SENSITIVE_FIELDS.flatMap((field) => [field, `*.${field}`, `*.*.${field}`]),
];

interface LoggerOptions {
  level: string;
  /** Readable output for a developer's terminal. Never in production: it is slow. */
  pretty: boolean;
}

/**
 * Creates the application logger. This is the only place pino is configured,
 * so redaction cannot be skipped by creating a second logger.
 *
 * @param options - Level and output format
 * @param destination - Where to write. Tests pass a stream to read entries back
 * @returns A logger that removes secrets and personal data from every entry
 */
export function createLogger(options: LoggerOptions, destination?: DestinationStream): Logger {
  const config = {
    level: options.level,
    redact: { paths: REDACT_PATHS, censor: REDACTED },
    // The path and query a client sends can hold anything, including a passport number,
    // so the matched route pattern (`/students/:studentId`) is logged instead.
    serializers: {
      req: (request: { method: string; id: string; routeOptions?: { url?: string } }) => ({
        method: request.method,
        route: request.routeOptions?.url ?? UNMATCHED_ROUTE,
        requestId: request.id,
      }),
    },
    ...(options.pretty ? { transport: { target: 'pino-pretty' } } : {}),
  };
  return destination ? pino(config, destination) : pino(config);
}

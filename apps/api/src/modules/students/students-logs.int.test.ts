import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { createDatabase, type Database } from '../../platform/db/database';
import { captureLogs, type CapturedLogger } from '../../test/log-capture';
import { findSyntheticData, SYNTHETIC } from '../../test/synthetic';
import {
  buildSessionApp,
  createTestOrganisation,
  type SessionApp,
  type TestOrganisation,
} from '../../test/tenant-harness';

/**
 * The students-core routes with the production logger at its most verbose:
 * names, phones, emails, passport numbers, search text and note text sent
 * through them must not appear in any log line, including on failures.
 */

let db: Database;
let session: SessionApp;
let logs: CapturedLogger;
let org: TestOrganisation;

beforeAll(async () => {
  db = createDatabase(inject('databaseUrl'));
  logs = captureLogs('trace');
  session = await buildSessionApp(db, { logger: logs.logger });
  org = await createTestOrganisation(db, 'students-logs');
});

afterAll(async () => {
  await session.app.close();
  await db.disconnect();
});

describe('students core keeps personal data out of the logs', () => {
  it('logs none of it on success or on refusal', async () => {
    session.signInAs(org.owner);
    const created = await session.request('POST', '/students', {
      fullName: SYNTHETIC.studentName,
      phone: '+977 9800000001',
      email: SYNTHETIC.email,
      branchId: org.branchId,
      passportNumber: SYNTHETIC.passportNumber,
    });
    const { studentId } = created.json<{ studentId: string }>();
    await session.request('POST', '/students/search', { text: SYNTHETIC.studentName });
    await session.request('POST', `/students/${studentId}/reveal/passport-number`);
    await session.request('POST', `/students/${studentId}/notes`, {
      kind: 'note',
      text: `About ${SYNTHETIC.passportNumber}`,
    });
    await session.request('POST', '/leads', {
      fullName: SYNTHETIC.studentName,
      phone: '9800000002',
      email: SYNTHETIC.email,
      source: 'walk_in',
      branchId: org.branchId,
    });
    // Refused: invalid input that carries the values, and a role without access.
    await session.request('POST', '/students', {
      fullName: SYNTHETIC.studentName,
      phone: SYNTHETIC.phone,
      passportNumber: `${SYNTHETIC.passportNumber}!`,
      branchId: org.branchId,
    });
    session.signInAs(org.frontDesk);
    await session.request('POST', '/students/search', { text: SYNTHETIC.studentName });

    expect(logs.lines.length).toBeGreaterThan(0);
    expect(findSyntheticData(logs.lines.join('\n'))).toBeUndefined();
  });
});

import { describe, expect, it } from 'vitest';
import { billingJobs } from './modules/billing';
import { complianceJobs } from './modules/compliance';
import { documentJobs } from './modules/documents';
import { messagingJobs } from './modules/messaging';
import { organisationDataJobs } from './modules/organisation-data';

/**
 * Which job kinds run while their organisation is suspended
 * (docs/12-platform-admin.md, "Suspension"): only exporting and paying.
 * Every list server.ts gives the runner is built here with stand-in
 * dependencies (nothing runs), so a new kind marked by mistake, or a mark
 * removed, fails this test.
 */

const stub = {} as never;

const registered = [
  ...documentJobs(stub),
  ...complianceJobs(stub),
  ...messagingJobs({ setup: { mode: 'off' }, fieldKey: stub, packs: stub }),
  ...organisationDataJobs(stub),
  ...billingJobs(stub),
];

describe('job kinds while suspended', () => {
  it('runs only the export and paying kinds for a suspended organisation', () => {
    const marked = registered
      .filter((job) => job.definition.runsWhileSuspended === true)
      .map((job) => job.definition.kind)
      .sort();
    expect(marked).toEqual([
      'billing.dodo_checkout',
      'billing.dodo_event',
      'organisation.export',
      'organisation.export_expire',
    ]);
  });

  it.each(['whatsapp.send', 'whatsapp.inbound', 'whatsapp.assist', 'document.check'])(
    'parks %s until the organisation is restored',
    (kind) => {
      const job = registered.find((candidate) => candidate.definition.kind === kind);
      expect(job).toBeDefined();
      expect(job?.definition.runsWhileSuspended).toBeUndefined();
    },
  );
});

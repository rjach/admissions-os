import type { FeeApplication } from '@aos/shared';
import { RemittanceSection } from '@/components/applications/remittance-section';
import { formatIntake } from '@/lib/format';

/**
 * Money the bank sent to institutions, one section per application, on the
 * student's fees page. Finance records remittances here: it may not open
 * the application itself (QA B-015).
 */
export function ApplicationRemittances({
  applications,
  canRecord,
}: {
  applications: FeeApplication[];
  canRecord: boolean;
}) {
  return (
    <div className="mt-10 grid gap-8">
      {applications.map((application) => (
        <RemittanceSection
          key={application.id}
          applicationId={application.id}
          nocIssued={application.nocIssued}
          canRecord={canRecord}
          title={`Remittances to ${application.providerName}`}
          description={`${application.courseName}, ${formatIntake(application.intake)} intake. Payments the bank sent to the institution.`}
        />
      ))}
    </div>
  );
}

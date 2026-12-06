import { EmptyState, Section } from '@aos/ui';
import { AllDoneIllustration, NoRecordsIllustration } from '@/illustrations';

/**
 * Said wherever findings are shown (claims-and-wording.md, "Always"). A
 * finding says what differs and where; it never says a document is fake.
 */
export const FINDINGS_NOTE =
  'Findings come from automatic checks that compare documents. Each says what differs and where. They assist your review and do not verify whether a document is authentic.';

/**
 * The findings for one document. Document checks (Release 1, area 3) fill
 * this; until they run, it says there are none yet. Findings are neutral
 * observations for a person to look at, never a verdict.
 */
export function FindingsPanel({ openFindingCount }: { openFindingCount: number }) {
  return (
    <Section title="Findings" description={FINDINGS_NOTE} card={false}>
      {openFindingCount === 0 ? (
        <EmptyState
          illustration={AllDoneIllustration}
          className="py-8"
          title="No findings yet"
          description="When document checks run, anything that differs between this document and the rest of the file is listed here for you to look at."
        />
      ) : (
        <EmptyState
          illustration={NoRecordsIllustration}
          className="py-8"
          title={
            openFindingCount === 1
              ? 'One finding to look at'
              : `${String(openFindingCount)} findings to look at`
          }
          description="Their details appear here when document checks are switched on for your organisation. The file cannot be approved while findings are open."
        />
      )}
    </Section>
  );
}

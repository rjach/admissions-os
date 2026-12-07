import { Badge, buttonVariants, ListSkeleton, Section } from '@aos/ui';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ChecklistSummary } from '@/components/documents/checklist-summary';
import { groupChecklist } from '@/components/documents/checklist-groups';
import { RecordList, RecordRow } from '@/components/record-list';
import { ErrorState, NoRecordsState } from '@/components/states';
import { ITEM_STATUS_LABELS, ITEM_STATUS_TONES } from '@/lib/document-labels';
import { documentTypeName } from '@/lib/document-type-names';
import { checklistQueryOptions } from '@/lib/documents-api';

/**
 * The student's checklist from the country packs, read on the visa case: the
 * same query and summary as the Documents tab, with the pack versions and
 * review dates, and each document's status. Uploads and reviews happen on the
 * Documents tab.
 */
export function VisaChecklist({ studentId }: { studentId: string }) {
  const checklist = useQuery(checklistQueryOptions(studentId));
  const documentsLink = (
    <Link
      to="/students/$studentId/documents"
      params={{ studentId }}
      className={buttonVariants({ variant: 'secondary', size: 'sm' })}
    >
      Open the documents
    </Link>
  );
  return (
    <Section title="Checklist" card={false} actions={documentsLink}>
      {checklist.isPending ? (
        <ListSkeleton rows={4} label="Loading the checklist" />
      ) : checklist.isError ? (
        <ErrorState error={checklist.error} onRetry={() => void checklist.refetch()} />
      ) : checklist.data.checklist === null ? (
        <NoRecordsState
          title="No checklist yet"
          description="The checklist lists every document this student needs, from the country packs. Build it on the Documents tab."
        />
      ) : (
        <>
          <ChecklistSummary checklist={checklist.data.checklist} />
          {groupChecklist(checklist.data.checklist.items).map((group) => (
            <div key={group.id} className="mb-6 grid gap-2">
              <h3 className="text-[13px] font-medium">{group.title}</h3>
              <RecordList label={group.title}>
                {group.items.map((item) => (
                  <RecordRow key={item.id} className="flex-wrap sm:flex-nowrap">
                    <span className="min-w-0 flex-1 text-[13px]">
                      {documentTypeName(item.documentType, item.nameEn)}
                    </span>
                    <Badge tone={ITEM_STATUS_TONES[item.status]} dot>
                      {ITEM_STATUS_LABELS[item.status]}
                    </Badge>
                  </RecordRow>
                ))}
              </RecordList>
            </div>
          ))}
        </>
      )}
    </Section>
  );
}

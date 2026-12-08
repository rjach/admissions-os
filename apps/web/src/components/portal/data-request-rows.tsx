import { type DataRequest } from '@aos/shared';
import { Badge, Button } from '@aos/ui';
import { Link } from '@tanstack/react-router';
import { ArrowRight } from 'lucide-react';
import { useState } from 'react';
import { RecordList, RecordRow } from '@/components/record-list';
import { formatDateTime } from '@/lib/format';
import {
  DATA_REQUEST_KIND_LABELS,
  DATA_REQUEST_STATUS_LABELS,
  DATA_REQUEST_STATUS_TONES,
} from '@/lib/portal-labels';
import { DecideDataRequestDialog } from './decide-data-request-dialog';

/**
 * Correction and deletion requests, each with the student's words and, once
 * decided, the decision. Open ones offer "Decide". Text is shown as written,
 * never as markup.
 */
export function DataRequestRows({
  requests,
  linkToStudent,
}: {
  requests: DataRequest[];
  /** In the compliance hub each row links to its student; on the student record it does not. */
  linkToStudent: boolean;
}) {
  const [deciding, setDeciding] = useState<DataRequest | null>(null);
  return (
    <>
      <RecordList label="Data requests">
        {requests.map((request) => (
          <RecordRow key={request.id} className="flex-wrap items-start">
            <div className="grid min-w-0 flex-1 basis-60 gap-1">
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="text-sm font-medium">
                  {DATA_REQUEST_KIND_LABELS[request.kind]}
                </span>
                <Badge tone={DATA_REQUEST_STATUS_TONES[request.status]} dot>
                  {DATA_REQUEST_STATUS_LABELS[request.status]}
                </Badge>
              </p>
              <p className="text-muted-foreground text-xs">
                {`Received ${formatDateTime(request.createdAt)}`}
              </p>
              <p className="text-sm leading-relaxed break-words whitespace-pre-wrap">
                {request.details}
              </p>
              {request.decisionNote ? (
                <div className="bg-muted mt-1 grid gap-0.5 rounded-md px-3 py-2">
                  <span className="text-muted-foreground text-xs">
                    {request.decidedAt
                      ? `Decided by ${request.decidedBy?.name ?? 'a former colleague'}, ${formatDateTime(request.decidedAt)}`
                      : 'Decision'}
                  </span>
                  <span className="text-[13px] break-words whitespace-pre-wrap">
                    {request.decisionNote}
                  </span>
                </div>
              ) : null}
              {linkToStudent ? (
                <Link
                  to="/students/$studentId/portal"
                  params={{ studentId: request.studentId }}
                  className="text-primary-ink inline-flex items-center gap-1 text-[13px] font-medium hover:underline"
                >
                  Open the student
                  <ArrowRight aria-hidden="true" className="size-3.5" />
                </Link>
              ) : null}
            </div>
            {request.status === 'open' ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setDeciding(request)}
                aria-label={`Decide the ${DATA_REQUEST_KIND_LABELS[request.kind].toLowerCase()} received ${formatDateTime(request.createdAt)}`}
              >
                Decide
              </Button>
            ) : null}
          </RecordRow>
        ))}
      </RecordList>
      {deciding ? (
        <DecideDataRequestDialog request={deciding} onClose={() => setDeciding(null)} />
      ) : null}
    </>
  );
}

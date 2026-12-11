import { type RetentionSchedule } from '@aos/shared';
import { Section } from '@aos/ui';

const HEAD = 'text-muted-foreground px-4 py-2 text-left text-xs font-medium';
const CELL = 'px-4 py-2.5 align-top';

/**
 * How long each kind of record is kept, read only. Until automatic deletion
 * exists the page says plainly that nothing is deleted by it yet.
 */
export function RetentionTable({ schedule }: { schedule: RetentionSchedule }) {
  return (
    <Section
      title="How long records are kept"
      description={
        schedule.enforced
          ? 'Records are deleted or archived on this schedule.'
          : 'This is the schedule Admissions OS will follow. Automatic deletion is not built yet, so nothing is deleted on this schedule today: your records are kept until then.'
      }
    >
      {/* `relative`: anything absolute inside stays clipped by the strip (L-009). */}
      <div
        role="region"
        aria-label="Retention schedule"
        tabIndex={0}
        className="focus-visible:ring-ring/40 relative overflow-x-auto rounded-lg outline-none focus-visible:ring-2"
      >
        <table className="w-full min-w-[36rem] text-[13px]">
          <caption className="sr-only">Retention schedule</caption>
          <thead className="border-b">
            <tr>
              <th scope="col" className={HEAD}>
                Record
              </th>
              <th scope="col" className={HEAD}>
                Kept for
              </th>
              <th scope="col" className={HEAD}>
                Then
              </th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {schedule.rows.map((row) => (
              <tr key={row.record}>
                <th scope="row" className={`${CELL} text-left font-medium`}>
                  {row.record}
                </th>
                <td className={CELL}>{row.keep}</td>
                <td className={CELL}>{row.then}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-muted-foreground border-t px-4 py-3 text-xs leading-snug">
        {schedule.editable
          ? `Source: ${schedule.source}`
          : `You cannot change this schedule in this release. Source: ${schedule.source}`}
      </p>
    </Section>
  );
}

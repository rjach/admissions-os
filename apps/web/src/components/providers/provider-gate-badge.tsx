import { type ProviderGate } from '@aos/shared';
import { Badge } from '@aos/ui';

/** Whether a provider can take applications today, in words and colour. */
export function ProviderGateBadge({
  gates,
  archived,
}: {
  gates: readonly ProviderGate[];
  archived: boolean;
}) {
  if (archived) return <Badge tone="neutral">Archived</Badge>;
  if (gates.length === 0) {
    return (
      <Badge tone="success" dot>
        Open for applications
      </Badge>
    );
  }
  return (
    <Badge tone="warning" dot>
      {gates.length === 1
        ? '1 step before applications'
        : `${String(gates.length)} steps before applications`}
    </Badge>
  );
}

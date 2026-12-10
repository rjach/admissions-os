/**
 * A plan as people say it, "Office", with its code beside it for us. Only the
 * code when the plan record is missing.
 */
export function PlanLabel({ name, code }: { name: string | null; code: string }) {
  if (!name) return <span className="font-mono text-xs">{code}</span>;
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-1.5">
      <span>{name}</span>
      <span className="text-muted-foreground font-mono text-xs font-normal">{code}</span>
    </span>
  );
}

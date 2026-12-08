import { type WordingCategory } from '@aos/shared';
import { TriangleAlert } from 'lucide-react';
import { WORDING_CATEGORY_TEXT } from '@/lib/inbox-labels';

/**
 * A template whose approved body has wording we never send ourselves
 * (claims-and-wording.md). A warning, not a block: it is Meta's approved
 * text, and a person decides. Each kind is its own line, so every sentence
 * can be translated whole.
 */
export function TemplateWordingWarning({ categories }: { categories: readonly WordingCategory[] }) {
  return (
    <div
      role="note"
      className="bg-warning/10 grid gap-1.5 rounded-md px-3 py-2.5 text-[13px] leading-snug"
    >
      <p className="flex items-start gap-2">
        <TriangleAlert aria-hidden="true" className="text-warning mt-px size-4 shrink-0" />
        <span>
          This template contains wording regulators may treat as a promised outcome or an
          inducement. Check it before sending.
        </span>
      </p>
      <ul aria-label="Wording found" className="text-muted-foreground grid gap-0.5 pl-6">
        {categories.map((category) => (
          <li key={category} className="list-disc">
            {WORDING_CATEGORY_TEXT[category]}
          </li>
        ))}
      </ul>
    </div>
  );
}

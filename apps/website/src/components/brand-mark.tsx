/** The mark: a file with its corner folded and a reviewer's tick. */
export function BrandMark({ className = 'brand-mark' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true" fill="none">
      <path
        d="M7 3.5h12.5L26 10v17.5a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-23a1 1 0 0 1 1-1Z"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path d="M19.5 3.5V10H26" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      <path
        d="m11 19 3.5 3.5L21.5 15"
        stroke="currentColor"
        strokeWidth="2.25"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

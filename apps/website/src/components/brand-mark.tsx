import { useId } from 'react';

/** The mark, the same as the staff app's: the tile with the lowercase a and its destination point. */
export function BrandMark({ className = 'brand-mark' }: { className?: string }) {
  const gradientId = useId();
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true" fill="none">
      <defs>
        <linearGradient
          id={gradientId}
          x1="4"
          y1="2"
          x2="28"
          y2="30"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#6865F2" />
          <stop offset="1" stopColor="#3A2FB0" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="8.5" fill={`url(#${gradientId})`} />
      <rect x=".5" y=".5" width="31" height="31" rx="8" stroke="#fff" strokeOpacity=".16" />
      <circle cx="14" cy="18.5" r="5.2" stroke="#fff" strokeWidth="2.6" />
      <path d="M19.2 24V13.5" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" />
      <circle cx="23.5" cy="9" r="2.1" fill="#fff" />
    </svg>
  );
}

/** The mark and the name, with "OS" in the quieter weight the staff app uses. */
export function Brand() {
  return (
    <>
      <BrandMark />
      <span>
        Admissions<span className="brand-os"> OS</span>
      </span>
    </>
  );
}

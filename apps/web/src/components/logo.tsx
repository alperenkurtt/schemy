/** Two small tables joined by a relation line. */
export function Logo({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 font-semibold tracking-tight text-text ${className}`}>
      <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden>
        <rect x="1.5" y="2.5" width="8" height="6" rx="1.5" stroke="var(--accent)" strokeWidth="1.5" />
        <rect x="10.5" y="11.5" width="8" height="6" rx="1.5" stroke="var(--accent)" strokeWidth="1.5" />
        <path d="M5.5 8.5v4.5a1.5 1.5 0 0 0 1.5 1.5h3.5" stroke="var(--muted)" strokeWidth="1.5" />
      </svg>
      Schemy
    </span>
  );
}

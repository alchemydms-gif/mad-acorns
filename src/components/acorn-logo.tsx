export function AcornLogo({ className = "size-7" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 32 32" aria-hidden="true">
      <path d="M16 4v4" stroke="#6b3d14" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M5 13c0-4 5-6 11-6s11 2 11 6v1H5z" fill="#6b3d14" />
      <path d="M7 14h18c0 8-4 14-9 14S7 22 7 14z" fill="#c9792f" />
      <path
        d="M11 16c0 5 2 9 5 10"
        stroke="#e9ad6a"
        strokeWidth="2"
        fill="none"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function Wordmark() {
  return (
    <span className="inline-flex items-center gap-2 font-display text-xl font-bold text-ink">
      <AcornLogo />
      MadAcorns
    </span>
  );
}

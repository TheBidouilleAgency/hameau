/**
 * Hameau's mark: the hamlet's rooftops and one lit window (the landing's logo). The window is the
 * only gold in the band, like the brand: gold is for what is "lit".
 */
export function Logo({ className = "brand-logo" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 120 120" aria-hidden="true" focusable="false">
      <path
        d="M8 94V68l20-18 18 16v-8l22-22 22 22v4l8-7v-9h7v15l7 6v27z"
        fill="none"
        stroke="#fdf6e3"
        strokeWidth="6.5"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <rect x="61" y="66" width="14" height="14" rx="3" fill="#f2c14e" />
    </svg>
  );
}

import { brand } from "@/lib/brand";

/** The company's logo mark (the Rising Monolith). The block takes the text colour. */
export function CompanyMark({ size = 22 }: { size?: number }) {
  return (
    <svg viewBox="0 0 120 120" width={size} height={size} aria-hidden="true" className="shrink-0">
      <g strokeLinejoin="round" strokeWidth={4}>
        <path d="M32 53 L88 29 V114 H32 Z" fill="currentColor" stroke="currentColor" />
        <path d="M32 39 L88 15 V5 L32 29 Z" fill="#3B82F6" stroke="#3B82F6" />
      </g>
    </svg>
  );
}

/** "A product of Mbabazi Technologies Inc", linked to the company site. */
export function CompanyCredit({ className = "" }: { className?: string }) {
  return (
    <a
      href={brand.company.url}
      target="_blank"
      rel="noopener noreferrer"
      className={`inline-flex min-h-11 items-center gap-2 hover:underline ${className}`}
    >
      <CompanyMark />
      <span>A product of {brand.company.name}</span>
    </a>
  );
}

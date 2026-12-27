import Link from "next/link";

/** One person in a list: their name, what you'd want to know, and anything to notice. */
export function PersonRow({
  href,
  name,
  detail,
  aside,
  tags = [],
}: {
  href: string;
  name: string;
  detail: string;
  aside?: string | null;
  tags?: string[];
}) {
  return (
    <Link href={href} className="group flex flex-wrap items-baseline justify-between gap-x-5 gap-y-0.5 py-4">
      <span className="min-w-0 flex-1 basis-56">
        <span className="block font-bold [overflow-wrap:anywhere] group-hover:underline">{name}</span>
        <span className="block text-muted [overflow-wrap:anywhere]">{detail}</span>
      </span>
      {(aside || tags.length > 0) && <span className="font-semibold text-muted">{[...tags, aside].filter(Boolean).join(", ")}</span>}
    </Link>
  );
}

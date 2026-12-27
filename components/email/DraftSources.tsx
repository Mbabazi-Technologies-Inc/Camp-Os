import Link from "next/link";

export interface DraftSource {
  id: string | null;
  title: string;
}

/**
 * "From your camp answers: ..." under a reply, so the director can see where it
 * came from. When no answer matched, they're told to check it. Replies that
 * weren't written from camp answers (null) show nothing.
 */
export function DraftSources({ sources }: { sources: DraftSource[] | null | undefined }) {
  if (!Array.isArray(sources)) return null;

  if (sources.length === 0) {
    return (
      <p className="mt-4 rounded-xl bg-accent-soft px-4 py-3 font-medium" data-testid="draft-sources">
        No camp answer found for this one, so please check it carefully.
      </p>
    );
  }

  return (
    <p className="mt-4 rounded-xl bg-surface-muted px-4 py-3 font-medium" data-testid="draft-sources">
      From your camp answers:{" "}
      {sources.map((source, i) => (
        <span key={`${source.id ?? source.title}-${i}`}>
          {i > 0 && ", "}
          {source.id ? (
            <Link href={`/knowledge-base/${source.id}`} className="font-bold underline underline-offset-4">
              {source.title}
            </Link>
          ) : (
            <span className="font-bold">{source.title}</span>
          )}
        </span>
      ))}
    </p>
  );
}

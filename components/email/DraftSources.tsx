import Link from "next/link";
import { BookOpen, CircleAlert } from "lucide-react";

export interface DraftSource {
  id: string | null;
  title: string;
}

/**
 * "Based on: <camp answer>" under a draft (#37), so the director can see the
 * reply came from the camp's own knowledge base. When no entry matched, the
 * director is told to check the draft. Drafts saved before sources were
 * recorded (null) show nothing.
 */
export function DraftSources({ sources }: { sources: DraftSource[] | null | undefined }) {
  if (!Array.isArray(sources)) return null;

  if (sources.length === 0) {
    return (
      <p className="mt-3 flex items-start gap-1.5 text-xs text-warning" data-testid="draft-sources">
        <CircleAlert size={14} className="mt-px shrink-0" />
        <span>No camp answer found: check this draft before approving it.</span>
      </p>
    );
  }

  return (
    <p className="mt-3 flex items-start gap-1.5 text-xs text-muted" data-testid="draft-sources">
      <BookOpen size={14} className="mt-px shrink-0 text-primary" />
      <span>
        Based on:{" "}
        {sources.map((source, i) => (
          <span key={`${source.id ?? source.title}-${i}`}>
            {i > 0 && ", "}
            {source.id ? (
              <Link href={`/knowledge-base/${source.id}`} className="font-medium text-primary hover:underline">
                {source.title}
              </Link>
            ) : (
              <span className="font-medium text-foreground">{source.title}</span>
            )}
          </span>
        ))}
      </span>
    </p>
  );
}

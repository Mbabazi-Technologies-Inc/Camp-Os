"use client";

import Link from "next/link";
import { useState } from "react";

interface Answer {
  id: string;
  title: string;
  content: string;
}

/** Every camp answer, with a search box that filters as you type. */
export function AnswerList({ answers }: { answers: Answer[] }) {
  const [query, setQuery] = useState("");
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = answers.filter((a) => {
    const text = `${a.title} ${a.content}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });

  return (
    <div>
      <label htmlFor="find" className="font-semibold">Find an answer</label>
      <input
        id="find"
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className="mt-2 block h-14 w-full max-w-xl rounded-full border-2 border-primary bg-surface px-6 text-lg focus:outline-none focus:ring-2 focus:ring-primary/40"
      />
      <p className="sr-only" role="status">{query ? `${shown.length} found` : ""}</p>
      {shown.length > 0 ? (
        <ul className="mt-8 grid gap-4 md:grid-cols-2 md:gap-5">
          {shown.map((a) => (
            <li key={a.id}>
              <Link href={`/knowledge-base/${a.id}`} className="block h-full rounded-3xl bg-surface p-6 hover:bg-white/60 md:p-7">
                <h2 className="text-xl font-bold leading-tight tracking-[-0.02em] [overflow-wrap:anywhere]">{a.title}</h2>
                <p className="mt-2 line-clamp-3 [overflow-wrap:anywhere]">{a.content}</p>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-8 text-lg">Nothing matches &ldquo;{query}&rdquo;. Try another word, or add it as a new answer.</p>
      )}
    </div>
  );
}

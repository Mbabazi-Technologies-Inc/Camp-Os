"use client";

import { useActionState } from "react";
import { previewFaqImport, saveImportedEntries, type ImportPreviewState } from "./actions";
import { Card } from "@/components/ui/Card";
import { Input, Textarea, Select, Label } from "@/components/ui/Field";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { KNOWLEDGE_CATEGORY_LABELS } from "@/lib/labels";

export function ImportForm({ exampleUrl }: { exampleUrl: string }) {
  const [state, preview] = useActionState<ImportPreviewState, FormData>(previewFaqImport, {});
  const entries = state.entries ?? [];

  return (
    <div className="space-y-6">
      <Card>
        <form action={preview} className="space-y-3">
          <div>
            <Label htmlFor="url">Your FAQ page</Label>
            <Input
              id="url"
              name="url"
              type="text"
              inputMode="url"
              autoComplete="url"
              defaultValue={state.sourceUrl ?? ""}
              placeholder={exampleUrl}
              required
            />
            <p className="mt-1.5 text-sm text-muted">
              Paste the public page where your camp answers parents&apos; questions. You&apos;ll check
              every entry before anything is saved.
            </p>
          </div>
          {state.error ? (
            <p role="alert" className="text-sm text-danger">
              {state.error}
            </p>
          ) : null}
          <SubmitButton pendingText="Reading the page..." className="w-full sm:w-auto">
            Find questions
          </SubmitButton>
        </form>
      </Card>

      {entries.length > 0 ? (
        <form action={saveImportedEntries} className="space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-semibold text-foreground">
              Found {entries.length} {entries.length === 1 ? "entry" : "entries"}
            </h2>
            {state.elapsedMs !== undefined ? (
              <p className="text-sm text-muted">Read in {(state.elapsedMs / 1000).toFixed(1)} s</p>
            ) : null}
          </div>
          <p className="text-sm text-muted">
            Untick anything you don&apos;t want, fix wording or categories, then save. Answers are
            used exactly as written here when drafting replies.
          </p>
          <input type="hidden" name="count" value={entries.length} />
          {entries.map((entry, i) => (
            <Card key={`${i}-${entry.title}`} className="space-y-3">
              <label className="flex items-center gap-2 text-sm font-medium text-foreground">
                <input
                  type="checkbox"
                  name={`include-${i}`}
                  defaultChecked
                  className="h-4 w-4 accent-[var(--color-primary)]"
                  aria-label={`Include "${entry.title}"`}
                />
                Include
              </label>
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2 sm:col-span-1">
                  <Label htmlFor={`title-${i}`}>Title</Label>
                  <Input id={`title-${i}`} name={`title-${i}`} defaultValue={entry.title} />
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <Label htmlFor={`category-${i}`}>Category</Label>
                  <Select id={`category-${i}`} name={`category-${i}`} defaultValue={entry.category}>
                    {Object.entries(KNOWLEDGE_CATEGORY_LABELS).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>
              <div>
                <Label htmlFor={`content-${i}`}>Details</Label>
                <Textarea id={`content-${i}`} name={`content-${i}`} rows={3} defaultValue={entry.content} />
              </div>
            </Card>
          ))}
          <SubmitButton pendingText="Saving..." className="w-full sm:w-auto">
            Save to knowledge base
          </SubmitButton>
        </form>
      ) : null}
    </div>
  );
}

"use client";

import { useActionState } from "react";
import { previewFaqImport, saveImportedEntries, type ImportPreviewState } from "./actions";
import { Card } from "@/components/ui/Card";
import { Input, Textarea, Select, Label } from "@/components/ui/Field";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { KNOWLEDGE_CATEGORY_LABELS } from "@/lib/labels";

/** Skipped menu lines listed in the review step; the rest are counted. */
const MAX_SKIPPED_SHOWN = 100;

const menuLineCount = (n: number) => (n === 1 ? "1 menu line" : `${n} menu lines`);

export function ImportForm({ exampleUrl }: { exampleUrl: string }) {
  const [previewState, preview] = useActionState<ImportPreviewState, FormData>(previewFaqImport, {});
  const [saveState, save] = useActionState<ImportPreviewState, FormData>(saveImportedEntries, {});
  // A failed save returns the director's edits; a newer preview replaces them.
  const review = (saveState.at ?? 0) > (previewState.at ?? 0) ? saveState : previewState;
  const entries = review.entries ?? [];

  return (
    <div className="space-y-6">
      <Card>
        <form action={preview} className="space-y-3">
          <div>
            <Label htmlFor="url">Your FAQ page</Label>
            <Textarea
              id="url"
              name="url"
              rows={2}
              inputMode="url"
              autoComplete="url"
              defaultValue={previewState.sourceUrl ?? ""}
              key={previewState.at ?? 0}
              placeholder={exampleUrl}
              required
            />
            <p className="mt-1.5 text-sm text-muted">
              Paste the public page where your camp answers parents&apos; questions. If your answers
              are spread over several pages (health, fees, what to bring), put one address per line,
              up to 10. You&apos;ll check every entry before anything is saved.
            </p>
          </div>
          {previewState.error && !previewState.blocked ? (
            <p className="text-sm text-danger">{previewState.error}</p>
          ) : null}
          {previewState.failures?.length ? (
            <div className="text-sm">
              <p className="font-medium text-foreground">
                {previewState.failures.length === 1 ? "1 page" : `${previewState.failures.length} pages`} couldn&apos;t
                be read:
              </p>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-muted" aria-label="Pages we couldn't read">
                {previewState.failures.map((failure) => (
                  <li key={failure.url}>
                    <span className="break-all">{failure.url}</span>: {failure.error}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <SubmitButton pendingText="Reading the page..." className="w-full sm:w-auto">
            Find questions
          </SubmitButton>
        </form>
      </Card>

      <Card>
        {/* Keyed so a blocked page opens this box with the message. */}
        <details key={`paste-${previewState.at ?? 0}`} open={previewState.blocked || undefined}>
          <summary className="cursor-pointer text-sm font-medium text-foreground">
            Or paste your FAQ text
          </summary>
          <form action={preview} className="mt-3 space-y-3">
            <input type="hidden" name="mode" value="paste" />
            {previewState.blocked && previewState.error ? (
              <p className="text-sm text-danger" role="alert">
                {previewState.error}
              </p>
            ) : null}
            <div>
              <Label htmlFor="text">FAQ text</Label>
              <Textarea
                id="text"
                name="text"
                rows={8}
                defaultValue={previewState.pastedText ?? ""}
                placeholder={"What time is drop-off?\nDrop-off is between 2 and 4 pm on Sunday.\n\nWhat should my camper pack?\nSee our packing list..."}
              />
              <p className="mt-1.5 text-sm text-muted">
                Open your FAQ page in your browser, select the questions and answers, copy and paste them
                here. Questions or headings both work. Answers spread over several pages? Paste them one
                after another, and start each page with a line like{" "}
                <code className="text-xs">--- page: Health and Safety ---</code> to see which page each
                entry came from.
              </p>
            </div>
            {previewState.blocked && previewState.skippedMenuLines?.length ? (
              <p className="text-sm text-muted">
                We left out {menuLineCount(previewState.skippedMenuLines.length)} that looked like
                your website&apos;s menu. If your answers are in short lines, tick &quot;Keep menu
                lines&quot; and try again.
              </p>
            ) : null}
            <label className="flex items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                name="keep_menu"
                defaultChecked={previewState.keepMenuLines}
                className="h-4 w-4 accent-[var(--color-primary)]"
              />
              Keep menu lines (normally we skip lines like &quot;Home&quot;, &quot;Donate&quot; and
              other website menu items)
            </label>
            <SubmitButton pendingText="Reading the text..." className="w-full sm:w-auto">
              Find questions in text
            </SubmitButton>
          </form>
        </details>
      </Card>

      {entries.length > 0 ? (
        // Keyed by the state's time so a returned state resets the fields to it.
        <form key={review.at ?? 0} action={save} className="space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-semibold text-foreground">
              Found {entries.length} {entries.length === 1 ? "entry" : "entries"}
            </h2>
            {review.elapsedMs !== undefined ? (
              <p className="text-sm text-muted">Read in {(review.elapsedMs / 1000).toFixed(1)} s</p>
            ) : null}
          </div>
          <p className="text-sm text-muted">
            Untick anything you don&apos;t want, fix wording or categories, then save. Answers are
            used exactly as written here when drafting replies.
          </p>
          {review === previewState && previewState.skippedMenuLines?.length ? (
            <details className="text-sm">
              <summary className="cursor-pointer text-muted">
                Skipped {menuLineCount(previewState.skippedMenuLines.length)}
              </summary>
              <p className="mt-2 text-muted">
                These looked like your website&apos;s menu, so they aren&apos;t in any entry. If one
                belongs in an answer, add it below or paste again with &quot;Keep menu lines&quot;
                ticked.
              </p>
              <ul className="mt-1 list-disc pl-5 text-muted" aria-label="Skipped menu lines">
                {previewState.skippedMenuLines.slice(0, MAX_SKIPPED_SHOWN).map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
                {previewState.skippedMenuLines.length > MAX_SKIPPED_SHOWN ? (
                  <li>and {previewState.skippedMenuLines.length - MAX_SKIPPED_SHOWN} more</li>
                ) : null}
              </ul>
            </details>
          ) : null}
          <input type="hidden" name="count" value={entries.length} />
          <input type="hidden" name="source_url" value={review.sourceUrl ?? ""} />
          {entries.map((entry, i) => (
            <Card key={i} className="space-y-3">
              <label className="flex items-center gap-2 text-sm font-medium text-foreground">
                <input
                  type="checkbox"
                  name={`include-${i}`}
                  defaultChecked={entry.include !== false}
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
              {entry.source ? (
                <p className="break-all text-xs text-muted">From {entry.source}</p>
              ) : null}
            </Card>
          ))}
          {review === saveState && saveState.error ? (
            <p className="text-sm text-danger">{saveState.error}</p>
          ) : null}
          <SubmitButton pendingText="Saving..." className="w-full sm:w-auto">
            Save to knowledge base
          </SubmitButton>
        </form>
      ) : null}
    </div>
  );
}

"use client";

import { useState } from "react";
import { MAX_SAMPLE, sampleFile, type SampleEmail } from "@/lib/sample-file";
import { Button } from "@/components/ui/Button";
import { Input, Label, Textarea } from "@/components/ui/Field";

/** Choose emails, correct what was hidden, download. The file is made here in the browser. */
export function SamplePicker({ emails }: { emails: SampleEmail[] }) {
  const [texts, setTexts] = useState(emails);
  const [chosen, setChosen] = useState<string[]>([]);
  const [checked, setChecked] = useState(false);

  const edit = (id: string, change: Partial<SampleEmail>) => {
    setChecked(false);
    setTexts((all) => all.map((e) => (e.id === id ? { ...e, ...change } : e)));
  };
  const toggle = (id: string) => {
    setChecked(false);
    setChosen((all) => (all.includes(id) ? all.filter((x) => x !== id) : [...all, id]));
  };
  const download = () => {
    const url = URL.createObjectURL(
      new Blob([sampleFile(texts.filter((e) => chosen.includes(e.id)))], { type: "text/plain;charset=utf-8" })
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "sample-emails.txt";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <>
      <p className="mb-4 text-muted">
        Names, addresses, emails and phone numbers are hidden, but some can slip through. Private emails are left out. Choose up to {MAX_SAMPLE}.
      </p>
      <ul className="space-y-3">
        {texts.map((email, i) => {
          const on = chosen.includes(email.id);
          return (
            <li key={email.id} className="rounded-3xl bg-surface p-5 md:px-7">
              <label className="flex min-h-11 cursor-pointer items-center gap-3">
                <input
                  type="checkbox"
                  className="h-6 w-6 shrink-0 accent-primary"
                  checked={on}
                  disabled={!on && chosen.length >= MAX_SAMPLE}
                  onChange={() => toggle(email.id)}
                />
                <span className="min-w-0">
                  <span className="block font-semibold [overflow-wrap:anywhere]">{email.subject || "No subject"}</span>
                  {!on && <span className="line-clamp-2 text-muted [overflow-wrap:anywhere]">{email.body}</span>}
                </span>
              </label>
              {on && (
                <div className="mt-3 space-y-3">
                  <div>
                    <Label htmlFor={`subject-${i}`}>Subject</Label>
                    <Input id={`subject-${i}`} value={email.subject} onChange={(e) => edit(email.id, { subject: e.target.value })} />
                  </div>
                  <div>
                    <Label htmlFor={`body-${i}`}>Email. Change anything that could identify someone.</Label>
                    <Textarea id={`body-${i}`} rows={8} value={email.body} onChange={(e) => edit(email.id, { body: e.target.value })} />
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <section className="mt-4 rounded-3xl bg-surface p-5 md:p-7">
        <p aria-live="polite" className="font-semibold">
          {chosen.length === 0 ? "Nothing chosen yet" : `${chosen.length} chosen`}
        </p>
        <label className="mt-2 flex min-h-11 cursor-pointer items-center gap-3">
          <input
            type="checkbox"
            className="h-6 w-6 shrink-0 accent-primary"
            checked={checked}
            disabled={chosen.length === 0}
            onChange={(e) => setChecked(e.target.checked)}
          />
          I&apos;ve read each one, and no family can be recognized.
        </label>
        <Button type="button" className="mt-4" disabled={!checked || chosen.length === 0} onClick={download}>
          Download the file
        </Button>
      </section>
    </>
  );
}

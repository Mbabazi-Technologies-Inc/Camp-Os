import type { Metadata } from "next";
import { requireInbox } from "@/lib/auth";
import { createEmailDraft } from "../actions";
import { Input, Label } from "@/components/ui/Field";
import { SubmitButton } from "@/components/ui/SubmitButton";

export const metadata: Metadata = { title: "Paste an email" };

export default async function NewEmailPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  await requireInbox();
  const params = await searchParams;

  return (
    <div className="mx-auto max-w-[860px]">
      <h1 className="text-4xl font-bold leading-[1.05] tracking-[-0.04em] md:text-[56px]">Paste an email</h1>
      <p className="mb-6 mt-3 text-lg md:mb-8 md:text-xl">You&apos;ll get a reply to check. Nothing is sent.</p>

      {params.error && (
        <p role="alert" className="mb-5 rounded-2xl bg-danger-soft px-4 py-3 font-medium text-danger">{params.error}</p>
      )}

      <form action={createEmailDraft}>
        <div className="rounded-3xl bg-surface p-5 md:p-9">
          <label htmlFor="original_email" className="text-lg font-bold">Their email</label>
          <textarea
            id="original_email"
            name="original_email"
            required
            rows={9}
            placeholder="Paste the whole email here"
            className="mt-2 block w-full resize-y rounded-lg bg-transparent text-lg leading-relaxed placeholder:text-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-8"
          />
          <div className="mt-5 grid gap-4 border-t border-border pt-5 md:grid-cols-3">
            <div>
              <Label htmlFor="sender_name">Who&apos;s it from?</Label>
              <Input id="sender_name" name="sender_name" autoComplete="off" />
            </div>
            <div>
              <Label htmlFor="sender_email">Their email address, if you like</Label>
              <Input id="sender_email" name="sender_email" type="email" autoComplete="off" />
            </div>
            <div>
              <Label htmlFor="subject">Subject, if there is one</Label>
              <Input id="subject" name="subject" autoComplete="off" />
            </div>
          </div>
        </div>
        <div className="mt-5 flex justify-end">
          <SubmitButton pendingText="Writing a reply..." variant="main" size="lg" className="w-full md:w-auto">
            Write a reply
          </SubmitButton>
        </div>
      </form>
    </div>
  );
}

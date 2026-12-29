"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { ChevronDown, ChevronLeft } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input, Label, Select, Textarea } from "@/components/ui/Field";
import { DatePicker } from "@/components/ui/DatePicker";
import { CopiedNotice } from "@/components/email/CopiedNotice";
import { DraftSources, type DraftSource } from "@/components/email/DraftSources";
import { bookingsDuring, type BookingDates, type GroupEnquiry } from "@/lib/enquiry";
import { EMAIL_CATEGORY_LABELS, EMAIL_URGENCY_LABELS } from "@/lib/labels";
import { blanksIn } from "@/lib/blanks";
import type { DraftProblem, EmailCategory, EmailUrgency } from "@/lib/supabase/database.types";

const PROBLEMS: Record<DraftProblem, string> = {
  limit: "Your camp has used all its AI replies for now, so this one is for you to write. More are ready tomorrow, or at the start of the month.",
  failed: "The AI couldn't write a reply this time. Press Rewrite to try again, or write it here.",
  paused: "Your free trial has ended, so no reply was written. The email is safe here.",
};

type Action = (formData: FormData) => void | Promise<void>;

function CheckButton({ intent, children, needs = true, ...props }: { intent: string; /** False while there is nothing to approve. */ needs?: boolean } & React.ComponentProps<typeof Button>) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" name="intent" value={intent} disabled={pending || !needs} {...props}>
      {children}
    </Button>
  );
}

function RewriteButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="primary" disabled={pending}>
      {pending ? "Rewriting..." : "Rewrite"}
    </Button>
  );
}

/** One email at a time: what they asked, the reply, and one button to finish it. */
export function EmailCheck({
  heading,
  email,
  from,
  reply,
  category,
  urgency,
  isGmail,
  personal,
  problem,
  medical,
  sources,
  task,
  enquiry,
  bookings,
  position,
  total,
  skipHref,
  error,
  copied,
  save,
  rewrite,
  remove,
}: {
  heading: string;
  email: string;
  from: string;
  reply: string;
  category: EmailCategory;
  urgency: EmailUrgency;
  isGmail: boolean;
  /** The email holds a family's private details: no AI reply was written. */
  personal: boolean;
  /** Why there is no written reply, if there isn't one. */
  problem: DraftProblem | null;
  medical: boolean;
  sources: DraftSource[] | null;
  task: { title: string; due: string | null } | null;
  enquiry: GroupEnquiry | null;
  bookings: (BookingDates & { when: string })[];
  position: number;
  total: number;
  skipHref: string | null;
  error?: string;
  /** Who the reply copied a moment ago is for. That email is no longer on screen. */
  copied: string | null;
  save: Action;
  rewrite: Action;
  remove: Action;
}) {
  const [text, setText] = useState(reply);
  const [rewriting, setRewriting] = useState(false);
  const [booking, setBooking] = useState(Boolean(enquiry));
  const [arrival, setArrival] = useState(enquiry?.arrival_date ?? "");
  const [departure, setDeparture] = useState(enquiry?.departure_date ?? "");
  const instructions = useRef<HTMLTextAreaElement>(null);
  const clashes = bookingsDuring(bookings, arrival || null, departure || null);
  const edited = text !== reply;
  const blanks = blanksIn(text);

  // The browser only allows copying straight after a tap, so copy first and
  // then save. The server is told whether it worked and never claims it did
  // when it didn't.
  async function submit(formData: FormData) {
    if (formData.get("intent") === "approve" && !isGmail) {
      try {
        await navigator.clipboard.writeText(text);
        formData.set("copied", "yes");
      } catch {
        formData.set("copied", "no");
      }
    }
    await save(formData);
  }

  const mainLabel = isGmail
    ? personal ? "I've checked it, save to Gmail" : "Looks good, save to Gmail"
    : personal ? "I've checked it, copy" : "Looks good, copy";

  return (
    <div className="pb-24 md:pb-0">
      {/* Where you are in the pile */}
      <div className="mb-5 md:mb-7">
        <div className="grid h-11 grid-cols-[72px_1fr_72px] items-center font-semibold md:flex md:justify-between">
          <Link href="/email-assistant" aria-label="Back to inbox" className="-ml-2 flex h-11 w-11 items-center md:w-auto md:gap-1">
            <ChevronLeft size={26} aria-hidden />
            <span className="hidden md:inline">Inbox</span>
          </Link>
          <p className="text-center">{position} of {total}<span className="hidden md:inline"> to check</span></p>
          {skipHref && (
            edited ? (
              <button form="check" name="intent" value="skip" className="h-11 text-right font-bold md:hidden">Skip</button>
            ) : (
              <Link href={skipHref} className="flex h-11 items-center justify-end font-bold md:hidden">Skip</Link>
            )
          )}
        </div>
        {total <= 12 && (
          <div aria-hidden className="mt-1 grid gap-1.5 md:ml-auto md:max-w-80" style={{ gridTemplateColumns: `repeat(${total}, 1fr)` }}>
            {Array.from({ length: total }, (_, i) => (
              <span key={i} className={`h-1.5 rounded-full ${i < position ? "bg-primary" : "bg-[#b4c8bd]"}`} />
            ))}
          </div>
        )}
      </div>

      <CopiedNotice message={copied} />
      {error && <p role="alert" className="mb-5 rounded-2xl bg-danger-soft px-4 py-3 font-medium text-danger">{error}</p>}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)] lg:gap-10">
        <section aria-label="Their email" className="min-w-0 lg:pt-3">
          {(personal || medical) && (
            <p className="mb-3 inline-block rounded-2xl bg-danger px-3.5 py-1 font-bold text-white">
              {medical ? "Medical: please read this one" : "Private: please read this one"}
            </p>
          )}
          <h1 className="text-[30px] font-bold leading-[1.1] tracking-[-0.03em] [overflow-wrap:anywhere] md:text-[44px]">{heading}</h1>
          <p className="mt-2 font-medium text-muted">{from}</p>
          {personal && (
            <p className="mt-4 font-medium">This has a family&apos;s private details, so it wasn&apos;t sent to the AI. The reply only says you&apos;ll follow up.</p>
          )}
          <details className="group mt-3 md:hidden" open={personal || medical || undefined}>
            <summary className="inline-flex min-h-11 cursor-pointer list-none items-center font-semibold underline underline-offset-4 [&::-webkit-details-marker]:hidden">
              <span className="group-open:hidden">Read their email</span>
              <span className="hidden group-open:inline">Hide their email</span>
            </summary>
            <p className="whitespace-pre-wrap text-[17px] leading-relaxed [overflow-wrap:anywhere]">{email}</p>
          </details>
          <p className="mt-5 hidden max-h-[26rem] overflow-y-auto whitespace-pre-wrap text-lg leading-relaxed [overflow-wrap:anywhere] md:block">{email}</p>
        </section>

        <div className="min-w-0">
          <form id="check" action={submit}>
            <div className="rounded-3xl bg-surface p-5 md:p-8">
              <label htmlFor="edited_draft" className="text-lg font-bold">
                {personal ? "A holding reply, for you to finish" : problem ? "Write your reply" : "Here's a reply for you to check"}
              </label>
              {problem && <p className="mt-2 rounded-2xl bg-accent-soft px-4 py-3 font-medium">{PROBLEMS[problem]}</p>}
              <textarea
                id="edited_draft"
                name="edited_draft"
                value={text}
                onChange={(e) => setText(e.target.value)}
                className="mt-2 block min-h-56 w-full resize-y rounded-lg bg-transparent text-[17px] leading-relaxed [field-sizing:content] focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-8 md:text-lg"
              />
              {blanks.length > 0 && (
                <p role="alert" className="mb-3 rounded-2xl bg-accent-soft px-4 py-3 font-medium">
                  Fill in {blanks.slice(0, 3).join(", ")}{blanks.length > 3 ? " and the other blanks" : ""} before you use this reply.
                </p>
              )}
              <DraftSources sources={sources} />
            </div>

            {enquiry && (
              <fieldset className="mt-4 rounded-3xl bg-surface p-5 md:p-8">
                <legend className="sr-only">Group booking</legend>
                <label className="flex cursor-pointer items-start gap-3">
                  <input type="checkbox" name="add_booking" checked={booking} onChange={(e) => setBooking(e.target.checked)} className="mt-0.5 h-6 w-6 shrink-0 accent-primary" />
                  <span>
                    <span className="block text-lg font-bold">Also add this booking</span>
                    <span className="text-muted">It goes in Groups as an inquiry. You confirm it when they say yes.</span>
                  </span>
                </label>
                {booking && (
                  <div className="mt-5 grid grid-cols-2 gap-4">
                    <div className="col-span-2">
                      <Label htmlFor="booking_name">Group</Label>
                      <Input id="booking_name" name="booking_name" defaultValue={enquiry.group_name ?? ""} placeholder="Name of the group" />
                    </div>
                    <div className="min-w-0">
                      <Label htmlFor="booking_arrival">Arrives</Label>
                      <DatePicker
                        id="booking_arrival"
                        name="booking_arrival"
                        label="Arrives"
                        value={arrival}
                        onChange={(date) => {
                          setArrival(date);
                          // A stay can't end before it starts, so ask for the leaving date again.
                          if (departure && date > departure) setDeparture("");
                        }}
                      />
                    </div>
                    <div className="min-w-0">
                      <Label htmlFor="booking_departure">Leaves</Label>
                      <DatePicker id="booking_departure" name="booking_departure" label="Leaves" min={arrival || undefined} value={departure} onChange={setDeparture} />
                    </div>
                    <div>
                      <Label htmlFor="booking_headcount">People</Label>
                      <Input id="booking_headcount" name="booking_headcount" type="number" inputMode="numeric" min={1} defaultValue={enquiry.headcount ?? ""} />
                    </div>
                    <p className={`col-span-2 font-medium ${clashes.length ? "text-danger" : ""}`} aria-live="polite">
                      {!arrival
                        ? "They didn't give exact dates. Add them when you know."
                        : clashes.length
                          ? `Check the dates: ${clashes.map((c) => `${c.name} (${c.when})`).join(", ")}.`
                          : "No other group is in the app for those dates."}
                    </p>
                  </div>
                )}
              </fieldset>
            )}

            {task && (
              <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-3xl bg-surface p-5 md:px-8">
                <input type="checkbox" name="add_task" defaultChecked className="mt-0.5 h-6 w-6 shrink-0 accent-primary" />
                <span>
                  <span className="block font-bold">Also add this task</span>
                  <span className="block">{task.title}</span>
                  {task.due && <span className="text-muted">{task.due}</span>}
                </span>
              </label>
            )}

            {/* On a phone these sit under your thumb, in place of the menu. */}
            <div
              className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-[auto_1fr] gap-2.5 border-t border-border bg-surface px-4 pt-3.5 md:sticky md:-mx-3 md:mt-3 md:flex md:items-center md:justify-end md:border-0 md:bg-background md:px-3 md:pt-3"
              style={{ paddingBottom: "max(env(safe-area-inset-bottom), 0.875rem)" }}
            >
              {skipHref && (
                <span className="mr-auto hidden md:block">
                  {edited ? (
                    <CheckButton intent="skip" variant="ghost" size="lg">Skip for now</CheckButton>
                  ) : (
                    <Link href={skipHref} className="inline-flex min-h-14 items-center rounded-full px-5 text-lg font-semibold hover:bg-surface-muted">Skip for now</Link>
                  )}
                </span>
              )}
              {!personal && (
                <Button
                  type="button"
                  size="lg"
                  variant="secondary"
                  aria-expanded={rewriting}
                  className="!px-5 md:!px-7"
                  onClick={() => {
                    setRewriting(!rewriting);
                    if (!rewriting) setTimeout(() => instructions.current?.focus(), 0);
                  }}
                >
                  Rewrite
                </Button>
              )}
              <CheckButton intent="approve" variant="main" size="lg" needs={text.trim().length > 0} className={`!px-4 md:!px-8 ${personal ? "col-span-2" : ""}`}>
                {mainLabel}
              </CheckButton>
            </div>

            <details className="group mt-6">
              <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 font-semibold text-muted [&::-webkit-details-marker]:hidden">
                More options <ChevronDown size={18} aria-hidden className="transition-transform group-open:rotate-180" />
              </summary>
              <div className="mt-2 grid grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="category">About</Label>
                  <Select id="category" name="category" defaultValue={category}>
                    {Object.entries(EMAIL_CATEGORY_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </Select>
                </div>
                <div>
                  <Label htmlFor="urgency">Urgency</Label>
                  <Select id="urgency" name="urgency" defaultValue={urgency}>
                    {Object.entries(EMAIL_URGENCY_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </Select>
                </div>
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <CheckButton intent="save" variant="secondary">Save for later</CheckButton>
                <CheckButton intent="dismiss" variant="secondary">No reply needed</CheckButton>
                <Button
                  type="submit"
                  form="remove"
                  variant="ghost"
                  className="text-danger"
                  onClick={(e) => {
                    if (!window.confirm("Delete this email and its reply? This can't be undone.")) e.preventDefault();
                  }}
                >
                  Delete
                </Button>
              </div>
            </details>
          </form>

          {rewriting && (
            <form action={rewrite} className="mt-4 rounded-3xl bg-surface p-5 md:p-8">
              <Label htmlFor="instructions">What should change?</Label>
              <Textarea ref={instructions} id="instructions" name="instructions" rows={3} placeholder="For example: mention that early pickup needs a form" />
              <p className="mb-3 mt-2 text-sm text-muted">This replaces the reply above, including your edits.</p>
              <RewriteButton />
            </form>
          )}
          <form id="remove" action={remove} />
        </div>
      </div>
    </div>
  );
}

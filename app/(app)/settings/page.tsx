import type { Metadata } from "next";
import Link from "next/link";
import { requireCamp } from "@/lib/auth";
import { signOut } from "@/app/login/actions";
import { isCalendarConfigured } from "@/lib/calendar";
import { formatRelativeTime } from "@/lib/dates";
import { isInboundConfigured, isSupabaseConfigured } from "@/lib/env";
import { isGmailConfigured } from "@/lib/gmail";
import { invitePath } from "@/lib/invite";
import { appOrigin } from "@/lib/origin";
import { brand } from "@/lib/brand";
import {
  clearForwardingLink,
  deleteCamp,
  disconnectCalendar,
  disconnectGmail,
  inviteMember,
  removeMember,
  revokeInvite,
  setInboxAccess,
  updateCampName,
  updateContacts,
  updateRegistrationPortal,
  updateRetention,
} from "./actions";
import { CopyText } from "@/components/settings/CopyText";
import { LinkButton } from "@/components/ui/Button";
import { ConfirmButton } from "@/components/ui/ConfirmButton";
import { SectionCard } from "@/components/ui/Detail";
import { Input, Label, Select } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";
import { PageHeader } from "@/components/ui/PageHeader";
import { SubmitButton } from "@/components/ui/SubmitButton";

export const metadata: Metadata = { title: "Settings" };

export const dynamic = "force-dynamic";

const summary =
  "inline-flex min-h-11 cursor-pointer items-center font-semibold underline underline-offset-4";

function GroupTitle({ children }: { children: React.ReactNode }) {
  return <h2 className="mb-3 mt-10 px-1 text-lg font-semibold text-muted first:mt-0">{children}</h2>;
}

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  const { notice, error } = await searchParams;
  const { supabase, campId, role, userId, fullName, userEmail } = await requireCamp();

  const [{ data: camp }, { data: members }, { data: invites }, { data: gmail }, { data: calendar }] = await Promise.all([
    supabase.from("camps").select("*").eq("id", campId).maybeSingle(),
    supabase.from("profiles").select("id, full_name, role, inbox_access").eq("camp_id", campId).order("created_at", { ascending: true }),
    supabase
      .from("camp_invites")
      .select("*")
      .eq("camp_id", campId)
      .is("accepted_at", null)
      .order("created_at", { ascending: false }),
    supabase.from("gmail_accounts").select("email, last_synced_at").eq("camp_id", campId).maybeSingle(),
    supabase.from("calendar_accounts").select("email, last_synced_at").eq("camp_id", campId).maybeSingle(),
  ]);

  const isDirector = role === "director";
  const origin = await appOrigin();
  const demo = !isSupabaseConfigured();
  const inboundDomain = isInboundConfigured() ? process.env.INBOUND_DOMAIN : demo ? "inbox.example" : null;
  const forwardTo = inboundDomain && camp?.inbound_address ? `${camp.inbound_address}@${inboundDomain}` : null;

  return (
    <div className="max-w-3xl">
      <PageHeader
        title="Settings"
        description={isDirector ? "Your camp, your email and your team." : "Only a director can change these."}
      />
      <Notice notice={notice} error={error} />

      <GroupTitle>Your camp</GroupTitle>
      <div className="space-y-4">
        <SectionCard title="Camp details">
          <form action={updateCampName} className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1">
              <Label htmlFor="name">Camp name</Label>
              <Input id="name" name="name" defaultValue={camp?.name ?? ""} disabled={!isDirector} required maxLength={120} />
            </div>
            {isDirector && <SubmitButton pendingText="Saving...">Save</SubmitButton>}
          </form>
          <form action={updateRegistrationPortal} className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1">
              <Label htmlFor="registration_portal_url">Registration portal link</Label>
              <Input
                id="registration_portal_url"
                name="registration_portal_url"
                inputMode="url"
                placeholder="https://yourcamp.campbrainregistration.com"
                defaultValue={camp?.registration_portal_url ?? ""}
                disabled={!isDirector}
                maxLength={500}
              />
            </div>
            {isDirector && <SubmitButton pendingText="Saving...">Save link</SubmitButton>}
          </form>
          <p className="mt-2 text-muted">
            Where families pay, fill in forms and manage their account. Replies about those point parents here.
          </p>
        </SectionCard>

        <SectionCard
          title="Who families should contact"
          description="When an email has private details, the holding reply points to these people. Use an email address or a link to a form."
        >
          <form action={updateContacts} className="space-y-4">
            {(
              [
                ["health_contact", "Health and medication", "nurse@yourcamp.ca", camp?.health_contact],
                ["dietary_contact", "Meals and allergies", "kitchen@yourcamp.ca", camp?.dietary_contact],
                ["billing_contact", "Payments", "office@yourcamp.ca", camp?.billing_contact],
              ] as const
            ).map(([name, label, placeholder, value]) => (
              <div key={name}>
                <Label htmlFor={name}>{label}</Label>
                <Input id={name} name={name} defaultValue={value ?? ""} placeholder={placeholder} disabled={!isDirector} maxLength={500} />
              </div>
            ))}
            {isDirector && <SubmitButton pendingText="Saving...">Save contacts</SubmitButton>}
          </form>
        </SectionCard>
      </div>

      <GroupTitle>Your email</GroupTitle>
      <div className="space-y-4">
        {forwardTo && (
          <SectionCard
            title="Forward your email here"
            description="Works with any email. New messages appear in your inbox with a reply ready to check."
          >
            {camp?.forwarding_confirm_url && isDirector && (
              <div className="mb-4 rounded-2xl bg-accent-soft p-4">
                <p className="font-semibold">Gmail wants you to confirm the forwarding.</p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <a
                    href={camp.forwarding_confirm_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-11 items-center rounded-full bg-accent px-5 font-semibold"
                  >
                    Confirm with Google
                  </a>
                  <form action={clearForwardingLink}>
                    <SubmitButton variant="ghost" pendingText="Saving...">I&apos;ve done this</SubmitButton>
                  </form>
                </div>
              </div>
            )}
            <CopyText value={forwardTo} label="Copy address" />
            <p className="mt-3 text-muted">
              {demo
                ? "This is a sample address. A real camp gets its own."
                : camp?.last_forwarded_at
                  ? `Last email arrived ${formatRelativeTime(camp.last_forwarded_at)}.`
                  : "Nothing has arrived yet."}{" "}
              Keep this address private: anything sent to it lands in your inbox.
            </p>
            <details className="mt-3">
              <summary className={summary}>How to set it up in Gmail</summary>
              <ol className="mt-2 list-decimal space-y-1.5 pl-5">
                <li>On a computer, open Gmail, then Settings, then See all settings.</li>
                <li>Open Forwarding and POP/IMAP, and choose Add a forwarding address.</li>
                <li>Paste the address above. Come back to this page and press Confirm with Google when it appears. If it doesn&apos;t, choose Resend email in Gmail.</li>
                <li>In Gmail, choose Forward a copy of incoming mail, keep Gmail&apos;s copy in the inbox, and save.</li>
              </ol>
            </details>
            <details>
              <summary className={summary}>How to set it up in Outlook</summary>
              <ol className="mt-2 list-decimal space-y-1.5 pl-5">
                <li>On a computer, open Outlook on the web, then Settings, then Mail.</li>
                <li>Open Forwarding and turn on Enable forwarding.</li>
                <li>Paste the address above, tick Keep a copy of forwarded messages, and save.</li>
              </ol>
              <p className="mt-2 text-muted">If it&apos;s switched off for your organization, ask whoever looks after your email.</p>
            </details>
          </SectionCard>
        )}

        {(gmail || isGmailConfigured() || demo) && (
          <SectionCard title="Gmail" description="Pull new messages in, and save approved replies to your Gmail drafts. Nothing is ever sent.">
            {gmail ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="min-w-0 [overflow-wrap:anywhere]">
                  <span className="font-semibold">{gmail.email}</span>
                  <span className="block text-muted">{gmail.last_synced_at ? `Checked ${formatRelativeTime(gmail.last_synced_at)}` : "Not checked yet"}</span>
                </p>
                {isDirector && (
                  <form action={disconnectGmail}>
                    <ConfirmButton size="md" confirmMessage="Disconnect Gmail? Emails already here stay, but new ones won't come in." variant="secondary">
                      Disconnect
                    </ConfirmButton>
                  </form>
                )}
              </div>
            ) : !isGmailConfigured() ? (
              <p className="text-muted">Not available in the demo.</p>
            ) : isDirector ? (
              <LinkButton href="/api/gmail/connect">Connect Gmail</LinkButton>
            ) : (
              <p className="text-muted">Ask a director to connect Gmail.</p>
            )}
          </SectionCard>
        )}

        <SectionCard
          title="Private emails"
          description="Emails with a family's health, payment, money-trouble or incident details are never sent to the AI. You can also have their text removed once they're dealt with."
        >
          <form action={updateRetention} className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1">
              <Label htmlFor="sensitive_retention_days">Remove the text</Label>
              <Select
                id="sensitive_retention_days"
                name="sensitive_retention_days"
                defaultValue={camp?.sensitive_retention_days ?? ""}
                disabled={!isDirector}
              >
                <option value="">Never, keep it</option>
                <option value="30">30 days after you finish with it</option>
                <option value="90">90 days after you finish with it</option>
                <option value="365">A year after you finish with it</option>
              </Select>
            </div>
            {isDirector && <SubmitButton pendingText="Saving...">Save choice</SubmitButton>}
          </form>
          <p className="mt-2 text-muted">Your record of who approved the reply stays. The removed text can&apos;t be brought back.</p>
        </SectionCard>
      </div>

      <GroupTitle>Your team</GroupTitle>
      <div className="space-y-4">
        <SectionCard
          title="People who can sign in"
          description="Directors can always open the inbox. Parents write about health, payments and family matters, so other staff can't see it unless a director lets them."
        >
          <ul className="divide-y divide-border">
            {(members ?? []).map((member) => (
              <li key={member.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0">
                <span className="min-w-0 font-semibold [overflow-wrap:anywhere]">
                  {member.full_name || "No name yet"}
                  {member.id === userId && <span className="font-normal text-muted"> (you)</span>}
                </span>
                <span className="flex flex-wrap items-center gap-3 text-muted">
                  {member.role === "director" ? "Director" : member.inbox_access ? "Staff, can open the inbox" : "Staff"}
                  {isDirector && member.role === "staff" && (
                    <form action={setInboxAccess.bind(null, member.id, !member.inbox_access)}>
                      <SubmitButton pendingText="Saving..." variant="secondary" aria-label={`${member.inbox_access ? "Stop" : "Let"} ${member.full_name || "this person"} ${member.inbox_access ? "opening" : "open"} the inbox`}>
                        {member.inbox_access ? "Stop inbox access" : "Let them open the inbox"}
                      </SubmitButton>
                    </form>
                  )}
                  {isDirector && member.role === "staff" && (
                    <form action={removeMember.bind(null, member.id)}>
                      <ConfirmButton size="md" confirmMessage={`Remove ${member.full_name || "this person"}? They lose access to your camp straight away.`} variant="ghost" className="text-danger">
                        Remove
                      </ConfirmButton>
                    </form>
                  )}
                </span>
              </li>
            ))}
            {isDirector && (invites ?? []).map((invite) => (
              <li key={invite.id} className="space-y-3 py-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="min-w-0 [overflow-wrap:anywhere]">
                    <span className="font-semibold">{invite.email}</span>
                    <span className="block text-muted">Invited {formatRelativeTime(invite.created_at)}, hasn&apos;t joined yet</span>
                  </span>
                  <form action={revokeInvite.bind(null, invite.id)}>
                    <ConfirmButton size="md" confirmMessage={`Cancel the invite for ${invite.email}?`} variant="ghost" className="text-danger">
                      Cancel invite
                    </ConfirmButton>
                  </form>
                </div>
                <CopyText value={origin + invitePath(invite.token)} label="Copy invite link" />
              </li>
            ))}
          </ul>
          {isDirector && (
            <form action={inviteMember} className="mt-4 border-t border-border pt-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <div className="flex-1">
                  <Label htmlFor="email">Invite a teammate by email</Label>
                  <Input id="email" name="email" type="email" placeholder="office@yourcamp.org" required />
                </div>
                <SubmitButton pendingText="Inviting...">Invite</SubmitButton>
              </div>
              <p className="mt-2 text-muted">You&apos;ll get a link to send them yourself. It only works with that address, and they&apos;ll join your camp as staff. Add them under Staff with the same email, so tasks and messages reach them.</p>
            </form>
          )}
        </SectionCard>

        <SectionCard
          title="Google Calendar"
          description="Confirmed retreat groups appear on the camp calendar, and Today shows what's coming up."
        >
          {calendar ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="min-w-0 [overflow-wrap:anywhere]">
                <span className="font-semibold">{calendar.email}</span>
                <span className="block text-muted">{calendar.last_synced_at ? `Updated ${formatRelativeTime(calendar.last_synced_at)}` : "No groups added yet"}</span>
              </p>
              {isDirector && (
                <form action={disconnectCalendar}>
                  <ConfirmButton size="md" confirmMessage="Disconnect Google Calendar? Events already on it stay, but new bookings won't be added." variant="secondary">
                    Disconnect
                  </ConfirmButton>
                </form>
              )}
            </div>
          ) : !isCalendarConfigured() ? (
            <p className="text-muted">{demo ? "Not available in the demo." : "Not available yet."}</p>
          ) : isDirector ? (
            <LinkButton href="/api/calendar/connect">Connect Google Calendar</LinkButton>
          ) : (
            <p className="text-muted">Ask a director to connect the calendar.</p>
          )}
        </SectionCard>
      </div>

      <GroupTitle>Plan and account</GroupTitle>
      <div className="space-y-4">
        {isDirector && (
          <section className="rounded-3xl bg-surface px-5 md:px-7">
            <ul className="divide-y divide-border">
              <li className="flex items-center justify-between gap-3 py-4">
                <span>
                  <span className="block font-semibold">Your plan</span>
                  <span className="text-muted">Free trial, plan and payment details</span>
                </span>
                <LinkButton href="/settings/billing" variant="secondary">Billing</LinkButton>
              </li>
              <li className="flex items-center justify-between gap-3 py-4">
                <span>
                  <span className="block font-semibold">For your board</span>
                  <span className="text-muted">What was saved, and who approved each reply</span>
                </span>
                <LinkButton href="/records" variant="secondary">Open</LinkButton>
              </li>
              <li className="flex items-center justify-between gap-3 py-4">
                <span>
                  <span className="block font-semibold">Share sample emails</span>
                  <span className="text-muted">Help improve replies, with families&apos; details hidden</span>
                </span>
                <LinkButton href="/settings/sample" variant="secondary">Choose</LinkButton>
              </li>
            </ul>
          </section>
        )}
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-3xl bg-surface p-5 md:px-7">
          <p className="min-w-0">
            <span className="block text-muted">Signed in as</span>
            <span className="font-semibold [overflow-wrap:anywhere]">{userEmail ?? fullName ?? "You"}</span>
          </p>
          <div className="flex flex-wrap gap-2">
            {!demo && <LinkButton href="/settings/password" variant="secondary">Change password</LinkButton>}
            <form action={signOut}>
              <SubmitButton pendingText="Signing out..." variant="secondary">Sign out</SubmitButton>
            </form>
          </div>
        </section>

        {isDirector && (
          <details className="rounded-3xl bg-surface p-5 md:px-7">
            <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-danger">Delete this camp</summary>
            <p className="mt-2">
              This cancels your plan and deletes the camp, everyone&apos;s sign-in and every record: emails, answers, families,
              staff, tasks, groups and chat. It can&apos;t be undone.
            </p>
            {demo ? (
              <p className="mt-3 text-muted">Switched off in the demo.</p>
            ) : (
              <form action={deleteCamp} className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
                <div className="flex-1">
                  <Label htmlFor="confirm_name">Type {camp?.name} to confirm</Label>
                  <Input id="confirm_name" name="confirm_name" autoComplete="off" required />
                </div>
                <SubmitButton variant="danger" pendingText="Deleting...">Delete everything</SubmitButton>
              </form>
            )}
          </details>
        )}
        <p className="px-1 text-muted">
          <Link href="/privacy" className="underline underline-offset-4">Privacy</Link>
          {" and "}
          <Link href="/terms" className="underline underline-offset-4">terms</Link>
          . Need help? Write to {brand.supportEmail}.
        </p>
      </div>
    </div>
  );
}

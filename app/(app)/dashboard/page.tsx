import type { Metadata } from "next";
import Link from "next/link";
import { Plus } from "lucide-react";
import { requireCamp } from "@/lib/auth";
import { billingState } from "@/lib/billing";
import { canSee } from "@/lib/chat";
import { acknowledge } from "@/app/(app)/chat/actions";
import { campTimeNow, ensureRoutineTasks, getMyStaff, myTasksFilter } from "@/lib/routines";
import { createTask } from "@/app/(app)/tasks/actions";
import { addStarterPack } from "@/app/(app)/knowledge-base/actions";
import { todayISODate, tomorrowISODate, formatRelativeTime, campISODate, formatDateRange, CAMP_TIME_ZONE } from "@/lib/dates";
import { GroupRow } from "@/components/groups/GroupRow";
import { getAgenda, formatEventWhen } from "@/lib/agenda";
import { isPersonalEmail } from "@/lib/email-heading";
import { EmailRow } from "@/components/email/EmailRow";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { LinkButton } from "@/components/ui/Button";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { Input, Select } from "@/components/ui/Field";
import { SubmitButton } from "@/components/ui/SubmitButton";
import { TaskItem } from "@/components/tasks/TaskItem";
import { cookies } from "next/headers";
import { SetupChecklist } from "@/components/home/SetupChecklist";
import { buildSetupChecklist, SETUP_DISMISS_COOKIE } from "@/lib/setup-checklist";
import { dismissSetupChecklist } from "@/app/(app)/dashboard/actions";

export const metadata: Metadata = { title: "Today" };

export const dynamic = "force-dynamic";

function greetingForHour(hour: number) {
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

export default async function DashboardPage() {
  const { supabase, campId, fullName, role, userId, readsInbox } = await requireCamp();

  const today = todayISODate();
  const tomorrow = tomorrowISODate();
  await ensureRoutineTasks(today);
  const me = await getMyStaff();
  const isDirector = role === "director";
  const mineFilter = myTasksFilter(isDirector, me);

  const [
    { data: camp },
    { data: priorityTasks },
    { data: pendingEmails },
    { count: kbCount },
    { count: emailEverCount },
    { data: approvedDrafts },
    { data: retreatGroups },
    { data: teamToday },
    { data: teamOverdue },
  ] = await Promise.all([
    supabase.from("camps").select("name, created_at, registration_portal_url, trial_ends_at, subscription_status, stripe_customer_id, stripe_subscription_id").eq("id", campId).maybeSingle(),
    supabase
      .from("tasks")
      .select("*")
      .eq("camp_id", campId)
      .eq("status", "open")
      .or(mineFilter)
      .order("due_date", { ascending: true, nullsFirst: false })
      .order("priority", { ascending: false })
      .limit(40),
    readsInbox
      ? supabase
          .from("email_drafts")
          .select("*")
          .eq("camp_id", campId)
          .eq("status", "pending")
          .order("created_at", { ascending: false })
      : Promise.resolve({ data: null }),
    supabase
      .from("knowledge_base")
      .select("id", { count: "exact", head: true })
      .eq("camp_id", campId),
    supabase
      .from("email_drafts")
      .select("id", { count: "exact", head: true })
      .eq("camp_id", campId),
    // The first approvals, for the setup checklist and its timing.
    supabase
      .from("email_drafts")
      .select("updated_at")
      .eq("camp_id", campId)
      .eq("status", "approved")
      .order("updated_at", { ascending: true })
      .limit(3),
    supabase
      .from("retreat_groups")
      .select("*")
      .eq("camp_id", campId)
      .neq("status", "cancelled")
      .order("arrival_date", { ascending: true, nullsFirst: false }),
    // The director's view of everyone else's day (see Team tasks).
    isDirector
      ? supabase.from("tasks").select("status, due_time, assigned_to").eq("due_date", today)
      : Promise.resolve({ data: [] as { status: string; due_time: string | null; assigned_to: string | null }[] }),
    isDirector
      ? supabase.from("tasks").select("id, assigned_to").eq("status", "open").lt("due_date", today)
      : Promise.resolve({ data: [] as { id: string; assigned_to: string | null }[] }),
  ]);

  // Mentions of me and anything unread in chat, newest first (the mockup's
  // "Mentions & replies").
  const myName = fullName ?? "";
  const myFirst = myName.split(" ")[0];
  const [{ data: recentMessages }, { data: myReads }, { data: channelRows }] = await Promise.all([
    supabase
      .from("messages")
      .select("*")
      .eq("kind", "user")
      .gte("created_at", campISODate(-7))
      .order("created_at", { ascending: false })
      .limit(200),
    supabase.from("channel_reads").select("*").eq("user_id", userId),
    supabase.from("channels").select("id, name, kind, members, retreat_group_id"),
  ]);
  const readAt = new Map((myReads ?? []).map((r) => [r.channel_id, r.last_read_at]));
  const channelById = new Map((channelRows ?? []).map((c) => [c.id, c]));
  const mentionsMe = (body: string) =>
    Boolean(myName) && (body.includes(`@${myName}`) || (myFirst.length > 2 && body.includes(`@${myFirst}`)));
  const forMe = (recentMessages ?? [])
    .filter((m) => m.author_id !== userId)
    .filter((m) => {
      const channel = channelById.get(m.channel_id);
      return Boolean(channel && canSee(channel, userId));
    })
    .filter((m) => mentionsMe(m.body) || m.created_at > (readAt.get(m.channel_id) ?? ""))
    .slice(0, 5)
    .map((m) => ({ ...m, mention: mentionsMe(m.body), channel: channelById.get(m.channel_id) }));

  // Announcements I still need to confirm.
  const [{ data: announcements }, { data: myAcks }] = await Promise.all([
    supabase
      .from("messages")
      .select("*")
      .eq("kind", "announcement")
      .gte("created_at", campISODate(-30))
      .order("created_at", { ascending: false }),
    supabase.from("message_reactions").select("message_id").eq("user_id", userId).eq("emoji", "ack"),
  ]);
  const acked = new Set((myAcks ?? []).map((a) => a.message_id));
  const toConfirm = (announcements ?? []).filter((a) => {
    const channel = channelById.get(a.channel_id);
    return a.author_id !== userId && !acked.has(a.id) && channel && canSee(channel, userId);
  });

  // Due today, overdue, or undated: what needs you now.
  const dueNow = (priorityTasks ?? []).filter((t) => !t.due_date || t.due_date <= today).slice(0, 6);
  const teamTasks = (teamToday ?? []).filter((t) => t.assigned_to);
  const teamDone = teamTasks.filter((t) => t.status === "done").length;
  const nowTime = campTimeNow();
  const teamLate =
    teamTasks.filter((t) => t.status === "open" && t.due_time && t.due_time < nowTime).length +
    (teamOverdue ?? []).filter((t) => t.assigned_to).length;

  const upcomingGroups = (retreatGroups ?? [])
    .filter((g) => {
      const lastDay = g.departure_date ?? g.arrival_date;
      return lastDay && lastDay >= today;
    })
    .slice(0, 4);

  // First-run setup checklist (directors only): every step ticks itself off
  // from data, and it stays until it's hidden on this device.
  const setup = buildSetupChecklist({
    campName: camp?.name,
    campCreatedAt: camp?.created_at,
    registrationPortalUrl: camp?.registration_portal_url,
    knowledgeCount: kbCount ?? 0,
    draftCount: emailEverCount ?? 0,
    approvedAt: (approvedDrafts ?? []).map((d) => d.updated_at),
  });
  const setupDismissed = (await cookies()).get(SETUP_DISMISS_COOKIE)?.value === campId;
  const setupCard = isDirector && !setupDismissed && (
    <SetupChecklist
      checklist={setup}
      dismiss={dismissSetupChecklist}
      addStarterPack={addStarterPack}
      showStarterPack={(kbCount ?? 0) === 0}
    />
  );
  // Setting up comes first for a new camp. Once emails are coming in, the
  // people waiting do, and what's left of setup moves to the bottom.
  const setupFirst = (emailEverCount ?? 0) === 0;

  // What's coming up on the camp's Google Calendar (sample events in demo
  // mode). Never throws; hidden when no calendar is connected.
  const agenda = await getAgenda(supabase, campId);

  // The hour at camp, not the server's clock, decides the greeting.
  const hour = Number(
    new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: CAMP_TIME_ZONE }).format(new Date())
  );
  const firstName = fullName?.split(" ")[0];
  const greeting = `${greetingForHour(hour)}${firstName ? `, ${firstName}` : ""}.`;

  const emails = pendingEmails ?? [];
  const people = new Set(emails.map((d) => d.sender_email || d.sender_name || d.id)).size;
  const personal = emails.filter((d) => isPersonalEmail(d) || d.category === "medical").length;
  const ready = emails.length - personal;
  const headline =
    !readsInbox
      ? dueNow.length === 0
        ? "Nothing is due today."
        : `${countWord(dueNow.length)} ${dueNow.length === 1 ? "task needs" : "tasks need"} you.`
      : people === 0 ? "Nobody is waiting." : `${countWord(people)} ${people === 1 ? "person is" : "people are"} waiting.`;
  const summary = [
    ready > 0 ? `${countWord(ready)} ${ready === 1 ? "reply is" : "replies are"} ready to check.` : null,
    personal > 0 ? `${countWord(personal)} ${personal === 1 ? "is" : "are"} private and ${personal === 1 ? "needs" : "need"} you.` : null,
  ]
    .filter(Boolean)
    .join(" ");

  // In the last days of the trial, a director can take the numbers to the board.
  const trialDaysLeft = camp ? billingState(camp).trialDaysLeft : null;
  const showTrialSummary =
    isDirector && camp?.subscription_status === "trialing" && trialDaysLeft !== null && trialDaysLeft <= TRIAL_SUMMARY_DAYS;

  const nextGroup = upcomingGroups.find((g) => g.status === "confirmed");
  const laterGroups = upcomingGroups.filter((g) => g.id !== nextGroup?.id);

  return (
    <div>
      <div className="mb-8 flex flex-wrap items-end justify-between gap-x-8 gap-y-6 md:mb-14">
        <div className="max-w-3xl flex-1 basis-80">
          <h1 className="text-[40px] font-bold leading-[1.03] tracking-[-0.04em] md:text-[60px]">
            {greeting} {headline}
          </h1>
          {summary && <p className="mt-4 text-lg md:text-xl">{summary}</p>}
        </div>
        {emails.length > 0 ? (
          <LinkButton href={`/email-assistant/${emails[0].id}`} variant="main" size="lg" className="w-full sm:w-auto md:min-h-[68px] md:px-9 md:text-xl">
            Start checking
          </LinkButton>
        ) : readsInbox ? (
          <LinkButton href="/email-assistant/new" variant="main" size="lg" className="w-full sm:w-auto">Paste an email</LinkButton>
        ) : (
          <LinkButton href="/tasks" variant="main" size="lg" className="w-full sm:w-auto">See my tasks</LinkButton>
        )}
      </div>

      {setupFirst && setupCard}

      {showTrialSummary && (
        <Card className="mb-8 flex flex-wrap items-center justify-between gap-4 p-5 md:px-8">
          <p>
            <span className="block text-lg font-bold">Your trial so far</span>
            <span className="text-muted">
              {trialDaysLeft! > 0 ? `${trialDaysLeft} ${trialDaysLeft === 1 ? "day" : "days"} left. ` : "Your trial has ended. "}
              See what it saved, on one page for your board.
            </span>
          </p>
          <LinkButton href={`/records?from=${campDay(camp!.created_at)}`} variant="secondary">See the summary</LinkButton>
        </Card>
      )}

      {/* Announcements waiting for my OK come before everything else */}
      {toConfirm.length > 0 && (
        <section id="confirm" aria-label="Please confirm" className="mb-8 scroll-mt-20 space-y-3">
          {toConfirm.map((a) => (
            <Card key={a.id} className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center md:px-8">
              <div className="flex-1">
                <p className="text-[15px] text-muted">
                  <span className="font-bold text-foreground">Please confirm</span>, from {a.author_name}, {formatRelativeTime(a.created_at)}
                </p>
                <p className="mt-0.5 font-medium">{a.body}</p>
              </div>
              <form action={acknowledge.bind(null, a.id)}>
                <SubmitButton pendingText="Saving...">Got it</SubmitButton>
              </form>
            </Card>
          ))}
        </section>
      )}

      <div className={`grid grid-cols-[minmax(0,1fr)] gap-10 lg:items-start ${readsInbox ? "lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]" : "max-w-3xl"}`}>
        {readsInbox && <Card className="px-5 py-5 md:px-8 md:py-7">
          <SectionHeading title="Waiting for a reply" href="/email-assistant" linkLabel="Open inbox" />
          {emails.length > 0 ? (
            <div className="divide-y divide-border">
              {emails.slice(0, 5).map((draft) => <EmailRow key={draft.id} draft={draft} />)}
            </div>
          ) : (
            <EmptyState title="All caught up" description="New emails show up here with a reply ready." />
          )}
        </Card>}

        <div className="min-w-0 space-y-10 lg:pt-7">
          <section>
            <SectionHeading title="To do today" href="/tasks" linkLabel="All tasks" />
            {isDirector && teamTasks.length > 0 && (
              <p className="mb-2">
                <Link href="/tasks/team" className="text-muted hover:text-foreground">
                  Your team has done {teamDone} of {teamTasks.length} today
                  {teamLate > 0 && <span className="font-semibold text-danger">, {teamLate} late</span>}
                </Link>
              </p>
            )}
            {dueNow.length > 0 ? (
              <div className="divide-y divide-[#c5d5cb]">
                {dueNow.map((task) => <TaskItem key={task.id} task={task} />)}
              </div>
            ) : (
              <p className="py-3 text-muted">Nothing due today.</p>
            )}
            <form action={createTask} className="mt-3 flex gap-2">
              <Input name="title" placeholder="Add a task" aria-label="New task" required className="min-w-0 !w-auto flex-1" enterKeyHint="done" />
              <Select name="due_date" defaultValue={today} className="!w-30 shrink-0" aria-label="Due date">
                <option value={today}>Today</option>
                <option value={tomorrow}>Tomorrow</option>
                <option value="">No date</option>
              </Select>
              <SubmitButton pendingText="..." className="shrink-0 !px-3.5" aria-label="Add task">
                <Plus size={18} aria-hidden />
              </SubmitButton>
            </form>
          </section>

          {nextGroup && (
            <section>
              <SectionHeading title="Next group" href="/groups" linkLabel="All groups" />
              <Link href={`/groups/${nextGroup.id}`} className="block rounded-2xl py-1 hover:text-forest">
                <span className="block text-lg font-bold">{nextGroup.name}</span>
                <span>
                  {formatDateRange(nextGroup.arrival_date, nextGroup.departure_date)}
                  {nextGroup.headcount ? `, ${nextGroup.headcount} people` : ""}
                </span>
              </Link>
            </section>
          )}

          {forMe.length > 0 && (
            <section>
              <SectionHeading title="From your team" href="/chat" linkLabel="Open chat" />
              <ul className="divide-y divide-[#c5d5cb]">
                {forMe.slice(0, 3).map((m) => (
                  <li key={m.id}>
                    <Link href={`/chat/${m.channel?.name ?? ""}`} className="block py-3">
                      <span className="block">
                        <span className="font-bold">{m.author_name}</span>
                        <span className="text-[15px] text-muted">, {formatRelativeTime(m.created_at)}{m.mention ? ", mentioned you" : ""}</span>
                      </span>
                      <span className="line-clamp-2">{m.body}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>

      <div className="mt-10 grid grid-cols-[minmax(0,1fr)] gap-10 lg:grid-cols-2 lg:items-start">
        {laterGroups.length > 0 && (
          <Card className="px-5 py-5 md:px-8 md:py-7">
            <SectionHeading title="Groups after that" />
            <div className="divide-y divide-border">
              {laterGroups.map((g) => <GroupRow key={g.id} group={g} />)}
            </div>
          </Card>
        )}
        {agenda.connected && agenda.events.length > 0 && (
          <Card className="px-5 py-5 md:px-8 md:py-7">
            <SectionHeading title="Coming up on the calendar" />
            <ul className="divide-y divide-border">
              {agenda.events.map((event) => (
                <li key={event.id} className="flex flex-wrap items-baseline justify-between gap-x-3 py-3">
                  <span className="min-w-0 font-semibold">{event.summary}</span>
                  <span className="shrink-0 text-[15px] text-muted">{formatEventWhen(event)}</span>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>

      {!setupFirst && setupCard && <div className="mt-10">{setupCard}</div>}
    </div>
  );
}

/** Days before the trial ends when Home offers the summary (day 25 of 30). */
const TRIAL_SUMMARY_DAYS = 5;

const campDay = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: CAMP_TIME_ZONE }).format(new Date(iso));

const NUMBER_WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];
/** "Four", or "14" once words get long. */
function countWord(n: number): string {
  return NUMBER_WORDS[n] ?? String(n);
}

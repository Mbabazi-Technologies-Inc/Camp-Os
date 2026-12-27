import "server-only";
import { sendNotification } from "web-push";
import { brand } from "@/lib/brand";
import { isPushConfigured } from "@/lib/env";
import { isPushEndpoint, mentions, messageNotice, taskNotice, urgentEmailNotice, type Notice } from "@/lib/push-rules";
import { createAdminClient } from "@/lib/supabase/admin";

// Notifications that arrive with the app closed. Everything here runs after the
// response (see `after` in the callers) and never throws: a failed notification
// must not undo the message or task it was about.

type Audience = { people: string[] } | "everyone" | "inbox";

/** Sends a notice to every device of the people it's for. The database leaves out anyone without access. */
export async function sendNotice(campId: string, to: Audience, notice: Notice, exceptUser?: string): Promise<void> {
  if (!isPushConfigured()) return;
  if (typeof to === "object" && to.people.length === 0) return;
  try {
    const admin = createAdminClient();
    const { data, error } = await admin.rpc("push_targets", {
      p_camp: campId,
      p_people: typeof to === "object" ? to.people : null,
      p_inbox: to === "inbox",
    });
    if (error) throw new Error("Couldn't look up devices");
    const devices = (data ?? []).filter((d) => d.user_id !== exceptUser && isPushEndpoint(d.endpoint));
    const gone: string[] = [];
    let failed = 0;
    for (let i = 0; i < devices.length; i += 20) {
      await Promise.all(
        devices.slice(i, i + 20).map(async (d) => {
          try {
            await sendNotification({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, JSON.stringify(notice), {
              vapidDetails: {
                subject: `mailto:${brand.supportEmail}`,
                publicKey: process.env.VAPID_PUBLIC_KEY!,
                privateKey: process.env.VAPID_PRIVATE_KEY!,
              },
              TTL: 6 * 60 * 60,
              urgency: "high",
              timeout: 8000,
            });
          } catch (problem) {
            const status = (problem as { statusCode?: number }).statusCode;
            // The person turned notifications off, or signed out on that device.
            if (status === 404 || status === 410) gone.push(d.endpoint);
            else failed += 1;
          }
        })
      );
    }
    if (gone.length) await admin.from("push_subscriptions").delete().in("endpoint", gone);
    if (failed) console.error(`${failed} notification(s) couldn't be delivered`);
  } catch (problem) {
    console.error("Sending notifications failed:", problem instanceof Error ? problem.name : "unknown");
  }
}

/** Tells the other person in a direct message, anyone mentioned, or (for an announcement) everyone. */
export async function notifyMessage(message: {
  campId: string;
  channelId: string;
  authorId: string;
  authorName: string;
  body: string;
  announcement: boolean;
}): Promise<void> {
  if (!isPushConfigured()) return;
  try {
    const admin = createAdminClient();
    const { campId, channelId, authorId, authorName } = message;
    const [{ data: channel }, { data: people }, { data: reading }] = await Promise.all([
      admin.from("channels").select("name, kind, members").eq("id", channelId).eq("camp_id", campId).maybeSingle(),
      admin.from("profiles").select("id, full_name").eq("camp_id", campId),
      // An open conversation marks itself read every few seconds: those people can see it already.
      admin.from("channel_reads").select("user_id").eq("channel_id", channelId).gte("last_read_at", new Date(Date.now() - 15_000).toISOString()),
    ]);
    if (!channel) return;
    const watching = new Set((reading ?? []).map((r) => r.user_id));
    const kind = channel.kind === "direct" ? "direct" : message.announcement ? "announcement" : "mention";
    const ids =
      kind === "direct"
        ? (channel.members ?? [])
        : (people ?? []).filter((p) => kind === "announcement" || mentions(message.body, p.full_name)).map((p) => p.id);
    await sendNotice(
      campId,
      { people: ids.filter((id) => id !== authorId && !watching.has(id)) },
      messageNotice(kind, authorName, channel.name)
    );
  } catch (problem) {
    console.error("Message notification failed:", problem instanceof Error ? problem.name : "unknown");
  }
}

/** Tells staff they've been given a task. Takes staff record ids, as tasks do. */
export async function notifyTask(campId: string, staffIds: string[], from: { id: string; name: string | null }): Promise<void> {
  if (!isPushConfigured() || staffIds.length === 0) return;
  try {
    const { data } = await createAdminClient().from("staff").select("profile_id").eq("camp_id", campId).in("id", staffIds);
    const people = (data ?? []).flatMap((m) => (m.profile_id ? [m.profile_id] : []));
    await sendNotice(campId, { people }, taskNotice(from.name ?? "your director"), from.id);
  } catch (problem) {
    console.error("Task notification failed:", problem instanceof Error ? problem.name : "unknown");
  }
}

/** Tells the people who can open the inbox that something can't wait. */
export async function notifyUrgentEmail(campId: string): Promise<void> {
  await sendNotice(campId, "inbox", urgentEmailNotice());
}

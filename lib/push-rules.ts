// What a phone or computer notification says and who gets one. No Next or
// Supabase imports, so it can be unit-tested. Notifications appear on lock
// screens, so they never hold message text, email details or a family's name.

export interface Notice {
  title: string;
  body: string;
  /** The page a tap opens. */
  href: string;
  /** A newer notice with the same tag replaces the older one. */
  tag: string;
}

const PUSH_HOSTS = /^(fcm\.googleapis\.com|([a-z0-9-]+\.)+push\.apple\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)+notify\.windows\.com)$/;

/** Only the browsers' own delivery services: our server must not be sent anywhere else. */
export function isPushEndpoint(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 1000 || !URL.canParse(value)) return false;
  const url = new URL(value);
  return url.protocol === "https:" && !url.port && !url.username && !url.password && PUSH_HOSTS.test(url.hostname);
}

/** Whether "@Dana Brooks" or "@Dana" is in the message. */
export function mentions(body: string, fullName: string | null): boolean {
  const name = (fullName ?? "").trim();
  if (!name) return false;
  const first = name.split(" ")[0];
  return body.includes(`@${name}`) || (first.length > 2 && body.includes(`@${first}`));
}

export function messageNotice(kind: "direct" | "mention" | "announcement", from: string, channel: string): Notice {
  const title =
    kind === "direct" ? `${from} sent you a message` : kind === "mention" ? `${from} mentioned you` : `${from} posted an announcement`;
  return {
    title,
    body: kind === "announcement" ? "Tap to read it and confirm." : "Tap to read it.",
    href: `/chat/${channel}`,
    tag: `${kind}-${channel}`,
  };
}

export function taskNotice(from: string): Notice {
  return { title: "You have a new task", body: `From ${from}. Tap to see it.`, href: "/tasks", tag: "new-task" };
}

export function urgentEmailNotice(): Notice {
  return { title: "An urgent email is waiting", body: "Tap to open your inbox.", href: "/email-assistant", tag: "urgent-email" };
}

export function morningNotice(count: number): Notice {
  return {
    title: `You have ${count} ${count === 1 ? "task" : "tasks"} to do`,
    body: "Tap to see today's list.",
    href: "/tasks",
    tag: "morning",
  };
}

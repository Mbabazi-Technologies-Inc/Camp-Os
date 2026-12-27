// The first-run setup checklist on Home (issue #23). Every step ticks itself
// off from data the camp already has, so there is nothing to tick by hand and
// no extra table: the dashboard passes in counts it reads anyway.

export const SETUP_DISMISS_COOKIE = "setup_checklist_dismissed";

/** Entries a knowledge base needs before drafts have enough to work from. */
export const MIN_KB_ENTRIES = 5;
/** Approved drafts that count as "the director trusts it". */
export const APPROVALS_NEEDED = 3;
/** Only a new camp sees timings; for an older camp "time since sign-up" means nothing. */
export const TIMING_WINDOW_DAYS = 14;
/** Research's target: first draft approved in one sitting. */
export const TARGET_MINUTES = 30;

export type SetupStepId = "name" | "answers" | "portal" | "first_email" | "approve";

export interface SetupStep {
  id: SetupStepId;
  label: string;
  hint: string;
  href: string;
  done: boolean;
  optional: boolean;
  /** e.g. "2 of 5", shown while the step is under way. */
  progress?: string;
}

export interface SetupInput {
  campName: string | null | undefined;
  campCreatedAt: string | null | undefined;
  registrationPortalUrl: string | null | undefined;
  knowledgeCount: number;
  draftCount: number;
  /** updated_at of approved drafts, any order. */
  approvedAt: string[];
  now?: Date;
}

export interface SetupTiming {
  /** Minutes from sign-up to the first approved draft, once there is one. */
  firstApprovalMinutes: number | null;
  /** Minutes since sign-up, while nothing is approved yet. */
  elapsedMinutes: number | null;
  withinTarget: boolean | null;
}

export interface SetupChecklist {
  steps: SetupStep[];
  doneCount: number;
  requiredCount: number;
  /** 0 to 100, over the required steps. */
  percent: number;
  complete: boolean;
  timing: SetupTiming | null;
}

const DEFAULT_CAMP_NAME = "My Camp";

function minutesBetween(fromIso: string, to: Date): number | null {
  const from = Date.parse(fromIso);
  if (Number.isNaN(from)) return null;
  return Math.max(0, Math.round((to.getTime() - from) / 60_000));
}

export function buildSetupChecklist(input: SetupInput): SetupChecklist {
  const now = input.now ?? new Date();
  const kb = Math.max(0, input.knowledgeCount);
  const approvals = input.approvedAt.length;
  const name = (input.campName ?? "").trim();

  const steps: SetupStep[] = [
    {
      id: "name",
      label: "Name your camp",
      hint: "So your team knows they're in the right place.",
      href: "/settings",
      done: Boolean(name) && name !== DEFAULT_CAMP_NAME,
      optional: false,
    },
    {
      id: "answers",
      label: "Add your camp's answers",
      hint: "What you tell parents about pickup, packing and refunds. Bring it in from your website, or start with common answers.",
      href: "/knowledge-base",
      done: kb >= MIN_KB_ENTRIES,
      optional: false,
      progress: kb > 0 && kb < MIN_KB_ENTRIES ? `${kb} of ${MIN_KB_ENTRIES}` : undefined,
    },
    {
      id: "portal",
      label: "Add your registration portal link",
      hint: "Optional. Replies point parents to it for forms, payments and accounts.",
      href: "/settings",
      done: Boolean(input.registrationPortalUrl?.trim()),
      optional: true,
    },
    {
      id: "first_email",
      label: "Paste your first email",
      hint: "You get a reply to check. Later, Settings can bring new emails in for you.",
      href: "/email-assistant/new",
      done: input.draftCount > 0,
      optional: false,
    },
    {
      id: "approve",
      label: `Approve your first ${APPROVALS_NEEDED} replies`,
      hint: "Change anything that isn't right. Nothing is sent for you.",
      href: "/email-assistant",
      done: approvals >= APPROVALS_NEEDED,
      optional: false,
      progress: approvals > 0 && approvals < APPROVALS_NEEDED ? `${approvals} of ${APPROVALS_NEEDED}` : undefined,
    },
  ];

  const required = steps.filter((s) => !s.optional);
  const doneCount = required.filter((s) => s.done).length;
  const complete = doneCount === required.length;

  return {
    steps,
    doneCount,
    requiredCount: required.length,
    percent: Math.round((doneCount / required.length) * 100),
    complete,
    timing: timingFor(input.campCreatedAt, input.approvedAt, now),
  };
}

function timingFor(createdAt: string | null | undefined, approvedAt: string[], now: Date): SetupTiming | null {
  if (!createdAt) return null;
  const age = minutesBetween(createdAt, now);
  if (age === null || age > TIMING_WINDOW_DAYS * 24 * 60) return null;

  const firstApproved = approvedAt
    .map((t) => Date.parse(t))
    .filter((t) => !Number.isNaN(t))
    .sort((a, b) => a - b)[0];

  if (firstApproved !== undefined) {
    const minutes = minutesBetween(createdAt, new Date(firstApproved));
    return { firstApprovalMinutes: minutes, elapsedMinutes: null, withinTarget: minutes === null ? null : minutes <= TARGET_MINUTES };
  }
  return { firstApprovalMinutes: null, elapsedMinutes: age, withinTarget: null };
}

/** "under a minute", "12 minutes", "1 hour 5 minutes", "3 days". */
export function formatMinutes(minutes: number): string {
  if (minutes < 1) return "under a minute";
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  if (minutes < 24 * 60) {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return `${h} hour${h === 1 ? "" : "s"}${m ? ` ${m} minute${m === 1 ? "" : "s"}` : ""}`;
  }
  const d = Math.floor(minutes / (24 * 60));
  return `${d} day${d === 1 ? "" : "s"}`;
}

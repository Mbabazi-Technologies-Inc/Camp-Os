import type { GroupEnquiry } from "@/lib/enquiry";
// Hand-written to mirror supabase/schema.sql. Regenerate with the Supabase CLI
// (`supabase gen types typescript`) if the schema drifts from this file.

export type TaskPriority = "low" | "medium" | "high";
export type TaskStatus = "open" | "done";

export type MemberRole = "director" | "staff";

export type StaffSeason = "year_round" | "summer";
export type RoutineTargetType = "person" | "team";
export type RoutineFrequency = "daily" | "weekly";
export type ChannelKind = "standing" | "retreat_group" | "summer" | "direct";
export type MessageKind = "user" | "system" | "announcement";
export type ChecklistItem = { label: string; done: boolean };

export type RetreatGroupStatus = "inquiry" | "tentative" | "confirmed" | "cancelled";

export type KnowledgeCategory =
  | "rules"
  | "pickup_times"
  | "packing_list"
  | "policy"
  | "other";

export type EmailCategory =
  | "pickup"
  | "medical"
  | "behavior"
  | "billing"
  | "logistics"
  | "general"
  | "other";

export type EmailUrgency = "low" | "medium" | "high" | "urgent";
export type EmailDraftStatus = "pending" | "approved" | "dismissed";
export type EmailSource = "manual" | "gmail" | "forward";
export type GoogleService = "gmail" | "calendar";
export type SensitiveKindName = "medical" | "payment" | "incident" | "hardship";
export type DraftProblem = "limit" | "failed" | "paused";
export type SubscriptionStatus = "trialing" | "active" | "past_due" | "canceled";

export interface Database {
  public: {
    Tables: {
      camps: {
        Row: {
          id: string;
          name: string;
          owner_id: string;
          created_at: string;
          subscription_status: SubscriptionStatus;
          trial_ends_at: string;
          stripe_customer_id: string | null;
          stripe_subscription_id: string | null;
          registration_portal_url: string | null;
          /** The part of the camp's forwarding address before the "@". */
          inbound_address: string | null;
          forwarding_confirm_url: string | null;
          last_forwarded_at: string | null;
          health_contact: string | null;
          dietary_contact: string | null;
          billing_contact: string | null;
          sensitive_retention_days: number | null;
        };
        Insert: Partial<Database["public"]["Tables"]["camps"]["Row"]> & {
          owner_id: string;
        };
        Update: Partial<Database["public"]["Tables"]["camps"]["Row"]>;
        Relationships: [];
      };
      profiles: {
        Row: {
          id: string;
          full_name: string | null;
          camp_id: string | null;
          role: MemberRole;
          /** Staff a director lets into the parent inbox. Directors always can. */
          inbox_access: boolean;
          created_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["profiles"]["Row"]> & {
          id: string;
        };
        Update: Partial<Database["public"]["Tables"]["profiles"]["Row"]>;
        Relationships: [];
      };
      push_subscriptions: {
        Row: { endpoint: string; camp_id: string; user_id: string; p256dh: string; auth: string; created_at: string };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      camp_invites: {
        Row: {
          id: string;
          camp_id: string;
          email: string;
          role: MemberRole;
          invited_by: string | null;
          /** The secret in the invite link. Only directors can read it. */
          token: string;
          accepted_at: string | null;
          created_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["camp_invites"]["Row"]> & {
          camp_id: string;
          email: string;
        };
        Update: Partial<Database["public"]["Tables"]["camp_invites"]["Row"]>;
        Relationships: [];
      };
      tasks: {
        Row: {
          id: string;
          camp_id: string;
          created_by: string | null;
          title: string;
          description: string | null;
          due_date: string | null;
          priority: TaskPriority;
          status: TaskStatus;
          source_email_id: string | null;
          assigned_to: string | null;
          routine_id: string | null;
          due_time: string | null;
          completed_at: string | null;
          checklist: ChecklistItem[] | null;
          retreat_group_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["tasks"]["Row"]> & {
          camp_id: string;
          title: string;
        };
        Update: Partial<Database["public"]["Tables"]["tasks"]["Row"]>;
        Relationships: [];
      };
      knowledge_base: {
        Row: {
          id: string;
          camp_id: string;
          category: KnowledgeCategory;
          title: string;
          content: string;
          created_at: string;
          updated_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["knowledge_base"]["Row"]> & {
          camp_id: string;
          title: string;
          content: string;
        };
        Update: Partial<Database["public"]["Tables"]["knowledge_base"]["Row"]>;
        Relationships: [];
      };
      guardians: {
        Row: {
          id: string;
          camp_id: string;
          first_name: string;
          last_name: string;
          email: string | null;
          phone: string | null;
          relationship: string | null;
          notes: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["guardians"]["Row"]> & {
          camp_id: string;
          first_name: string;
          last_name: string;
        };
        Update: Partial<Database["public"]["Tables"]["guardians"]["Row"]>;
        Relationships: [];
      };
      campers: {
        Row: {
          id: string;
          camp_id: string;
          first_name: string;
          last_name: string;
          cabin: string | null;
          age: number | null;
          guardian_id: string | null;
          notes: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["campers"]["Row"]> & {
          camp_id: string;
          first_name: string;
          last_name: string;
        };
        Update: Partial<Database["public"]["Tables"]["campers"]["Row"]>;
        Relationships: [
          {
            foreignKeyName: "campers_guardian_id_fkey";
            columns: ["guardian_id"];
            referencedRelation: "guardians";
            referencedColumns: ["id"];
          },
        ];
      };
      staff: {
        Row: {
          id: string;
          camp_id: string;
          first_name: string;
          last_name: string;
          role: string | null;
          email: string | null;
          phone: string | null;
          notes: string | null;
          team: string | null;
          season: StaffSeason;
          under_18: boolean;
          access_ends: string | null;
          profile_id: string | null;
          status_emoji: string | null;
          status_text: string | null;
          status_date: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["staff"]["Row"]> & {
          camp_id: string;
          first_name: string;
          last_name: string;
        };
        Update: Partial<Database["public"]["Tables"]["staff"]["Row"]>;
        Relationships: [];
      };
      routines: {
        Row: {
          id: string;
          camp_id: string;
          created_by: string | null;
          title: string;
          description: string | null;
          target_type: RoutineTargetType;
          target_staff_id: string | null;
          target_team: string | null;
          frequency: RoutineFrequency;
          weekdays: number[] | null;
          due_time: string | null;
          starts_on: string;
          ends_on: string | null;
          priority: TaskPriority;
          active: boolean;
          checklist: string[] | null;
          created_at: string;
          updated_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["routines"]["Row"]> & {
          camp_id: string;
          title: string;
          target_type: RoutineTargetType;
        };
        Update: Partial<Database["public"]["Tables"]["routines"]["Row"]>;
        Relationships: [];
      };
      channels: {
        Row: {
          id: string;
          camp_id: string;
          name: string;
          kind: ChannelKind;
          description: string | null;
          retreat_group_id: string | null;
          members: string[] | null;
          pinned_message_id: string | null;
          archived: boolean;
          created_by: string | null;
          created_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["channels"]["Row"]> & { camp_id: string; name: string };
        Update: Partial<Database["public"]["Tables"]["channels"]["Row"]>;
        Relationships: [];
      };
      messages: {
        Row: {
          id: string;
          camp_id: string;
          channel_id: string;
          author_id: string | null;
          author_name: string | null;
          kind: MessageKind;
          body: string;
          task_id: string | null;
          parent_id: string | null;
          created_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["messages"]["Row"]> & {
          camp_id: string;
          channel_id: string;
          body: string;
        };
        Update: Partial<Database["public"]["Tables"]["messages"]["Row"]>;
        Relationships: [];
      };
      message_reactions: {
        Row: { message_id: string; user_id: string; user_name: string | null; emoji: string; created_at: string };
        Insert: { message_id: string; user_id: string; user_name?: string | null; emoji: string };
        Update: Partial<Database["public"]["Tables"]["message_reactions"]["Row"]>;
        Relationships: [];
      };
      channel_reads: {
        Row: { channel_id: string; user_id: string; last_read_at: string };
        Insert: { channel_id: string; user_id: string; last_read_at?: string };
        Update: Partial<Database["public"]["Tables"]["channel_reads"]["Row"]>;
        Relationships: [];
      };
      retreat_groups: {
        Row: {
          id: string;
          camp_id: string;
          name: string;
          contact_name: string | null;
          contact_email: string | null;
          contact_phone: string | null;
          arrival_date: string | null;
          departure_date: string | null;
          headcount: number | null;
          status: RetreatGroupStatus;
          notes: string | null;
          google_event_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["retreat_groups"]["Row"]> & {
          camp_id: string;
          name: string;
        };
        Update: Partial<Database["public"]["Tables"]["retreat_groups"]["Row"]>;
        Relationships: [];
      };
      email_drafts: {
        Row: {
          id: string;
          camp_id: string;
          original_email: string;
          sender_name: string | null;
          sender_email: string | null;
          subject: string | null;
          source: EmailSource;
          gmail_message_id: string | null;
          gmail_thread_id: string | null;
          category: EmailCategory | null;
          urgency: EmailUrgency | null;
          ai_summary: string | null;
          ai_draft: string | null;
          edited_draft: string | null;
          suggested_task_title: string | null;
          suggested_task_due: string | null;
          suggested_task_accepted: boolean;
          /** Knowledge-base entries the draft drew on; null for drafts made before this was recorded. */
          ai_sources: { id: string | null; title: string }[] | null;
          /** What a group asking to stay told us; null for every other email. */
          group_enquiry: GroupEnquiry | null;
          /** The booking made from this email, if one was. */
          retreat_group_id: string | null;
          status: EmailDraftStatus;
          inbound_message_id: string | null;
          /** The private details that kept this email away from the AI; null for ordinary emails. */
          sensitive_kinds: SensitiveKindName[] | null;
          body_removed_at: string | null;
          draft_problem: DraftProblem | null;
          resolved_at: string | null;
          approved_at: string | null;
          approved_by: string | null;
          approved_by_name: string | null;
          edited_before_approval: boolean | null;
          created_at: string;
          updated_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["email_drafts"]["Row"]> & {
          camp_id: string;
          original_email: string;
        };
        Update: Partial<Database["public"]["Tables"]["email_drafts"]["Row"]>;
        Relationships: [];
      };
      gmail_accounts: {
        Row: {
          camp_id: string;
          email: string;
          connected_by: string | null;
          last_synced_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["gmail_accounts"]["Row"]> & {
          camp_id: string;
          email: string;
        };
        Update: Partial<Database["public"]["Tables"]["gmail_accounts"]["Row"]>;
        Relationships: [];
      };
      calendar_accounts: {
        Row: {
          camp_id: string;
          email: string;
          calendar_id: string;
          connected_by: string | null;
          last_synced_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: Partial<Database["public"]["Tables"]["calendar_accounts"]["Row"]> & {
          camp_id: string;
          email: string;
        };
        Update: Partial<Database["public"]["Tables"]["calendar_accounts"]["Row"]>;
        Relationships: [];
      };
      google_tokens: {
        Row: {
          camp_id: string;
          service: GoogleService;
          access_token: string;
          refresh_token: string;
          expires_at: string;
          updated_at: string;
        };
        Insert: Omit<Database["public"]["Tables"]["google_tokens"]["Row"], "updated_at"> & { updated_at?: string };
        Update: Partial<Database["public"]["Tables"]["google_tokens"]["Row"]>;
        Relationships: [];
      };
      ai_usage: {
        Row: { camp_id: string; day: string; drafts: number };
        Insert: { camp_id: string; day?: string; drafts?: number };
        Update: Partial<Database["public"]["Tables"]["ai_usage"]["Row"]>;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      user_camp_id: {
        Args: Record<string, never>;
        Returns: string;
      };
      save_push_subscription: { Args: { p_endpoint: string; p_p256dh: string; p_auth: string }; Returns: boolean };
      push_targets: {
        Args: { p_camp: string; p_people: string[] | null; p_inbox: boolean };
        Returns: { user_id: string; endpoint: string; p256dh: string; auth: string }[];
      };
      set_inbox_access: { Args: { p_user: string; p_allowed: boolean }; Returns: boolean };
      accept_invite: { Args: { p_token: string }; Returns: boolean };
      remove_member: { Args: { p_user: string }; Returns: boolean };
      claim_ai_draft: { Args: { p_camp: string; p_daily: number; p_monthly: number }; Returns: boolean };
      remove_old_sensitive_text: { Args: { p_camp?: string | null }; Returns: number };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}

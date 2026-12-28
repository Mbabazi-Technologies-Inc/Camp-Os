-- CampFlow Admin - database schema (v2: camp workspaces)
-- Run this once in the Supabase SQL editor (or via the CLI) for a new project.
--
-- Data model: every director/staff member belongs to exactly one camp
-- (their workspace). All records are scoped to camp_id, and row level
-- security only lets members of a camp see that camp's data.
--
-- Signup flow: a trigger creates a profile for every new auth user. If a
-- pending invite exists for their email they join that camp as staff;
-- otherwise a fresh camp is created and they become its director.

create extension if not exists "pgcrypto";

-- Keep updated_at accurate automatically on every update.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- camps: one row per camp workspace
-- ---------------------------------------------------------------------------
create table if not exists public.camps (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'My Camp',
  owner_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- profiles: one row per user, links them to their camp
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text,
  camp_id uuid references public.camps (id) on delete set null,
  role text not null default 'director' check (role in ('director', 'staff')),
  created_at timestamptz not null default now()
);

-- Helper: the camp the current user belongs to. Security definer so RLS
-- policies can call it without recursing into profiles' own policies.
create or replace function public.user_camp_id()
returns uuid
language sql
security definer
set search_path = public
stable
as $$
  select camp_id from public.profiles where id = auth.uid();
$$;

-- Helper: is the current user a director of their camp?
create or replace function public.is_camp_director()
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'director' and camp_id is not null
  );
$$;

-- Billing (Stripe). One plan per camp; every camp starts on a 30-day trial
-- with no card. Members can read these columns, but only the service role
-- (the Stripe webhook) may write them: see the column grants below.
alter table public.camps
  add column if not exists subscription_status text not null default 'trialing'
    check (subscription_status in ('trialing', 'active', 'past_due', 'canceled'));
alter table public.camps
  add column if not exists trial_ends_at timestamptz not null default (now() + interval '30 days');
alter table public.camps add column if not exists stripe_customer_id text;
alter table public.camps add column if not exists stripe_subscription_id text;

-- Registration portal (e.g. CampBrain). Drafts send form, payment and account
-- questions there. Directors set it in Settings; only http(s) links.
alter table public.camps add column if not exists registration_portal_url text;
alter table public.camps drop constraint if exists camps_registration_portal_url_check;
alter table public.camps add constraint camps_registration_portal_url_check
  check (registration_portal_url is null
         or (registration_portal_url ~* '^https?://[^\s/]+' and length(registration_portal_url) <= 500));

create unique index if not exists camps_stripe_customer_id_idx
  on public.camps (stripe_customer_id);
create unique index if not exists camps_stripe_subscription_id_idx
  on public.camps (stripe_subscription_id);

alter table public.camps enable row level security;

drop policy if exists "Members can view their camp" on public.camps;
create policy "Members can view their camp" on public.camps
  for select using (id = public.user_camp_id());
drop policy if exists "Directors can update their camp" on public.camps;
create policy "Directors can update their camp" on public.camps
  for update using (id = public.user_camp_id() and public.is_camp_director())
  with check (id = public.user_camp_id());

-- Camps are created only by the signup trigger, and directors may change only
-- the name and the registration portal link. Billing columns are written by the Stripe webhook through the
-- service role, so a director can't mark their own camp as paid.
revoke insert, update, delete on public.camps from anon, authenticated;
grant update (name, registration_portal_url) on public.camps to authenticated;

alter table public.profiles enable row level security;

drop policy if exists "Users can view profiles in their camp" on public.profiles;
create policy "Users can view profiles in their camp" on public.profiles
  for select using (id = auth.uid() or camp_id = public.user_camp_id());
drop policy if exists "Users can update their own profile" on public.profiles;
create policy "Users can update their own profile" on public.profiles
  for update using (id = auth.uid()) with check (id = auth.uid());

-- Profiles are created only by the signup trigger, and users may change only
-- their display name. camp_id and role are never writable from the API:
-- otherwise staff could promote themselves to director or join another camp.
revoke insert, update, delete on public.profiles from anon, authenticated;
grant update (full_name) on public.profiles to authenticated;

-- ---------------------------------------------------------------------------
-- camp_invites: email invites so staff can join an existing camp
-- ---------------------------------------------------------------------------
create table if not exists public.camp_invites (
  id uuid primary key default gen_random_uuid(),
  camp_id uuid not null references public.camps (id) on delete cascade,
  email text not null,
  role text not null default 'staff' check (role in ('director', 'staff')),
  invited_by uuid references auth.users (id) on delete set null,
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  unique (camp_id, email)
);

-- The secret in the invite link. Knowing the invited address isn't enough to
-- join: anyone could type it in before the person who owns it does.
alter table public.camp_invites add column if not exists token uuid not null default gen_random_uuid();
create unique index if not exists camp_invites_token_idx on public.camp_invites (token);

alter table public.camp_invites enable row level security;

-- Directors only, because the row holds the link.
drop policy if exists "Members can view their camp invites" on public.camp_invites;
drop policy if exists "Directors view their camp invites" on public.camp_invites;
create policy "Directors view their camp invites" on public.camp_invites
  for select using (camp_id = public.user_camp_id() and public.is_camp_director());
drop policy if exists "Directors create invites" on public.camp_invites;
create policy "Directors create invites" on public.camp_invites
  for insert with check (camp_id = public.user_camp_id() and public.is_camp_director());
drop policy if exists "Directors update invites" on public.camp_invites;
create policy "Directors update invites" on public.camp_invites
  for update using (camp_id = public.user_camp_id() and public.is_camp_director())
  with check (camp_id = public.user_camp_id());
drop policy if exists "Directors delete invites" on public.camp_invites;
create policy "Directors delete invites" on public.camp_invites
  for delete using (camp_id = public.user_camp_id() and public.is_camp_director());

create index if not exists camp_invites_email_idx on public.camp_invites (lower(email));

-- Auto-provision on signup: join an invited camp, or create a new one. Joining
-- takes both the invited address and the token from its link. With only one of
-- them the login gets no camp, and accept_invite can still let it in later.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
declare
  invite record;
  new_camp_id uuid;
  given text := nullif(new.raw_user_meta_data ->> 'invite_token', '');
begin
  select * into invite
  from public.camp_invites
  where lower(email) = lower(new.email) and token::text = lower(given) and accepted_at is null;

  if invite.id is not null then
    insert into public.profiles (id, full_name, camp_id, role)
    values (new.id, new.raw_user_meta_data ->> 'full_name', invite.camp_id, invite.role)
    on conflict (id) do nothing;

    update public.camp_invites set accepted_at = now() where id = invite.id;
  elsif given is not null or exists (
    select 1 from public.camp_invites where lower(email) = lower(new.email) and accepted_at is null
  ) then
    insert into public.profiles (id, full_name, camp_id, role)
    values (new.id, new.raw_user_meta_data ->> 'full_name', null, 'staff')
    on conflict (id) do nothing;
  else
    insert into public.camps (name, owner_id, subscription_status, trial_ends_at)
    values (
      coalesce(nullif(new.raw_user_meta_data ->> 'camp_name', ''), 'My Camp'),
      new.id,
      'trialing',
      now() + interval '30 days'
    )
    returning id into new_camp_id;

    insert into public.profiles (id, full_name, camp_id, role)
    values (new.id, new.raw_user_meta_data ->> 'full_name', new_camp_id, 'director')
    on conflict (id) do nothing;
  end if;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- ---------------------------------------------------------------------------
-- tasks: the camp's to-dos / reminders
-- ---------------------------------------------------------------------------
create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  camp_id uuid not null references public.camps (id) on delete cascade,
  created_by uuid references auth.users (id) on delete set null,
  title text not null,
  description text,
  due_date date,
  priority text not null default 'medium' check (priority in ('low', 'medium', 'high')),
  status text not null default 'open' check (status in ('open', 'done')),
  source_email_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.tasks enable row level security;

drop policy if exists "Members manage their camp tasks" on public.tasks;
create policy "Members manage their camp tasks" on public.tasks
  for all using (camp_id = public.user_camp_id())
  with check (camp_id = public.user_camp_id());

create index if not exists tasks_camp_id_idx on public.tasks (camp_id);
create index if not exists tasks_due_date_idx on public.tasks (due_date);

drop trigger if exists tasks_set_updated_at on public.tasks;
create trigger tasks_set_updated_at
  before update on public.tasks
  for each row execute procedure public.set_updated_at();

-- ---------------------------------------------------------------------------
-- knowledge_base: camp rules, pickup times, packing lists, policies
-- ---------------------------------------------------------------------------
create table if not exists public.knowledge_base (
  id uuid primary key default gen_random_uuid(),
  camp_id uuid not null references public.camps (id) on delete cascade,
  category text not null default 'other' check (
    category in ('rules', 'pickup_times', 'packing_list', 'policy', 'other')
  ),
  title text not null,
  content text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.knowledge_base enable row level security;

drop policy if exists "Members manage their camp knowledge base" on public.knowledge_base;
create policy "Members manage their camp knowledge base" on public.knowledge_base
  for all using (camp_id = public.user_camp_id())
  with check (camp_id = public.user_camp_id());

create index if not exists knowledge_base_camp_id_idx on public.knowledge_base (camp_id);

drop trigger if exists knowledge_base_set_updated_at on public.knowledge_base;
create trigger knowledge_base_set_updated_at
  before update on public.knowledge_base
  for each row execute procedure public.set_updated_at();

-- ---------------------------------------------------------------------------
-- guardians: parent / guardian contact records
-- ---------------------------------------------------------------------------
create table if not exists public.guardians (
  id uuid primary key default gen_random_uuid(),
  camp_id uuid not null references public.camps (id) on delete cascade,
  first_name text not null,
  last_name text not null,
  email text,
  phone text,
  relationship text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.guardians enable row level security;

drop policy if exists "Members manage their camp guardians" on public.guardians;
create policy "Members manage their camp guardians" on public.guardians
  for all using (camp_id = public.user_camp_id())
  with check (camp_id = public.user_camp_id());

create index if not exists guardians_camp_id_idx on public.guardians (camp_id);

drop trigger if exists guardians_set_updated_at on public.guardians;
create trigger guardians_set_updated_at
  before update on public.guardians
  for each row execute procedure public.set_updated_at();

-- ---------------------------------------------------------------------------
-- campers: basic camper records, optionally linked to a guardian
-- ---------------------------------------------------------------------------
create table if not exists public.campers (
  id uuid primary key default gen_random_uuid(),
  camp_id uuid not null references public.camps (id) on delete cascade,
  first_name text not null,
  last_name text not null,
  cabin text,
  age int,
  guardian_id uuid references public.guardians (id) on delete set null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.campers enable row level security;

drop policy if exists "Members manage their camp campers" on public.campers;
create policy "Members manage their camp campers" on public.campers
  for all using (camp_id = public.user_camp_id())
  with check (camp_id = public.user_camp_id());

create index if not exists campers_camp_id_idx on public.campers (camp_id);
create index if not exists campers_guardian_id_idx on public.campers (guardian_id);

drop trigger if exists campers_set_updated_at on public.campers;
create trigger campers_set_updated_at
  before update on public.campers
  for each row execute procedure public.set_updated_at();

-- ---------------------------------------------------------------------------
-- staff: basic staff records
-- ---------------------------------------------------------------------------
create table if not exists public.staff (
  id uuid primary key default gen_random_uuid(),
  camp_id uuid not null references public.camps (id) on delete cascade,
  first_name text not null,
  last_name text not null,
  role text,
  email text,
  phone text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.staff enable row level security;

drop policy if exists "Members manage their camp staff" on public.staff;
create policy "Members manage their camp staff" on public.staff
  for all using (camp_id = public.user_camp_id())
  with check (camp_id = public.user_camp_id());

create index if not exists staff_camp_id_idx on public.staff (camp_id);

drop trigger if exists staff_set_updated_at on public.staff;
create trigger staff_set_updated_at
  before update on public.staff
  for each row execute procedure public.set_updated_at();

-- ---------------------------------------------------------------------------
-- retreat_groups: retreat-centre bookings outside the summer camp season
-- (groups of 20-110, September to June).
-- ---------------------------------------------------------------------------
create table if not exists public.retreat_groups (
  id uuid primary key default gen_random_uuid(),
  camp_id uuid not null references public.camps (id) on delete cascade,
  name text not null,
  contact_name text,
  contact_email text,
  contact_phone text,
  arrival_date date,
  departure_date date,
  headcount integer check (headcount is null or headcount >= 0),
  status text not null default 'inquiry'
    check (status in ('inquiry', 'tentative', 'confirmed', 'cancelled')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.retreat_groups enable row level security;

drop policy if exists "Members manage their camp retreat groups" on public.retreat_groups;
create policy "Members manage their camp retreat groups" on public.retreat_groups
  for all using (camp_id = public.user_camp_id())
  with check (camp_id = public.user_camp_id());

create index if not exists retreat_groups_camp_id_idx on public.retreat_groups (camp_id, arrival_date);

drop trigger if exists retreat_groups_set_updated_at on public.retreat_groups;
create trigger retreat_groups_set_updated_at
  before update on public.retreat_groups
  for each row execute procedure public.set_updated_at();

-- ---------------------------------------------------------------------------
-- email_drafts: pasted or Gmail-synced emails, AI triage, and drafted replies.
-- The AI never sends anything - status only ever moves from pending to
-- approved/dismissed by a human in the UI. Approving a Gmail-sourced email
-- saves the reply into the Gmail *drafts* folder, never the outbox.
-- ---------------------------------------------------------------------------
create table if not exists public.email_drafts (
  id uuid primary key default gen_random_uuid(),
  camp_id uuid not null references public.camps (id) on delete cascade,
  original_email text not null,
  sender_name text,
  sender_email text,
  subject text,
  source text not null default 'manual' check (source in ('manual', 'gmail', 'forward')),
  gmail_message_id text,
  gmail_thread_id text,
  category text check (
    category in ('pickup', 'medical', 'behavior', 'billing', 'logistics', 'general', 'other')
  ),
  urgency text check (urgency in ('low', 'medium', 'high', 'urgent')),
  ai_summary text,
  ai_draft text,
  edited_draft text,
  suggested_task_title text,
  suggested_task_due date,
  suggested_task_accepted boolean not null default false,
  status text not null default 'pending' check (status in ('pending', 'approved', 'dismissed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (camp_id, gmail_message_id)
);

alter table public.email_drafts enable row level security;

drop policy if exists "Members manage their camp email drafts" on public.email_drafts;
create policy "Members manage their camp email drafts" on public.email_drafts
  for all using (camp_id = public.user_camp_id())
  with check (camp_id = public.user_camp_id());

-- Knowledge-base entries a draft drew on, shown as "Based on: ..." (#37):
-- [{"id": "<knowledge_base id or null>", "title": "..."}]. Null for drafts made
-- before this was recorded; an empty array means no camp answer matched.
-- Covered by the table's existing policy.
alter table public.email_drafts add column if not exists ai_sources jsonb;

-- A group asking to stay: what the email said
-- ({"group_name", "arrival_date", "departure_date", "headcount"}), and the
-- booking made from it. Covered by the table's existing policy.
alter table public.email_drafts add column if not exists group_enquiry jsonb;
alter table public.email_drafts add column if not exists retreat_group_id uuid
  references public.retreat_groups (id) on delete set null;

create index if not exists email_drafts_camp_id_idx on public.email_drafts (camp_id);
create index if not exists email_drafts_status_idx on public.email_drafts (status);

drop trigger if exists email_drafts_set_updated_at on public.email_drafts;
create trigger email_drafts_set_updated_at
  before update on public.email_drafts
  for each row execute procedure public.set_updated_at();

-- ---------------------------------------------------------------------------
-- gmail_accounts: one connected Gmail inbox per camp.
-- Members see only the address and the last sync. The Google keys themselves are
-- in google_tokens (below), which no signed-in user can read.
-- ---------------------------------------------------------------------------
create table if not exists public.gmail_accounts (
  camp_id uuid primary key references public.camps (id) on delete cascade,
  email text not null,
  connected_by uuid references auth.users (id) on delete set null,
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.gmail_accounts enable row level security;

drop policy if exists "Members manage their camp gmail account" on public.gmail_accounts;
drop policy if exists "Members read their camp gmail account" on public.gmail_accounts;
create policy "Members read their camp gmail account" on public.gmail_accounts
  for select using (camp_id = public.user_camp_id());
drop policy if exists "Directors disconnect gmail" on public.gmail_accounts;
create policy "Directors disconnect gmail" on public.gmail_accounts
  for delete using (camp_id = public.user_camp_id() and public.is_camp_director());

-- Connecting and syncing are done by the server after it checks the person's role.
revoke insert, update on public.gmail_accounts from anon, authenticated;

drop trigger if exists gmail_accounts_set_updated_at on public.gmail_accounts;
create trigger gmail_accounts_set_updated_at
  before update on public.gmail_accounts
  for each row execute procedure public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Team tasks: who's on staff when, recurring routines, and who each task is for.
--
-- staff.team groups people for sending tasks ("Cabin leaders", "Kitchen").
-- staff.season is 'summer' for seasonal staff, whose access_ends date stops
-- routines reaching them once the summer is over. staff.profile_id links a
-- staff record to the login that sees "My tasks".
-- ---------------------------------------------------------------------------
alter table public.staff add column if not exists team text;
alter table public.staff add column if not exists season text not null default 'year_round';
alter table public.staff add column if not exists under_18 boolean not null default false;
alter table public.staff add column if not exists access_ends date;
alter table public.staff add column if not exists profile_id uuid references auth.users (id) on delete set null;

do $$ begin
  alter table public.staff add constraint staff_season_check check (season in ('year_round', 'summer'));
exception when duplicate_object then null; end $$;

create index if not exists staff_profile_id_idx on public.staff (profile_id);

-- routines: tasks the director sends once that repeat on a schedule. Each
-- day it runs, every person it targets gets their own task.
create table if not exists public.routines (
  id uuid primary key default gen_random_uuid(),
  camp_id uuid not null references public.camps (id) on delete cascade,
  created_by uuid references auth.users (id) on delete set null,
  title text not null,
  description text,
  target_type text not null check (target_type in ('person', 'team')),
  target_staff_id uuid references public.staff (id) on delete cascade,
  target_team text,
  frequency text not null default 'daily' check (frequency in ('daily', 'weekly')),
  -- 0 = Sunday ... 6 = Saturday; used when frequency is 'weekly'.
  weekdays smallint[],
  due_time text,
  starts_on date not null default current_date,
  ends_on date,
  priority text not null default 'medium' check (priority in ('low', 'medium', 'high')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.routines enable row level security;

drop policy if exists "Members read their camp routines" on public.routines;
create policy "Members read their camp routines" on public.routines
  for select using (camp_id = public.user_camp_id());

drop policy if exists "Directors manage their camp routines" on public.routines;
create policy "Directors manage their camp routines" on public.routines
  for all using (
    camp_id = public.user_camp_id()
    and exists (select 1 from public.profiles where id = auth.uid() and role = 'director')
  )
  with check (camp_id = public.user_camp_id());

create index if not exists routines_camp_id_idx on public.routines (camp_id);

drop trigger if exists routines_set_updated_at on public.routines;
create trigger routines_set_updated_at
  before update on public.routines
  for each row execute procedure public.set_updated_at();

-- Tasks can now be for a specific person, and can come from a routine.
alter table public.tasks add column if not exists assigned_to uuid references public.staff (id) on delete set null;
alter table public.tasks add column if not exists routine_id uuid references public.routines (id) on delete set null;
alter table public.tasks add column if not exists due_time text;
alter table public.tasks add column if not exists completed_at timestamptz;

create index if not exists tasks_assigned_to_idx on public.tasks (assigned_to, due_date);
-- One copy of a routine per person per day, however many times it's generated.
create unique index if not exists tasks_routine_person_day_idx
  on public.tasks (routine_id, assigned_to, due_date)
  where routine_id is not null;

-- Checklists: a routine (or a one-off send) can list the steps that make up
-- "done". Each task gets its own copy to tick through.
alter table public.routines add column if not exists checklist text[];
alter table public.tasks add column if not exists checklist jsonb;

-- ---------------------------------------------------------------------------
-- Chat: channels, messages and what each person has read.
--
-- kind 'standing' channels (#office, #kitchen) last all year. A 'retreat_group'
-- channel is opened for each confirmed booking and archived after the group
-- leaves. 'summer' channels hold a season's session and cabin-team chat.
-- Messages are never deleted (safeguarding); kind 'system' is posted by the
-- app itself, and task_id links a message to the task made from it.
-- ---------------------------------------------------------------------------
create table if not exists public.channels (
  id uuid primary key default gen_random_uuid(),
  camp_id uuid not null references public.camps (id) on delete cascade,
  name text not null,
  kind text not null default 'standing' check (kind in ('standing', 'retreat_group', 'summer')),
  description text,
  retreat_group_id uuid references public.retreat_groups (id) on delete set null,
  archived boolean not null default false,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (camp_id, name)
);

alter table public.channels enable row level security;

drop policy if exists "Members use their camp channels" on public.channels;
create policy "Members use their camp channels" on public.channels
  for all using (camp_id = public.user_camp_id())
  with check (camp_id = public.user_camp_id());

create unique index if not exists channels_retreat_group_idx
  on public.channels (retreat_group_id) where retreat_group_id is not null;

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  camp_id uuid not null references public.camps (id) on delete cascade,
  channel_id uuid not null references public.channels (id) on delete cascade,
  author_id uuid references auth.users (id) on delete set null,
  author_name text,
  kind text not null default 'user' check (kind in ('user', 'system')),
  body text not null,
  task_id uuid references public.tasks (id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.messages enable row level security;

drop policy if exists "Members read their camp messages" on public.messages;
create policy "Members read their camp messages" on public.messages
  for select using (camp_id = public.user_camp_id());

drop policy if exists "Members post in their camp" on public.messages;
create policy "Members post in their camp" on public.messages
  for insert with check (camp_id = public.user_camp_id());

-- Only linking a task is allowed after posting; there is no delete policy.
drop policy if exists "Members link tasks to messages" on public.messages;
create policy "Members link tasks to messages" on public.messages
  for update using (camp_id = public.user_camp_id())
  with check (camp_id = public.user_camp_id());

create index if not exists messages_channel_idx on public.messages (channel_id, created_at);

create table if not exists public.channel_reads (
  channel_id uuid not null references public.channels (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  last_read_at timestamptz not null default now(),
  primary key (channel_id, user_id)
);

alter table public.channel_reads enable row level security;

drop policy if exists "People manage their own read markers" on public.channel_reads;
create policy "People manage their own read markers" on public.channel_reads
  for all using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Direct messages are channels of kind 'direct' that only their members see.
alter table public.channels add column if not exists members uuid[];
alter table public.channels drop constraint if exists channels_kind_check;
alter table public.channels add constraint channels_kind_check
  check (kind in ('standing', 'retreat_group', 'summer', 'direct'));

drop policy if exists "Members use their camp channels" on public.channels;
create policy "Members use their camp channels" on public.channels
  for all using (
    camp_id = public.user_camp_id()
    and (kind <> 'direct' or auth.uid() = any (members))
  )
  with check (camp_id = public.user_camp_id());

drop policy if exists "Members read their camp messages" on public.messages;
create policy "Members read their camp messages" on public.messages
  for select using (
    camp_id = public.user_camp_id()
    and exists (select 1 from public.channels c where c.id = channel_id)
  );

-- Reactions: a quick way to say "seen", "done" or "thanks" without a message.
create table if not exists public.message_reactions (
  message_id uuid not null references public.messages (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  user_name text,
  emoji text not null,
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji)
);

alter table public.message_reactions enable row level security;

drop policy if exists "Members see reactions" on public.message_reactions;
create policy "Members see reactions" on public.message_reactions
  for select using (exists (select 1 from public.messages m where m.id = message_id));

drop policy if exists "People manage their own reactions" on public.message_reactions;
create policy "People manage their own reactions" on public.message_reactions
  for all using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Threads: a reply points at the message it answers. Pins: one message per
-- channel kept at the top (the weekend schedule, the gate code...).
alter table public.messages add column if not exists parent_id uuid references public.messages (id) on delete cascade;
create index if not exists messages_parent_idx on public.messages (parent_id);
alter table public.channels add column if not exists pinned_message_id uuid references public.messages (id) on delete set null;

-- Announcements: messages everyone is asked to confirm ("Got it"). The
-- confirmation is stored as a reaction with emoji 'ack'.
alter table public.messages drop constraint if exists messages_kind_check;
alter table public.messages add constraint messages_kind_check check (kind in ('user', 'system', 'announcement'));

-- A quick status for the day ("On site", "Off today"), cleared the next day.
alter table public.staff add column if not exists status_emoji text;
alter table public.staff add column if not exists status_text text;
alter table public.staff add column if not exists status_date date;

-- A task can belong to a retreat group (its prep list).
alter table public.tasks add column if not exists retreat_group_id uuid references public.retreat_groups (id) on delete set null;
create index if not exists tasks_retreat_group_idx on public.tasks (retreat_group_id);

-- ---------------------------------------------------------------------------
-- Chat hardening: writes must target a channel or message the writer can
-- see (so nobody posts into a direct message they're not in, or reacts to
-- another camp's messages), posts can't claim to be from someone else, and
-- the only change allowed to a posted message is linking a task.
-- ---------------------------------------------------------------------------
drop policy if exists "Members post in their camp" on public.messages;
create policy "Members post in their camp" on public.messages
  for insert with check (
    camp_id = public.user_camp_id()
    and (author_id is null or author_id = auth.uid())
    and exists (select 1 from public.channels c where c.id = channel_id and c.camp_id = messages.camp_id)
  );

revoke update on public.messages from anon, authenticated;
grant update (task_id) on public.messages to authenticated;

drop policy if exists "People manage their own reactions" on public.message_reactions;
create policy "People manage their own reactions" on public.message_reactions
  for all using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and exists (select 1 from public.messages m where m.id = message_id)
  );

drop policy if exists "People manage their own read markers" on public.channel_reads;
create policy "People manage their own read markers" on public.channel_reads
  for all using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and exists (select 1 from public.channels c where c.id = channel_id)
  );

-- Routines are director-only for writes too: the policy above checks the
-- role on existing rows but its WITH CHECK (used for inserts) didn't.
drop policy if exists "Directors manage their camp routines" on public.routines;
create policy "Directors manage their camp routines" on public.routines
  for all using (camp_id = public.user_camp_id() and public.is_camp_director())
  with check (camp_id = public.user_camp_id() and public.is_camp_director());

-- ---------------------------------------------------------------------------
-- calendar_accounts: one connected Google Calendar per camp. Confirmed
-- retreat groups are written to it as all-day events so everyone on staff
-- sees who is on site, and the dashboard lists what's coming up. The keys carry
-- only the calendar.events scope (no mail access) and live in google_tokens.
-- ---------------------------------------------------------------------------
create table if not exists public.calendar_accounts (
  camp_id uuid primary key references public.camps (id) on delete cascade,
  email text not null,
  calendar_id text not null default 'primary',
  connected_by uuid references auth.users (id) on delete set null,
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.calendar_accounts enable row level security;

-- Members see which calendar is connected; only directors remove it. Connecting
-- and syncing are done by the server after it checks the person's role.
drop policy if exists "Members manage their camp calendar account" on public.calendar_accounts;
drop policy if exists "Members refresh their camp calendar account" on public.calendar_accounts;
drop policy if exists "Directors connect a calendar" on public.calendar_accounts;
drop policy if exists "Members read their camp calendar account" on public.calendar_accounts;
create policy "Members read their camp calendar account" on public.calendar_accounts
  for select using (camp_id = public.user_camp_id());
drop policy if exists "Directors disconnect a calendar" on public.calendar_accounts;
create policy "Directors disconnect a calendar" on public.calendar_accounts
  for delete using (camp_id = public.user_camp_id() and public.is_camp_director());
revoke insert, update on public.calendar_accounts from anon, authenticated;

drop trigger if exists calendar_accounts_set_updated_at on public.calendar_accounts;
create trigger calendar_accounts_set_updated_at
  before update on public.calendar_accounts
  for each row execute procedure public.set_updated_at();

-- The calendar event a confirmed retreat group was written to.
alter table public.retreat_groups add column if not exists google_event_id text;

-- ---------------------------------------------------------------------------
-- google_tokens: the keys to a camp's Gmail and Calendar. Row level security is
-- on with no policies and every grant is removed, so only the server (service
-- role) can read or write them. Removing a connection removes its keys.
-- ---------------------------------------------------------------------------
create table if not exists public.google_tokens (
  camp_id uuid not null references public.camps (id) on delete cascade,
  service text not null check (service in ('gmail', 'calendar')),
  access_token text not null,
  refresh_token text not null,
  expires_at timestamptz not null,
  updated_at timestamptz not null default now(),
  primary key (camp_id, service)
);
alter table public.google_tokens enable row level security;
revoke all on public.google_tokens from anon, authenticated;

-- Databases made before this table kept the keys on the account rows.
do $$
declare s text;
begin
  foreach s in array array['gmail', 'calendar'] loop
    if exists (select 1 from information_schema.columns where table_schema = 'public'
               and table_name = s || '_accounts' and column_name = 'access_token') then
      execute format('insert into public.google_tokens (camp_id, service, access_token, refresh_token, expires_at)
        select camp_id, %L, access_token, refresh_token, expires_at from public.%I
        on conflict (camp_id, service) do nothing', s, s || '_accounts');
      execute format('alter table public.%I drop column access_token, drop column refresh_token, drop column expires_at',
        s || '_accounts');
    end if;
  end loop;
end $$;

create or replace function public.forget_google_tokens()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from public.google_tokens where camp_id = old.camp_id and service = tg_argv[0];
  return old;
end;
$$;
drop trigger if exists gmail_accounts_forget_tokens on public.gmail_accounts;
create trigger gmail_accounts_forget_tokens after delete on public.gmail_accounts
  for each row execute procedure public.forget_google_tokens('gmail');
drop trigger if exists calendar_accounts_forget_tokens on public.calendar_accounts;
create trigger calendar_accounts_forget_tokens after delete on public.calendar_accounts
  for each row execute procedure public.forget_google_tokens('calendar');

-- ---------------------------------------------------------------------------
-- Forwarded email: each camp has its own address. The mail provider posts what
-- arrives there to /api/inbound/email. inbound_address is the part before the
-- "@"; its random end keeps strangers from guessing it. Only the server sets it.
-- Gmail asks for its forwarding request to be confirmed: that link is kept here
-- until the director has used it.
-- ---------------------------------------------------------------------------
alter table public.camps add column if not exists inbound_address text;
alter table public.camps add column if not exists forwarding_confirm_url text;
alter table public.camps add column if not exists last_forwarded_at timestamptz;

create or replace function public.new_inbound_address(camp_name text)
returns text language sql volatile set search_path = public as $$
  select coalesce(
    nullif(trim(both '-' from left(regexp_replace(lower(coalesce(camp_name, '')), '[^a-z0-9]+', '-', 'g'), 30)), ''),
    'camp') || '-' || left(replace(gen_random_uuid()::text, '-', ''), 10);
$$;
create or replace function public.set_inbound_address()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.inbound_address is null then
    new.inbound_address := public.new_inbound_address(new.name);
  end if;
  return new;
end;
$$;
drop trigger if exists camps_set_inbound_address on public.camps;
create trigger camps_set_inbound_address before insert on public.camps
  for each row execute procedure public.set_inbound_address();
update public.camps set inbound_address = public.new_inbound_address(name) where inbound_address is null;
create unique index if not exists camps_inbound_address_idx on public.camps (inbound_address);

alter table public.email_drafts drop constraint if exists email_drafts_source_check;
alter table public.email_drafts add constraint email_drafts_source_check
  check (source in ('manual', 'gmail', 'forward'));
-- The provider may deliver the same email twice; the second copy is ignored.
alter table public.email_drafts add column if not exists inbound_message_id text;
create unique index if not exists email_drafts_inbound_message_idx
  on public.email_drafts (camp_id, inbound_message_id);

-- ---------------------------------------------------------------------------
-- Sensitive emails: which kinds of private detail kept an email away from the
-- AI, who handles those topics at this camp, and how long to keep the text.
-- ---------------------------------------------------------------------------
alter table public.email_drafts add column if not exists sensitive_kinds text[];
alter table public.email_drafts add column if not exists body_removed_at timestamptz;
-- Why an email has no written reply: the AI allowance ran out ('limit'), the AI
-- couldn't be reached ('failed'), or the camp's trial has ended ('paused').
alter table public.email_drafts add column if not exists draft_problem text;
alter table public.email_drafts drop constraint if exists email_drafts_draft_problem_check;
alter table public.email_drafts add constraint email_drafts_draft_problem_check
  check (draft_problem is null or draft_problem in ('limit', 'failed', 'paused'));

alter table public.camps add column if not exists health_contact text;
alter table public.camps add column if not exists dietary_contact text;
alter table public.camps add column if not exists billing_contact text;
alter table public.camps add column if not exists sensitive_retention_days int;
alter table public.camps drop constraint if exists camps_contacts_check;
alter table public.camps add constraint camps_contacts_check check (
  length(coalesce(health_contact, '')) <= 500 and length(coalesce(dietary_contact, '')) <= 500
  and length(coalesce(billing_contact, '')) <= 500);
alter table public.camps drop constraint if exists camps_sensitive_retention_check;
alter table public.camps add constraint camps_sensitive_retention_check
  check (sensitive_retention_days is null or sensitive_retention_days between 1 and 365);
grant update (health_contact, dietary_contact, billing_contact, sensitive_retention_days)
  on public.camps to authenticated;
-- Every director is shown this link, so only the server may set or clear it.
-- (An earlier version of this file allowed directors to.)
revoke update (forwarding_confirm_url) on public.camps from authenticated;

-- An email marked private stays marked: staff may add to the marks (rewriting a
-- reply checks the email again) but not remove them, or its text would never be
-- cleared. Directors and the server may.
create or replace function public.keep_private_marks()
returns trigger language plpgsql set search_path = public as $$
begin
  if auth.uid() is null or public.is_camp_director() then return new; end if;
  if tg_op = 'INSERT' then
    new.body_removed_at := null;
    return new;
  end if;
  new.body_removed_at := old.body_removed_at;
  if old.sensitive_kinds is not null and not coalesce(new.sensitive_kinds @> old.sensitive_kinds, false) then
    new.sensitive_kinds := (
      select array_agg(distinct kind)
      from unnest(old.sensitive_kinds || coalesce(new.sensitive_kinds, '{}')) as kind);
  end if;
  return new;
end;
$$;
drop trigger if exists email_drafts_keep_private_marks on public.email_drafts;
create trigger email_drafts_keep_private_marks before insert or update on public.email_drafts
  for each row execute procedure public.keep_private_marks();

-- Removes the text of sensitive emails once they're dealt with and the camp's
-- chosen number of days has passed. The row stays, so counts and the approval
-- record are still right. Runs daily, for one camp or (null) for all of them.
create or replace function public.remove_old_sensitive_text(p_camp uuid default null)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update public.email_drafts d
     set original_email = '', ai_draft = null, edited_draft = null, subject = null, body_removed_at = now()
    from public.camps c
   where c.id = d.camp_id
     and (p_camp is null or c.id = p_camp)
     and c.sensitive_retention_days is not null
     and d.sensitive_kinds is not null
     and d.body_removed_at is null
     and d.status <> 'pending'
     and coalesce(d.resolved_at, d.updated_at) < now() - make_interval(days => c.sensitive_retention_days);
  get diagnostics n = row_count;
  return n;
end;
$$;

-- ---------------------------------------------------------------------------
-- Approval record: who approved each reply, when, and whether they changed it.
-- The database fills these in itself, so nobody can approve in another
-- person's name or back-date it.
-- ---------------------------------------------------------------------------
alter table public.email_drafts add column if not exists resolved_at timestamptz;
alter table public.email_drafts add column if not exists approved_at timestamptz;
alter table public.email_drafts add column if not exists approved_by uuid references auth.users (id) on delete set null;
alter table public.email_drafts add column if not exists approved_by_name text;
alter table public.email_drafts add column if not exists edited_before_approval boolean;

create or replace function public.record_email_decision()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.status = old.status then
    -- Only the status changes the record. Losing the approver's login keeps the name.
    new.resolved_at := old.resolved_at;
    new.approved_at := old.approved_at;
    if new.approved_by is not null then new.approved_by := old.approved_by; end if;
    new.approved_by_name := old.approved_by_name;
    new.edited_before_approval := old.edited_before_approval;
  else
    new.resolved_at := case when new.status = 'pending' then null else now() end;
    if new.status = 'approved' then
      new.approved_at := now();
      new.approved_by := auth.uid();
      new.approved_by_name := (select full_name from public.profiles where id = auth.uid());
      new.edited_before_approval :=
        regexp_replace(coalesce(new.edited_draft, ''), '\s+', ' ', 'g')
        <> regexp_replace(coalesce(new.ai_draft, ''), '\s+', ' ', 'g');
    else
      new.approved_at := null;
      new.approved_by := null;
      new.approved_by_name := null;
      new.edited_before_approval := null;
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists email_drafts_record_decision on public.email_drafts;
create trigger email_drafts_record_decision before insert or update on public.email_drafts
  for each row execute procedure public.record_email_decision();

-- ---------------------------------------------------------------------------
-- ai_usage: how many replies the AI has written for each camp each day, so one
-- camp can't run up the bill. Members can read their own camp's count; only the
-- server can add to it.
-- ---------------------------------------------------------------------------
create table if not exists public.ai_usage (
  camp_id uuid not null references public.camps (id) on delete cascade,
  day date not null default current_date,
  drafts int not null default 0,
  primary key (camp_id, day)
);
alter table public.ai_usage enable row level security;
drop policy if exists "Members read their camp AI usage" on public.ai_usage;
create policy "Members read their camp AI usage" on public.ai_usage
  for select using (camp_id = public.user_camp_id());
revoke insert, update, delete on public.ai_usage from anon, authenticated;

-- Counts one more AI reply for the camp, or returns false when it has used up
-- today's or this month's allowance.
create or replace function public.claim_ai_draft(p_camp uuid, p_daily int, p_monthly int)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtext('ai:' || p_camp::text));
  if coalesce((select drafts from public.ai_usage where camp_id = p_camp and day = current_date), 0) >= p_daily
     or coalesce((select sum(drafts) from public.ai_usage
                  where camp_id = p_camp and day >= date_trunc('month', current_date)::date), 0) >= p_monthly then
    return false;
  end if;
  insert into public.ai_usage (camp_id, day, drafts) values (p_camp, current_date, 1)
  on conflict (camp_id, day) do update set drafts = ai_usage.drafts + 1;
  return true;
end;
$$;

-- These run with raised rights, so signed-in users can't call them.
revoke all on function public.claim_ai_draft(uuid, int, int) from public, anon, authenticated;
revoke all on function public.remove_old_sensitive_text(uuid) from public, anon, authenticated;
grant execute on function public.claim_ai_draft(uuid, int, int) to service_role;
grant execute on function public.remove_old_sensitive_text(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Staff access. A staff record is joined to the sign-in with the same email, so
-- tasks, messages, the under-18 rule and the end date reach the right person.
-- When someone's access has ended, or a director removes them, the database
-- itself stops showing them the camp.
-- ---------------------------------------------------------------------------
drop index if exists public.staff_profile_id_idx;
create unique index if not exists staff_one_login_idx on public.staff (profile_id) where profile_id is not null;

create or replace function public.user_camp_id()
returns uuid language sql security definer set search_path = public stable as $$
  select p.camp_id from public.profiles p
  where p.id = auth.uid()
    and (p.role = 'director' or not exists (
      select 1 from public.staff s
      where s.profile_id = p.id and s.camp_id = p.camp_id
        and s.access_ends < (now() at time zone 'America/Toronto')::date));
$$;

create or replace function public.link_staff_login()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.profile_id is not null and not exists (
    select 1 from public.profiles where id = new.profile_id and camp_id = new.camp_id) then
    new.profile_id := null;
  end if;
  if new.profile_id is null and new.email is not null then
    select p.id into new.profile_id
    from auth.users u join public.profiles p on p.id = u.id
    where lower(u.email) = lower(trim(new.email)) and p.camp_id = new.camp_id
      and not exists (select 1 from public.staff s where s.profile_id = p.id and s.id <> new.id)
    limit 1;
  end if;
  return new;
end;
$$;
drop trigger if exists staff_link_login on public.staff;
create trigger staff_link_login before insert or update on public.staff
  for each row execute procedure public.link_staff_login();

-- The other way round: the record was there first, then the person signed up.
create or replace function public.link_profile_to_staff()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.camp_id is not null then
    update public.staff set updated_at = now()
    where profile_id is null and camp_id = new.camp_id
      and lower(trim(email)) = (select lower(email) from auth.users where id = new.id);
  end if;
  return null;
end;
$$;
drop trigger if exists profiles_link_staff on public.profiles;
create trigger profiles_link_staff after insert or update of camp_id on public.profiles
  for each row execute procedure public.link_profile_to_staff();

-- Records made before this existed.
update public.staff set updated_at = updated_at where profile_id is null and email is not null;

-- Only directors add, change or delete staff records. Everyone else may set
-- only their own status for the day.
drop policy if exists "Members manage their camp staff" on public.staff;
drop policy if exists "Members read their camp staff" on public.staff;
create policy "Members read their camp staff" on public.staff
  for select using (camp_id = public.user_camp_id());
drop policy if exists "Directors manage their camp staff" on public.staff;
create policy "Directors manage their camp staff" on public.staff
  for all using (camp_id = public.user_camp_id() and public.is_camp_director())
  with check (camp_id = public.user_camp_id() and public.is_camp_director());
drop policy if exists "People set their own status" on public.staff;
create policy "People set their own status" on public.staff
  for update using (camp_id = public.user_camp_id() and profile_id = auth.uid())
  with check (camp_id = public.user_camp_id() and profile_id = auth.uid());

create or replace function public.keep_staff_record()
returns trigger language plpgsql set search_path = public as $$
declare own text[] := array['status_emoji', 'status_text', 'status_date', 'updated_at'];
begin
  -- Only for a signed-in person changing it directly, not the linking above.
  if current_user = 'authenticated' and not public.is_camp_director()
     and to_jsonb(new) - own <> to_jsonb(old) - own then
    raise exception 'Only directors can change staff records' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists staff_keep_record on public.staff;
create trigger staff_keep_record before update on public.staff
  for each row execute procedure public.keep_staff_record();

-- A director takes away someone's access. Their login stays, but it no longer
-- belongs to the camp. Returns false when there was nobody to remove.
create or replace function public.remove_member(p_user uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare camp uuid := public.user_camp_id();
begin
  if camp is null or not public.is_camp_director() then
    raise exception 'Only directors can remove people' using errcode = '42501';
  end if;
  update public.profiles set camp_id = null where id = p_user and camp_id = camp and role = 'staff';
  if not found then return false; end if;
  update public.staff set profile_id = null where profile_id = p_user and camp_id = camp;
  delete from public.camp_invites
  where camp_id = camp and lower(email) = (select lower(email) from auth.users where id = p_user);
  return true;
end;
$$;

-- Deleting a staff record ends that person's access too. Otherwise removing
-- someone whose access had ended would quietly let them back in.
create or replace function public.end_access_with_record()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.profiles set camp_id = null
  where id = old.profile_id and camp_id = old.camp_id and role = 'staff';
  if found then
    delete from public.camp_invites
    where camp_id = old.camp_id and lower(email) = (select lower(email) from auth.users where id = old.profile_id);
  end if;
  return null;
end;
$$;
drop trigger if exists staff_end_access on public.staff;
create trigger staff_end_access after delete on public.staff
  for each row execute procedure public.end_access_with_record();

-- Someone who already has a login but no camp joins by opening their invite
-- link while signed in. Returns false when the link isn't theirs to use.
drop trigger if exists camp_invites_join_existing on public.camp_invites;
drop function if exists public.join_existing_login();
create or replace function public.accept_invite(p_token uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare invite record;
begin
  select i.id, i.camp_id, i.role into invite
  from public.camp_invites i join auth.users u on lower(u.email) = lower(i.email)
  where u.id = auth.uid() and i.token = p_token and i.accepted_at is null
  for update of i;
  if not found then return false; end if;
  update public.profiles set camp_id = invite.camp_id, role = invite.role
  where id = auth.uid() and camp_id is null;
  if not found then return false; end if;
  update public.camp_invites set accepted_at = now() where id = invite.id;
  return true;
end;
$$;

-- ---------------------------------------------------------------------------
-- Chat safeguarding, enforced here and not only in the app: chats can't be
-- deleted, nobody opens a private chat with someone under 18, only directors
-- open channels or post announcements, and names on messages are the real ones.
-- ---------------------------------------------------------------------------
create or replace function public.can_message_directly(p_members uuid[])
returns boolean language sql security definer set search_path = public stable as $$
  select auth.uid() = any (p_members)
    and cardinality(p_members) = 2 and p_members[1] <> p_members[2]
    and (select count(*) from public.profiles where id = any (p_members) and camp_id = public.user_camp_id()) = 2
    and not exists (select 1 from public.staff where profile_id = any (p_members) and under_18);
$$;

drop policy if exists "Members use their camp channels" on public.channels;
drop policy if exists "Members see their camp channels" on public.channels;
create policy "Members see their camp channels" on public.channels
  for select using (camp_id = public.user_camp_id() and (kind <> 'direct' or auth.uid() = any (members)));
drop policy if exists "Members open allowed channels" on public.channels;
create policy "Members open allowed channels" on public.channels
  for insert with check (
    camp_id = public.user_camp_id()
    and case kind
      when 'direct' then public.can_message_directly(members)
      when 'retreat_group' then exists (
        select 1 from public.retreat_groups g where g.id = retreat_group_id and g.camp_id = channels.camp_id)
      else public.is_camp_director()
    end);
drop policy if exists "Members pin and archive" on public.channels;
create policy "Members pin and archive" on public.channels
  for update using (camp_id = public.user_camp_id() and (kind <> 'direct' or auth.uid() = any (members)))
  with check (camp_id = public.user_camp_id());
revoke update, delete on public.channels from anon, authenticated;
grant update (archived, pinned_message_id) on public.channels to authenticated;

drop policy if exists "Members post in their camp" on public.messages;
create policy "Members post in their camp" on public.messages
  for insert with check (
    camp_id = public.user_camp_id()
    and case when author_id is null then kind = 'system'
             else author_id = auth.uid() and (kind = 'user' or (kind = 'announcement' and public.is_camp_director())) end
    and exists (
      select 1 from public.channels c
      where c.id = channel_id and c.camp_id = messages.camp_id
        and (c.kind <> 'direct' or cardinality(c.members) = 1 or public.can_message_directly(c.members))));

create or replace function public.stamp_message_author()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;
  if new.author_id is null then
    new.author_name := 'Camp office';
  elsif new.author_id = auth.uid() then
    new.author_name := coalesce(
      (select nullif(trim(full_name), '') from public.profiles where id = auth.uid()),
      (select email from auth.users where id = auth.uid()), 'Staff');
  end if;
  return new;
end;
$$;
drop trigger if exists messages_stamp_author on public.messages;
create trigger messages_stamp_author before insert on public.messages
  for each row execute procedure public.stamp_message_author();

-- Nobody calls these directly. Triggers still run them.
alter function public.set_updated_at() set search_path = public;
revoke all on function public.handle_new_user(), public.forget_google_tokens(), public.record_email_decision(),
  public.link_staff_login(), public.link_profile_to_staff(),
  public.end_access_with_record(), public.stamp_message_author()
  from public, anon, authenticated;
revoke all on function public.remove_member(uuid), public.accept_invite(uuid), public.can_message_directly(uuid[]) from public, anon;
grant execute on function public.remove_member(uuid), public.accept_invite(uuid), public.can_message_directly(uuid[]) to authenticated;

-- ---------------------------------------------------------------------------
-- The parent inbox. Parents write about health, payments and family matters, so
-- only directors, and the staff a director has chosen, can open it.
-- ---------------------------------------------------------------------------
alter table public.profiles add column if not exists inbox_access boolean not null default false;

create or replace function public.can_read_inbox()
returns boolean language sql security definer set search_path = public stable as $$
  select public.user_camp_id() is not null and exists (
    select 1 from public.profiles where id = auth.uid() and (role = 'director' or inbox_access));
$$;

drop policy if exists "Members manage their camp email drafts" on public.email_drafts;
drop policy if exists "Chosen people manage their camp email drafts" on public.email_drafts;
create policy "Chosen people manage their camp email drafts" on public.email_drafts
  for all to authenticated using (camp_id = public.user_camp_id() and public.can_read_inbox())
  with check (camp_id = public.user_camp_id() and public.can_read_inbox());

-- A director lets someone open the inbox, or stops them. Returns false when
-- there was nobody to change.
create or replace function public.set_inbox_access(p_user uuid, p_allowed boolean)
returns boolean language plpgsql security definer set search_path = public as $$
declare camp uuid := public.user_camp_id();
begin
  if camp is null or not public.is_camp_director() then
    raise exception 'Only directors can choose who opens the inbox' using errcode = '42501';
  end if;
  update public.profiles set inbox_access = coalesce(p_allowed, false)
  where id = p_user and camp_id = camp and role = 'staff';
  return found;
end;
$$;

-- Leaving a camp gives up its inbox, so being invited back doesn't restore it.
create or replace function public.forget_inbox_access()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.camp_id is distinct from old.camp_id then new.inbox_access := false; end if;
  return new;
end;
$$;
drop trigger if exists profiles_forget_inbox on public.profiles;
create trigger profiles_forget_inbox before update on public.profiles
  for each row execute procedure public.forget_inbox_access();

revoke all on function public.can_read_inbox(), public.set_inbox_access(uuid, boolean) from public, anon;
grant execute on function public.can_read_inbox(), public.set_inbox_access(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- push_subscriptions: the phones and computers people turned notifications on
-- from. The address and keys let a server send to that device, so nobody signed
-- in can read them, not even their own: they are saved through a function, and
-- only the server looks them up.
-- ---------------------------------------------------------------------------
create table if not exists public.push_subscriptions (
  endpoint text primary key,
  camp_id uuid not null references public.camps (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  p256dh text not null check (length(p256dh) <= 200),
  auth text not null check (length(auth) <= 200),
  created_at timestamptz not null default now(),
  -- Only the browsers' own delivery services, so the server can't be sent elsewhere.
  constraint push_subscriptions_endpoint_check check (length(endpoint) <= 1000 and endpoint ~
    '^https://(fcm\.googleapis\.com|([a-z0-9-]+\.)+push\.apple\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)+notify\.windows\.com)/')
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);
create index if not exists push_subscriptions_camp_idx on public.push_subscriptions (camp_id);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;

-- A device belongs to whoever is signed in on it now. Keeps the ten newest.
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns boolean language plpgsql security definer set search_path = public as $$
declare camp uuid := public.user_camp_id();
begin
  if camp is null then return false; end if;
  insert into public.push_subscriptions (endpoint, camp_id, user_id, p256dh, auth)
  values (p_endpoint, camp, auth.uid(), p_p256dh, p_auth)
  on conflict (endpoint) do update
    set camp_id = excluded.camp_id, user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth;
  delete from public.push_subscriptions where user_id = auth.uid() and endpoint in (
    select endpoint from public.push_subscriptions where user_id = auth.uid() and endpoint <> p_endpoint
    order by created_at desc offset 9);
  return true;
end;
$$;

-- The devices to send to: only people who still belong to the camp and whose
-- access hasn't ended and, for the inbox, only those who can open it.
create or replace function public.push_targets(p_camp uuid, p_people uuid[], p_inbox boolean)
returns table (user_id uuid, endpoint text, p256dh text, auth text)
language sql security definer set search_path = public stable as $$
  select d.user_id, d.endpoint, d.p256dh, d.auth
  from public.push_subscriptions d
  join public.profiles p on p.id = d.user_id and p.camp_id = d.camp_id
  where d.camp_id = p_camp
    and (p_people is null or d.user_id = any (p_people))
    and (not p_inbox or p.role = 'director' or p.inbox_access)
    and (p.role = 'director' or not exists (
      select 1 from public.staff s
      where s.profile_id = p.id and s.camp_id = p.camp_id
        and s.access_ends < (now() at time zone 'America/Toronto')::date));
$$;

revoke all on function public.save_push_subscription(text, text, text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text) to authenticated;
revoke all on function public.push_targets(uuid, uuid[], boolean) from public, anon, authenticated;
grant execute on function public.push_targets(uuid, uuid[], boolean) to service_role;

-- ---------------------------------------------------------------------------
-- TRUNCATE ignores row level security, so nobody signed in may hold it, on
-- these tables or on any added later.
-- ---------------------------------------------------------------------------
revoke truncate, references, trigger on all tables in schema public from anon, authenticated;
alter default privileges in schema public revoke truncate, references, trigger on tables from anon, authenticated;

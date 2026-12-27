-- Google keys, forwarding addresses, the approval record, AI limits, removing
-- sensitive text, and deleting a camp. Runs after rls.test.sql and uses its
-- camps A and B, director A (…001) and staff A (…002).

-- ------------------------------------------------ nobody may empty a table
do $$
begin
  if exists (select 1 from information_schema.table_privileges
             where table_schema = 'public' and grantee in ('anon', 'authenticated')
               and privilege_type = 'TRUNCATE' and table_name not like '\_%') then
    raise exception 'a signed-in role still holds TRUNCATE';
  end if;
end $$;

-- ------------------------------------------------ fixtures
insert into public.calendar_accounts (camp_id, email) select camp_b, 'cal-b@example.com' from public._ids;
insert into public.calendar_accounts (camp_id, email) select camp_a, 'cal-a@example.com' from public._ids;
insert into public.gmail_accounts (camp_id, email) select camp_a, 'gmail-a@example.com' from public._ids;
insert into public.google_tokens (camp_id, service, access_token, refresh_token, expires_at)
select c, s, 'tok', 'ref', now() from public._ids, unnest(array[camp_a, camp_b]) c, unnest(array['gmail', 'calendar']) s;
insert into public.email_drafts (id, camp_id, original_email, ai_draft, edited_draft, subject, sensitive_kinds)
select 'eeeeeeee-0000-0000-0000-000000000001'::uuid, camp_a, 'private words', 'Hello  there', 'Hello there', 'safe-a', array['medical'] from public._ids;
insert into public.email_drafts (id, camp_id, original_email, ai_draft, edited_draft)
select 'eeeeeeee-0000-0000-0000-000000000002'::uuid, camp_a, 'plain words', 'Hello', 'Hello, changed' from public._ids;

create function public._safe_checks(who text, is_director boolean) returns void language plpgsql as $$
declare n int; b uuid := (select camp_b from public._ids); a uuid := (select camp_a from public._ids);
begin
  begin
    perform 1 from public.google_tokens;
    raise exception '% can read Google keys', who;
  exception when insufficient_privilege then null; end;
  begin
    truncate public.campers cascade;
    raise exception '% emptied campers', who;
  exception when insufficient_privilege then null; end;

  if (select count(*) from public.calendar_accounts) <> 1 or (select count(*) from public.gmail_accounts) <> 1 then
    raise exception '% should see exactly their own two connections', who;
  end if;
  begin
    insert into public.calendar_accounts (camp_id, email) values (a, 'x@example.com')
    on conflict (camp_id) do update set email = excluded.email;
    raise exception '% repointed the calendar directly', who;
  exception when insufficient_privilege then null; end;
  begin
    update public.gmail_accounts set email = 'x@example.com';
    raise exception '% repointed Gmail directly', who;
  exception when insufficient_privilege then null; end;
  if not is_director then
    delete from public.gmail_accounts;
    get diagnostics n = row_count;
    if n <> 0 then raise exception 'staff disconnected Gmail'; end if;
    delete from public.calendar_accounts;
    get diagnostics n = row_count;
    if n <> 0 then raise exception 'staff disconnected the calendar'; end if;
    update public.camps set health_contact = 'staff@example.com';
    get diagnostics n = row_count;
    if n <> 0 then raise exception 'staff changed who handles health questions'; end if;
  end if;

  if exists (select 1 from public.camps where id = b) then raise exception '% can see camp B''s address', who; end if;
  begin
    update public.camps set inbound_address = 'taken' where id = a;
    raise exception '% changed the forwarding address', who;
  exception when insufficient_privilege then null; end;
  begin
    update public.camps set forwarding_confirm_url = 'https://evil.example' where id = a;
    raise exception '% set the link directors are asked to press', who;
  exception when insufficient_privilege then null; end;

  if exists (select 1 from public.ai_usage where camp_id = b) then raise exception '% can see camp B AI usage', who; end if;
  begin
    delete from public.ai_usage;
    raise exception '% reset the AI count', who;
  exception when insufficient_privilege then null; end;
  begin
    perform public.claim_ai_draft(b, 100, 100);
    raise exception '% used up camp B''s AI allowance', who;
  exception when insufficient_privilege then null; end;
  begin
    perform public.remove_old_sensitive_text(b);
    raise exception '% removed text in camp B', who;
  exception when insufficient_privilege then null; end;
end $$;

-- ------------------------------------------------ AI allowance (server only)
do $$
declare a uuid := (select camp_a from public._ids); b uuid := (select camp_b from public._ids);
begin
  if not public.claim_ai_draft(b, 2, 100) or not public.claim_ai_draft(b, 2, 100) then
    raise exception 'camp B was refused within its allowance';
  end if;
  if public.claim_ai_draft(b, 2, 100) then raise exception 'the daily limit did not hold'; end if;
  if public.claim_ai_draft(b, 100, 2) then raise exception 'the monthly limit did not hold'; end if;
  if not public.claim_ai_draft(a, 2, 100) then raise exception 'camp B''s use counted against camp A'; end if;
end $$;

begin;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000002';
select public._safe_checks('staff A', false);

-- Approving: the record names the person signed in, whatever they claim.
update public.email_drafts set status = 'approved', approved_by = 'aaaaaaaa-0000-0000-0000-000000000001',
  approved_by_name = 'Dir A', approved_at = '2020-01-01', edited_before_approval = true
where id = 'eeeeeeee-0000-0000-0000-000000000001';
update public.email_drafts set status = 'approved' where id = 'eeeeeeee-0000-0000-0000-000000000002';
update public.email_drafts set approved_at = '2020-01-01', approved_by_name = 'Someone else'
where id = 'eeeeeeee-0000-0000-0000-000000000002';

-- Staff can't unmark a private email to keep its text from being cleared.
update public.email_drafts set sensitive_kinds = null, body_removed_at = now()
where id = 'eeeeeeee-0000-0000-0000-000000000001';
do $$
declare d record;
begin
  select * into d from public.email_drafts where id = 'eeeeeeee-0000-0000-0000-000000000001';
  if d.sensitive_kinds is distinct from array['medical'] or d.body_removed_at is not null then
    raise exception 'staff unmarked a private email: %', d;
  end if;
  -- Checking the email again may still add a kind.
  update public.email_drafts set sensitive_kinds = array['payment'] where id = d.id;
  select * into d from public.email_drafts where id = d.id;
  if not (d.sensitive_kinds @> array['medical', 'payment']) then raise exception 'a new kind was lost: %', d; end if;
end $$;
commit;

do $$
declare d record;
begin
  select * into d from public.email_drafts where id = 'eeeeeeee-0000-0000-0000-000000000001';
  if d.approved_by <> 'aaaaaaaa-0000-0000-0000-000000000002' or d.approved_by_name <> 'Staff A'
     or d.approved_at < now() - interval '1 minute' or d.edited_before_approval then
    raise exception 'the approval record could be faked: %', d;
  end if;
  select * into d from public.email_drafts where id = 'eeeeeeee-0000-0000-0000-000000000002';
  if d.approved_by_name <> 'Staff A' or d.approved_at < now() - interval '1 minute' or not d.edited_before_approval then
    raise exception 'the approval record was changed later, or missed an edit: %', d;
  end if;
end $$;

-- ------------------------------------------------ removing sensitive text
do $$
declare d record; a uuid := (select camp_a from public._ids);
begin
  perform public.remove_old_sensitive_text(null);
  if (select original_email from public.email_drafts where id = 'eeeeeeee-0000-0000-0000-000000000001') = '' then
    raise exception 'text was removed for a camp that did not ask for it';
  end if;
  update public.camps set sensitive_retention_days = 7 where id = a;
  perform public.remove_old_sensitive_text(null);
  if (select original_email from public.email_drafts where id = 'eeeeeeee-0000-0000-0000-000000000001') = '' then
    raise exception 'text was removed too early';
  end if;
  alter table public.email_drafts disable trigger email_drafts_record_decision;
  update public.email_drafts set resolved_at = now() - interval '8 days' where camp_id = a;
  alter table public.email_drafts enable trigger email_drafts_record_decision;
  if public.remove_old_sensitive_text(null) <> 1 then raise exception 'expected exactly one email to be cleared'; end if;
  select * into d from public.email_drafts where id = 'eeeeeeee-0000-0000-0000-000000000001';
  if d.original_email <> '' or d.subject is not null or d.edited_draft is not null or d.approved_by_name <> 'Staff A' then
    raise exception 'sensitive text or the approval record is wrong after removal';
  end if;
  if (select original_email from public.email_drafts where id = 'eeeeeeee-0000-0000-0000-000000000002') = '' then
    raise exception 'an ordinary email lost its text';
  end if;
end $$;

-- ------------------------------------------------ director: may disconnect
begin;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
select public._safe_checks('director A', true);
delete from public.gmail_accounts;
commit;
do $$
begin
  if exists (select 1 from public.google_tokens, public._ids where camp_id = camp_a and service = 'gmail') then
    raise exception 'Gmail keys were kept after disconnecting';
  end if;
  if (select count(*) from public.google_tokens) <> 3 then raise exception 'the wrong keys were removed'; end if;
  if (select count(distinct inbound_address) from public.camps) <> (select count(*) from public.camps) then
    raise exception 'every camp needs its own forwarding address';
  end if;
end $$;

-- ------------------------------------------------ deleting a camp (server)
create table public._b_counts (tbl text, n bigint);
do $$
declare t record; n bigint; a uuid := (select camp_a from public._ids); b uuid := (select camp_b from public._ids);
begin
  for t in select table_name from information_schema.columns where table_schema = 'public' and column_name = 'camp_id'
           and table_name not like '\_%' loop
    execute format('select count(*) from public.%I where camp_id = $1', t.table_name) into n using b;
    insert into public._b_counts values (t.table_name, n);
  end loop;
  delete from public.camps where id = a;
  delete from auth.users where id in ('aaaaaaaa-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000002');
  for t in select tbl, _b_counts.n as before from public._b_counts loop
    execute format('select count(*) from public.%I where camp_id = $1', t.tbl) into n using a;
    if n <> 0 then raise exception 'camp A left % rows in %', n, t.tbl; end if;
    execute format('select count(*) from public.%I where camp_id = $1', t.tbl) into n using b;
    if n <> t.before then raise exception 'deleting camp A changed camp B''s %', t.tbl; end if;
  end loop;
end $$;

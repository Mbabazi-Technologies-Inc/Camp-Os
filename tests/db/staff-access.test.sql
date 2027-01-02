-- Who still has access, and the chat safeguards. Runs last, with its own camps:
-- camp C (a director, a summer counsellor, someone under 18) and camp D.
insert into auth.users (id, email, raw_user_meta_data) values
  ('cccccccc-0000-0000-0000-000000000001', 'dir-c@example.com', '{"camp_name":"Camp C","full_name":"Dir C"}'),
  ('dddddddd-0000-0000-0000-000000000001', 'dir-d@example.com', '{"camp_name":"Camp D","full_name":"Dir D"}');
create table public._cd as select
  (select camp_id from public.profiles where id = 'cccccccc-0000-0000-0000-000000000001') as c,
  (select camp_id from public.profiles where id = 'dddddddd-0000-0000-0000-000000000001') as d;
grant select on public._cd to authenticated;

create function public._as(who uuid) returns void language sql as $$
  select set_config('request.jwt.claim.sub', who::text, true) $$;
create function public._refused(what text, statement text) returns void language plpgsql as $$
begin
  begin execute statement; exception when insufficient_privilege then return; end;
  raise exception 'allowed: %', what;
end $$;

-- Staff records first, then the invites and sign-ups: they must be joined up.
begin;
set local role authenticated;
select public._as('cccccccc-0000-0000-0000-000000000001');
insert into public.staff (camp_id, first_name, last_name, email, season, access_ends, under_18) values
  ((select c from public._cd), 'Sam', 'Summer', 'Sam@example.com ', 'summer', current_date + 30, false),
  ((select c from public._cd), 'Toni', 'Teen', 'teen@example.com', 'summer', current_date + 30, true);
insert into public.camp_invites (camp_id, email) values
  ((select c from public._cd), 'sam@example.com'), ((select c from public._cd), 'teen@example.com');
insert into public.channels (camp_id, name) values ((select c from public._cd), 'office');
insert into public.campers (camp_id, first_name, last_name) values ((select c from public._cd), 'Cam', 'Per');
commit;

-- Knowing an invited address is not enough to join: it takes the link's token too.
insert into auth.users (id, email, raw_user_meta_data) values
  ('eeeeeeee-0000-0000-0000-000000000001', 'sam@example.com', '{"camp_name":"Not Sam"}'),
  ('eeeeeeee-0000-0000-0000-000000000002', 'SAM@example.com', '{"invite_token":"not-a-token"}');
insert into auth.users (id, email, raw_user_meta_data)
select 'eeeeeeee-0000-0000-0000-000000000003', 'someone-else@example.com', jsonb_build_object('invite_token', token)
from public.camp_invites where email = 'sam@example.com';
do $$ begin
  if (select count(*) from public.profiles where id::text like 'eeeeeeee-%' and camp_id is null and role = 'staff') <> 3 then
    raise exception 'an address or a token on its own let someone into a camp';
  end if;
  if exists (select 1 from public.camp_invites where email = 'sam@example.com' and accepted_at is not null) then
    raise exception 'a failed sign-up used up the invite';
  end if;
end $$;
create table public._token as select email, token from public.camp_invites where email in ('sam@example.com', 'teen@example.com');
grant select on public._token to authenticated;
begin;
set local role authenticated;
select public._as('eeeeeeee-0000-0000-0000-000000000003');
do $$ begin
  if public.accept_invite((select token from public._token where email = 'sam@example.com')) then
    raise exception 'an invite link worked for another address';
  end if;
  if exists (select 1 from public.camp_invites) then raise exception 'someone with no camp can read invites'; end if;
end $$;
commit;
begin;
set local role authenticated;
select public._as('eeeeeeee-0000-0000-0000-000000000001');
do $$ begin
  if public.accept_invite(gen_random_uuid()) then raise exception 'a made-up token let someone in'; end if;
end $$;
commit;
delete from auth.users where id::text like 'eeeeeeee-%';

insert into auth.users (id, email, raw_user_meta_data)
select 'cccccccc-0000-0000-0000-000000000002', email, jsonb_build_object('full_name', 'Sam Summer', 'invite_token', token)
from public._token where email = 'sam@example.com';
insert into auth.users (id, email, raw_user_meta_data)
select 'cccccccc-0000-0000-0000-000000000003', email, jsonb_build_object('full_name', 'Toni Teen', 'invite_token', token)
from public._token where email = 'teen@example.com';
-- A link works once.
insert into auth.users (id, email, raw_user_meta_data)
select 'eeeeeeee-0000-0000-0000-000000000004', 'teen@example.com', jsonb_build_object('invite_token', token)
from public._token where email = 'teen@example.com';
do $$ begin
  if (select camp_id from public.profiles where id = 'eeeeeeee-0000-0000-0000-000000000004') is not null then
    raise exception 'a used invite link worked again';
  end if;
end $$;
delete from auth.users where id = 'eeeeeeee-0000-0000-0000-000000000004';
do $$ begin
  if (select count(*) from public.staff where first_name in ('Sam', 'Toni') and profile_id is not null) <> 2 then
    raise exception 'staff records were not joined to their sign-ins';
  end if;
end $$;

-- What a counsellor may and may not do.
begin;
set local role authenticated;
select public._as('cccccccc-0000-0000-0000-000000000002');
do $$
declare c uuid := (select c from public._cd); office uuid := (select id from public.channels where name = 'office'); n int;
begin
  if (select count(*) from public.campers) <> 1 then raise exception 'current staff cannot see their camp'; end if;
  update public.staff set status_text = 'At the lake', status_date = current_date where profile_id = auth.uid();
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'staff cannot set their own status'; end if;
  perform public._refused('extending own access', 'update public.staff set access_ends = null where profile_id = auth.uid()');
  perform public._refused('adding a staff record', format('insert into public.staff (camp_id, first_name, last_name) values (%L, ''X'', ''Y'')', c));
  update public.staff set under_18 = false where first_name = 'Toni';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'staff changed who is under 18'; end if;
  delete from public.staff;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'staff deleted a staff record'; end if;

  perform public._refused('deleting a chat', 'delete from public.channels');
  perform public._refused('renaming a chat', 'update public.channels set name = ''x''');
  perform public._refused('opening a channel', format('insert into public.channels (camp_id, name) values (%L, ''mine'')', c));
  perform public._refused('a private chat with someone under 18', format(
    'insert into public.channels (camp_id, name, kind, members) values (%L, ''dm-1'', ''direct'', array[auth.uid(), ''cccccccc-0000-0000-0000-000000000003''::uuid])', c));
  perform public._refused('a private chat with another camp', format(
    'insert into public.channels (camp_id, name, kind, members) values (%L, ''dm-2'', ''direct'', array[auth.uid(), ''dddddddd-0000-0000-0000-000000000001''::uuid])', c));
  perform public._refused('a private chat between two other people', format(
    'insert into public.channels (camp_id, name, kind, members) values (%L, ''dm-3'', ''direct'', array[''cccccccc-0000-0000-0000-000000000001''::uuid, ''cccccccc-0000-0000-0000-000000000003''::uuid])', c));
  insert into public.channels (camp_id, name, kind, members)
  values (c, 'dm-ok', 'direct', array[auth.uid(), 'cccccccc-0000-0000-0000-000000000001'::uuid]);

  perform public._refused('an announcement from staff', format(
    'insert into public.messages (camp_id, channel_id, author_id, kind, body) values (%L, %L, auth.uid(), ''announcement'', ''x'')', c, office));
  perform public._refused('an unsigned message', format(
    'insert into public.messages (camp_id, channel_id, author_name, body) values (%L, %L, ''Dir C'', ''x'')', c, office));
  perform public._refused('a made-up camp office notice', format(
    'insert into public.messages (camp_id, channel_id, author_name, kind, body) values (%L, %L, ''Camp office'', ''system'', ''x'')', c, office));
  perform public._refused('a signed camp office notice', format(
    'insert into public.messages (camp_id, channel_id, author_id, kind, body) values (%L, %L, auth.uid(), ''system'', ''x'')', c, office));
  insert into public.messages (camp_id, channel_id, author_id, author_name, body) values (c, office, auth.uid(), 'Dir C', 'named');
  if (select author_name from public.messages where body = 'named') <> 'Sam Summer' then
    raise exception 'staff posted under another name';
  end if;
  if exists (select 1 from public.camp_invites) then raise exception 'staff can read invite links'; end if;
  perform public._refused('staff removing someone', 'select public.remove_member(''cccccccc-0000-0000-0000-000000000003'')');
end $$;
commit;

-- The app's own server still posts "Camp office" notices.
begin;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
insert into public.messages (camp_id, channel_id, author_name, kind, body)
select c, (select id from public.channels where name = 'office' and camp_id = c), 'Camp office', 'system', 'from the server' from public._cd;
commit;
do $$ begin
  if (select author_name from public.messages where body = 'from the server' and kind = 'system') is distinct from 'Camp office' then
    raise exception 'the server could not post a camp office notice';
  end if;
end $$;

-- The parent inbox: closed to staff until their own director opens it.
insert into public.email_drafts (camp_id, original_email, subject) select c, 'from a parent', 'C mail' from public._cd;
begin;
set local role authenticated;
select public._as('cccccccc-0000-0000-0000-000000000002');
do $$
declare n int;
begin
  if exists (select 1 from public.email_drafts) then raise exception 'staff can read parent emails'; end if;
  update public.email_drafts set status = 'approved';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'staff changed a parent email'; end if;
  delete from public.email_drafts;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'staff deleted a parent email'; end if;
  perform public._refused('staff adding an email', format(
    'insert into public.email_drafts (camp_id, original_email) values (%L, ''x'')', (select c from public._cd)));
  perform public._refused('staff letting themselves in', 'select public.set_inbox_access(auth.uid(), true)');
  perform public._refused('staff marking their own sign-in', 'update public.profiles set inbox_access = true where id = auth.uid()');
end $$;
commit;
begin;
set local role authenticated;
select public._as('dddddddd-0000-0000-0000-000000000001');
do $$ begin
  if public.set_inbox_access('cccccccc-0000-0000-0000-000000000002', true) then raise exception 'director D opened camp C''s inbox'; end if;
  if exists (select 1 from public.email_drafts where subject = 'C mail') then raise exception 'director D reads camp C mail'; end if;
end $$;
commit;
begin;
set local role authenticated;
select public._as('cccccccc-0000-0000-0000-000000000001');
do $$ begin
  if not exists (select 1 from public.email_drafts where subject = 'C mail') then raise exception 'a director cannot read the inbox'; end if;
  if not public.set_inbox_access('cccccccc-0000-0000-0000-000000000002', true)
     or not public.set_inbox_access('cccccccc-0000-0000-0000-000000000003', true) then
    raise exception 'a director could not open the inbox to staff';
  end if;
end $$;
commit;
begin;
set local role authenticated;
select public._as('cccccccc-0000-0000-0000-000000000002');
do $$ begin
  if (select count(*) from public.email_drafts) <> 1 then raise exception 'chosen staff cannot read the inbox, or see too much'; end if;
end $$;
commit;

-- Notifications: people save only their own device, nobody signed in can read
-- the list, and each notice goes only to people who still have access.
begin;
set local role authenticated;
select public._as('cccccccc-0000-0000-0000-000000000002');
do $$ begin
  if not public.save_push_subscription('https://fcm.googleapis.com/fcm/send/sam', 'k', 'a') then raise exception 'device not saved'; end if;
  begin
    perform public.save_push_subscription('https://evil.example/fcm.googleapis.com/', 'k', 'a');
    raise exception 'an address outside the delivery services was saved';
  exception when check_violation then null; end;
  perform public._refused('reading devices', 'select * from public.push_subscriptions');
  perform public._refused('deleting devices directly', 'delete from public.push_subscriptions');
  perform public._refused('looking up who to notify', 'select * from public.push_targets(null, null, false)');
end $$;
select public._as('cccccccc-0000-0000-0000-000000000003');
select public.save_push_subscription('https://web.push.apple.com/toni', 'k', 'a');
select public._as('dddddddd-0000-0000-0000-000000000001');
select public.save_push_subscription('https://fcm.googleapis.com/fcm/send/dir-d', 'k', 'a');
commit;
do $$
declare c uuid := (select c from public._cd); sam uuid := 'cccccccc-0000-0000-0000-000000000002';
begin
  if (select count(*) from public.push_targets(c, null, false)) <> 2 then raise exception 'camp C should reach its own two devices'; end if;
  if (select count(*) from public.push_targets(c, array[sam, 'dddddddd-0000-0000-0000-000000000001'::uuid], false)) <> 1 then
    raise exception 'a notice reached the wrong people or another camp';
  end if;
  update public.profiles set inbox_access = false where id = 'cccccccc-0000-0000-0000-000000000003';
  if (select array_agg(user_id) from public.push_targets(c, null, true)) <> array[sam] then
    raise exception 'an inbox notice reached someone who cannot open the inbox';
  end if;
  update public.profiles set inbox_access = true where id = 'cccccccc-0000-0000-0000-000000000003';
  update public.staff set access_ends = current_date - 5 where first_name = 'Sam';
  if exists (select 1 from public.push_targets(c, array[sam], false)) then raise exception 'someone whose access ended was notified'; end if;
  update public.staff set access_ends = current_date + 30 where first_name = 'Sam';
end $$;
-- A shared device belongs to whoever is signed in on it now.
begin;
set local role authenticated;
select public._as('cccccccc-0000-0000-0000-000000000003');
select public.save_push_subscription('https://fcm.googleapis.com/fcm/send/sam', 'k', 'a');
commit;
do $$ begin
  if exists (select 1 from public.push_subscriptions where user_id = 'cccccccc-0000-0000-0000-000000000002') then
    raise exception 'a shared device still notifies the person who left it';
  end if;
end $$;

-- Another camp's director can't remove camp C's people or see its staff.
begin;
set local role authenticated;
select public._as('dddddddd-0000-0000-0000-000000000001');
do $$ begin
  if public.remove_member('cccccccc-0000-0000-0000-000000000002') then raise exception 'removed another camp''s person'; end if;
  if exists (select 1 from public.staff where first_name = 'Sam') then raise exception 'director D sees camp C staff'; end if;
  perform public._refused('adding staff to camp C', format(
    'insert into public.staff (camp_id, first_name, last_name) values (%L, ''X'', ''Y'')', (select c from public._cd)));
end $$;
commit;

-- Access ends the day after access_ends, and comes back if a director extends it.
update public.staff set access_ends = (now() at time zone 'America/Toronto')::date where first_name = 'Sam';
begin;
set local role authenticated;
select public._as('cccccccc-0000-0000-0000-000000000002');
do $$ begin
  if (select count(*) from public.campers) <> 1 then raise exception 'access ended before the last day was over'; end if;
end $$;
commit;
update public.staff set access_ends = (now() at time zone 'America/Toronto')::date - 1 where first_name = 'Sam';
begin;
set local role authenticated;
select public._as('cccccccc-0000-0000-0000-000000000002');
do $$ begin
  if exists (select 1 from public.campers) or exists (select 1 from public.camps) or exists (select 1 from public.messages)
     or exists (select 1 from public.staff) or exists (select 1 from public.email_drafts) then
    raise exception 'someone whose access ended still sees the camp';
  end if;
end $$;
commit;

-- Deleting that record must not let them back in. Removing the other person works too.
begin;
set local role authenticated;
select public._as('cccccccc-0000-0000-0000-000000000001');
delete from public.staff where first_name = 'Sam';
do $$ begin
  if not public.remove_member('cccccccc-0000-0000-0000-000000000003') then raise exception 'director could not remove staff'; end if;
  if public.remove_member('cccccccc-0000-0000-0000-000000000001') then raise exception 'a director was removed'; end if;
end $$;
commit;
do $$
declare who uuid;
begin
  foreach who in array array['cccccccc-0000-0000-0000-000000000002', 'cccccccc-0000-0000-0000-000000000003']::uuid[] loop
    if (select camp_id from public.profiles where id = who) is not null then raise exception 'removed person kept their camp'; end if;
  end loop;
  if (select count(*) from public.messages where body = 'named') <> 1 then raise exception 'their messages were lost'; end if;
end $$;

-- Inviting them again changes nothing until they open the new link. The old one is dead.
-- A director with a camp of their own can't use it either.
begin;
set local role authenticated;
select public._as('cccccccc-0000-0000-0000-000000000001');
insert into public.camp_invites (camp_id, email) values ((select c from public._cd), 'teen@example.com');
commit;
do $$ begin
  if (select camp_id from public.profiles where id = 'cccccccc-0000-0000-0000-000000000003') is not null then
    raise exception 'an invite let someone in before they opened its link';
  end if;
end $$;
create table public._again as select token from public.camp_invites where email = 'teen@example.com';
grant select on public._again to authenticated;
begin;
set local role authenticated;
select public._as('dddddddd-0000-0000-0000-000000000001');
do $$ begin
  if public.accept_invite((select token from public._again)) then raise exception 'director D used camp C''s invite'; end if;
end $$;
commit;
begin;
set local role authenticated;
select public._as('cccccccc-0000-0000-0000-000000000003');
do $$ begin
  if public.accept_invite((select token from public._token where email = 'teen@example.com')) then raise exception 'an old link still works'; end if;
  if not public.accept_invite((select token from public._again)) then raise exception 'the invited person could not join'; end if;
  if public.accept_invite((select token from public._again)) then raise exception 'an invite link worked twice'; end if;
end $$;
commit;
do $$ begin
  if (select camp_id from public.profiles where id = 'cccccccc-0000-0000-0000-000000000003') is distinct from (select c from public._cd)
     or (select profile_id from public.staff where first_name = 'Toni') is distinct from 'cccccccc-0000-0000-0000-000000000003'::uuid then
    raise exception 'inviting someone again did not restore their access';
  end if;
  if (select inbox_access from public.profiles where id = 'cccccccc-0000-0000-0000-000000000003') then
    raise exception 'inviting someone again also gave them back the inbox';
  end if;
end $$;

-- Deleting a whole camp still works when its staff records are joined to sign-ins.
do $$ begin
  delete from public.camps where id = (select c from public._cd);
  if exists (select 1 from public.staff, public._cd where camp_id = c) then raise exception 'camp C left staff behind'; end if;
end $$;

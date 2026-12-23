-- SEMESTER WIPE. Irreversible. Run ONLY after scripts/backup-semester.mjs
-- printed "BACKUP COMPLETE and verified" and you opened the backup folder.
--
-- Where to run: Supabase Dashboard -> SQL Editor -> paste this whole file -> Run.
--
-- Deletes (last semester's cycle data):
--   rushees, their applications, evaluations, event attendance, interviews,
--   interview assignments/answers, review marks, stars, personal notes,
--   decision-letter read receipts, staged decisions, bid night deck settings, brother<->rushee
--   interactions, brother event attendance, events, and the LOGINS of every
--   rushee (auth.users + user_profiles rows with account_type = 'rushee').
--
-- Keeps (checked at the end; if any count changed the whole script rolls back):
--   brothers, brother_roles, brother_invites, brother logins, user_profiles for
--   brothers, audit_log, interview_questions, interview_scripts, app_config,
--   site_content.
--
-- NOT touched: files in Storage (attendance-photos, profile-pictures,
-- profile-photos, resumes). Empty those buckets in Dashboard -> Storage if you
-- want the space back. Deleting rows here does not remove the files.

begin;

-- 1. Snapshot the counts that must NOT change.
create temp table _keep_before on commit drop as
select 'brothers' t, count(*) c from public.brothers
union all select 'brother_roles', count(*) from public.brother_roles
union all select 'brother_invites', count(*) from public.brother_invites
union all select 'audit_log', count(*) from public.audit_log
union all select 'interview_questions', count(*) from public.interview_questions
union all select 'interview_scripts', count(*) from public.interview_scripts
union all select 'app_config', count(*) from public.app_config
union all select 'site_content', count(*) from public.site_content
union all select 'user_profiles_brothers', count(*) from public.user_profiles where account_type = 'brother'
union all select 'brother_auth_users', count(*) from auth.users u where exists (select 1 from public.brothers b where b.id = u.id);

-- 2. Remember which logins belong to rushees (before the rushees rows go away).
create temp table _old_rushees on commit drop as select id from public.rushees;

-- 3. Cycle data. Children first (several of these also cascade from rushees/events).
delete from public.interview_answers;
delete from public.interview_assignments;
delete from public.interviews;
delete from public.evaluations;
delete from public.brother_rushee_interactions;
delete from public.brother_event_attendance;
delete from public.event_attendance;
delete from public.review_marks;
delete from public.starred_rushees;
delete from public.personal_notes;
delete from public.letter_reads;
delete from public.rushee_standing_staging;
delete from public.bid_night_deck;
delete from public.applications;
delete from public.events;
delete from public.rushees;

-- 4. Rushee logins and legacy profile rows (nothing links these to rushees
--    automatically, so they are removed explicitly). Brothers are never in
--    _old_rushees.
delete from public.user_profiles where id in (select id from _old_rushees);
delete from auth.users where id in (select id from _old_rushees);

-- 5. Safety check: abort and roll everything back if anything that must stay changed.
do $$
declare
  r record;
  now_count bigint;
begin
  for r in select t, c from _keep_before loop
    now_count := case r.t
      when 'brothers' then (select count(*) from public.brothers)
      when 'brother_roles' then (select count(*) from public.brother_roles)
      when 'brother_invites' then (select count(*) from public.brother_invites)
      when 'audit_log' then (select count(*) from public.audit_log)
      when 'interview_questions' then (select count(*) from public.interview_questions)
      when 'interview_scripts' then (select count(*) from public.interview_scripts)
      when 'app_config' then (select count(*) from public.app_config)
      when 'site_content' then (select count(*) from public.site_content)
      when 'user_profiles_brothers' then (select count(*) from public.user_profiles where account_type = 'brother')
      when 'brother_auth_users' then (select count(*) from auth.users u where exists (select 1 from public.brothers b where b.id = u.id))
    end;
    if now_count is distinct from r.c then
      raise exception 'ABORTED, NOTHING WAS DELETED: % changed from % to %', r.t, r.c, now_count;
    end if;
  end loop;

  if exists (select 1 from public.rushees) or exists (select 1 from public.events)
     or exists (select 1 from auth.users u where u.id in (select id from _old_rushees)) then
    raise exception 'ABORTED, NOTHING WAS DELETED: cycle data or rushee logins still present after delete';
  end if;
end $$;

commit;

-- 6. Result: everything below should be 0 except the "kept" rows.
select 'rushees' as what, count(*) from public.rushees
union all select 'applications', count(*) from public.applications
union all select 'evaluations', count(*) from public.evaluations
union all select 'events', count(*) from public.events
union all select 'event_attendance', count(*) from public.event_attendance
union all select 'interviews', count(*) from public.interviews
union all select 'review_marks', count(*) from public.review_marks
union all select 'KEPT brothers', count(*) from public.brothers
union all select 'KEPT brother_roles', count(*) from public.brother_roles
union all select 'KEPT login accounts left (should equal brothers)', count(*) from auth.users;

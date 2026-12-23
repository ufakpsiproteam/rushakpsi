-- Bid night deck settings: slide order, hidden rushees, hidden comments,
-- custom slides, and who to come back to. One row, admin only.
--
-- Bid / No bid decisions are NOT stored here. They are drafts in
-- rushee_standing_staging, the same place the Rushees page stages them,
-- and still have to be published from there.
--
-- Separate columns (rather than one blob) so that marking someone "come
-- back later" mid-presentation can't overwrite another admin's deck edits.
-- The app creates the row on first save.
--
-- Safe to re-run.

create table if not exists public.bid_night_deck (
  id boolean primary key default true,
  -- Rushee ids and custom slide ids, in presenting order. Anything missing
  -- from this list is shown after everything in it.
  slide_order uuid[] not null default '{}',
  hidden_rushee_ids uuid[] not null default '{}',
  hidden_evaluation_ids uuid[] not null default '{}',
  later_rushee_ids uuid[] not null default '{}',
  -- [{ "id": uuid, "title": text, "body": text }]
  custom_slides jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  constraint bid_night_deck_singleton check (id),
  constraint bid_night_deck_custom_slides_array check (jsonb_typeof(custom_slides) = 'array')
);

alter table public.bid_night_deck enable row level security;

drop policy if exists "Admins manage the bid night deck" on public.bid_night_deck;
create policy "Admins manage the bid night deck"
  on public.bid_night_deck
  for all
  to authenticated
  using ((select fn_is_admin()))
  with check ((select fn_is_admin()));

grant select, insert, update, delete on public.bid_night_deck to authenticated;
grant all on public.bid_night_deck to service_role;

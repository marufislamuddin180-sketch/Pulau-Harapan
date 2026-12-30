-- Pulau Harapan (Wish Island) — Hardened Supabase Backend (1B, 2B, 3A, 4A)
-- Idempotent migration capturing the complete public schema, RLS lockdown,
-- covering indexes, internal profanity helper, and 5 SECURITY DEFINER RPCs.
-- Note: NEVER grant direct table access to anon/authenticated or create public admin views.

-- 1) Tables
create table if not exists public.wishes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references auth.users(id) on delete set null,
  author_name text not null default 'Anonim'
    check (char_length(btrim(author_name)) between 1 and 32),
  tense_type text not null
    check (tense_type in ('will', 'going_to', 'present_continuous', 'future_continuous', 'future_perfect', 'hope_wish')),
  text text not null
    check (char_length(btrim(text)) between 6 and 220),
  translation_id text
    check (translation_id is null or char_length(translation_id) <= 280),
  grammar_note_id text
    check (grammar_note_id is null or char_length(grammar_note_id) <= 240),
  cheers_count integer not null default 0 check (cheers_count >= 0),
  report_count integer not null default 0 check (report_count >= 0),
  is_hidden boolean not null default false,
  is_seed boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists wishes_public_recent_idx
  on public.wishes (created_at desc)
  where (is_hidden = false);

create index if not exists wishes_tense_idx
  on public.wishes (tense_type, created_at desc)
  where (is_hidden = false);

create index if not exists wishes_owner_idx
  on public.wishes (owner_id, created_at desc);

create table if not exists public.wish_cheers (
  wish_id uuid not null references public.wishes(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (wish_id, user_id)
);

create index if not exists wish_cheers_user_idx
  on public.wish_cheers (user_id);

create table if not exists public.wish_reports (
  id uuid primary key default gen_random_uuid(),
  wish_id uuid not null references public.wishes(id) on delete cascade,
  reporter_id uuid not null references auth.users(id) on delete cascade,
  reason text not null default 'Konten tidak pantas'
    check (char_length(btrim(reason)) between 3 and 240),
  status text not null default 'open'
    check (status in ('open', 'reviewed', 'dismissed')),
  created_at timestamptz not null default now(),
  constraint wish_reports_unique_user unique (wish_id, reporter_id)
);

create index if not exists wish_reports_status_idx
  on public.wish_reports (status, created_at desc);

create index if not exists wish_reports_reporter_idx
  on public.wish_reports (reporter_id, created_at desc);

-- 2) RLS & Direct Privilege Lockdown
alter table public.wishes enable row level security;
alter table public.wish_cheers enable row level security;
alter table public.wish_reports enable row level security;

revoke all on table public.wishes, public.wish_cheers, public.wish_reports from anon, authenticated;

-- 3) Internal Helper Function (not callable by clients)
create or replace function public.contains_blocked_words(p_input text)
returns boolean
language sql
immutable
set search_path = ''
as $function$
  select coalesce(p_input, '') ~* '\y(bangsat|goblok|tolol|anjing|kontol|memek|fuck|shit|bitch|asshole)\y';
$function$;

revoke execute on function public.contains_blocked_words(text) from public, anon, authenticated;

-- 4) Public RPC 1: list_public_wishes
create or replace function public.list_public_wishes(
  p_limit integer default 50,
  p_tense_type text default null,
  p_random boolean default false
)
returns table(
  id uuid,
  author_name text,
  tense_type text,
  text text,
  translation_id text,
  grammar_note_id text,
  cheers_count integer,
  created_at timestamptz,
  is_mine boolean,
  has_cheered boolean
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_limit integer := greatest(1, least(coalesce(p_limit, 50), 120));
  v_tense text := nullif(btrim(p_tense_type), '');
begin
  if coalesce(p_random, false) then
    return query
      select
        w.id,
        w.author_name,
        w.tense_type,
        w.text,
        w.translation_id,
        w.grammar_note_id,
        w.cheers_count,
        w.created_at,
        (v_uid is not null and w.owner_id = v_uid),
        (v_uid is not null and exists (
          select 1 from public.wish_cheers c
          where c.wish_id = w.id and c.user_id = v_uid
        ))
      from public.wishes w
      where w.is_hidden = false
        and (v_tense is null or w.tense_type = v_tense)
      order by random()
      limit v_limit;
  else
    return query
      select
        w.id,
        w.author_name,
        w.tense_type,
        w.text,
        w.translation_id,
        w.grammar_note_id,
        w.cheers_count,
        w.created_at,
        (v_uid is not null and w.owner_id = v_uid),
        (v_uid is not null and exists (
          select 1 from public.wish_cheers c
          where c.wish_id = w.id and c.user_id = v_uid
        ))
      from public.wishes w
      where w.is_hidden = false
        and (v_tense is null or w.tense_type = v_tense)
      order by w.created_at desc
      limit v_limit;
  end if;
end;
$function$;

revoke execute on function public.list_public_wishes(integer, text, boolean) from public;
grant execute on function public.list_public_wishes(integer, text, boolean) to anon, authenticated;

-- 5) Public RPC 2: create_wish
create or replace function public.create_wish(
  p_tense_type text,
  p_text text,
  p_author_name text default 'Anonim',
  p_translation_id text default null,
  p_grammar_note_id text default null
)
returns table(
  id uuid,
  author_name text,
  tense_type text,
  text text,
  translation_id text,
  grammar_note_id text,
  cheers_count integer,
  created_at timestamptz,
  is_mine boolean,
  has_cheered boolean
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_tense text := btrim(coalesce(p_tense_type, ''));
  v_text text := btrim(coalesce(p_text, ''));
  v_author text := coalesce(nullif(btrim(p_author_name), ''), 'Anonim');
  v_trans text := nullif(left(btrim(coalesce(p_translation_id, '')), 280), '');
  v_note text := nullif(left(btrim(coalesce(p_grammar_note_id, '')), 240), '');
  v_new_id uuid;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  if v_tense not in ('will', 'going_to', 'present_continuous', 'future_continuous', 'future_perfect', 'hope_wish') then
    raise exception 'INVALID_TENSE';
  end if;

  if char_length(v_text) < 6 or char_length(v_text) > 220 then
    raise exception 'INVALID_LENGTH';
  end if;

  if char_length(v_author) > 32 then
    v_author := left(v_author, 32);
  end if;

  if public.contains_blocked_words(v_text) or public.contains_blocked_words(v_author) then
    raise exception 'PROFANITY_DETECTED';
  end if;

  -- Anti-spam: jeda 20 detik per perangkat & batas 30 harapan/jam
  if exists (
    select 1 from public.wishes w
    where w.owner_id = v_uid
      and w.created_at > now() - interval '20 seconds'
  ) then
    raise exception 'COOLDOWN_ACTIVE';
  end if;

  if (
    select count(*) from public.wishes w
    where w.owner_id = v_uid
      and w.created_at > now() - interval '1 hour'
  ) >= 30 then
    raise exception 'RATE_LIMIT_REACHED';
  end if;

  insert into public.wishes (
    owner_id, author_name, tense_type, text, translation_id, grammar_note_id, is_seed
  )
  values (
    v_uid, v_author, v_tense, v_text, v_trans, v_note, false
  )
  returning public.wishes.id into v_new_id;

  return query
    select
      w.id,
      w.author_name,
      w.tense_type,
      w.text,
      w.translation_id,
      w.grammar_note_id,
      w.cheers_count,
      w.created_at,
      true,
      false
    from public.wishes w
    where w.id = v_new_id;
end;
$function$;

revoke execute on function public.create_wish(text, text, text, text, text) from public;
grant execute on function public.create_wish(text, text, text, text, text) to authenticated;

-- 6) Public RPC 3: cheer_wish
create or replace function public.cheer_wish(p_wish_id uuid)
returns table(wish_id uuid, cheers_count integer, already_cheered boolean)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_inserted integer := 0;
  v_count integer := 0;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  if not exists (
    select 1 from public.wishes w
    where w.id = p_wish_id and w.is_hidden = false
  ) then
    raise exception 'WISH_NOT_FOUND';
  end if;

  insert into public.wish_cheers (wish_id, user_id)
  values (p_wish_id, v_uid)
  on conflict on constraint wish_cheers_pkey do nothing;

  get diagnostics v_inserted = row_count;

  if v_inserted > 0 then
    update public.wishes w
    set cheers_count = w.cheers_count + 1
    where w.id = p_wish_id
    returning w.cheers_count into v_count;
  else
    select w.cheers_count into v_count
    from public.wishes w
    where w.id = p_wish_id;
  end if;

  return query select p_wish_id, coalesce(v_count, 0), (v_inserted = 0);
end;
$function$;

revoke execute on function public.cheer_wish(uuid) from public;
grant execute on function public.cheer_wish(uuid) to authenticated;

-- 7) Public RPC 4: report_wish
create or replace function public.report_wish(
  p_wish_id uuid,
  p_reason text default 'Konten tidak pantas'
)
returns table(reported boolean, already_reported boolean)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_reason text := coalesce(nullif(left(btrim(coalesce(p_reason, '')), 240), ''), 'Konten tidak pantas');
  v_inserted integer := 0;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  if not exists (
    select 1 from public.wishes w
    where w.id = p_wish_id and w.is_hidden = false
  ) then
    raise exception 'WISH_NOT_FOUND';
  end if;

  if exists (
    select 1 from public.wishes w
    where w.id = p_wish_id and w.owner_id = v_uid
  ) then
    raise exception 'CANNOT_REPORT_OWN';
  end if;

  if (
    select count(*) from public.wish_reports r
    where r.reporter_id = v_uid
      and r.created_at > now() - interval '1 hour'
  ) >= 20 then
    raise exception 'RATE_LIMIT_REACHED';
  end if;

  insert into public.wish_reports (wish_id, reporter_id, reason)
  values (p_wish_id, v_uid, v_reason)
  on conflict on constraint wish_reports_unique_user do nothing;

  get diagnostics v_inserted = row_count;

  if v_inserted > 0 then
    update public.wishes w
    set report_count = w.report_count + 1
    where w.id = p_wish_id;
  end if;

  return query select (v_inserted > 0), (v_inserted = 0);
end;
$function$;

revoke execute on function public.report_wish(uuid, text) from public;
grant execute on function public.report_wish(uuid, text) to authenticated;

-- 8) Public RPC 5: delete_own_wish
create or replace function public.delete_own_wish(p_wish_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_deleted integer := 0;
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  delete from public.wishes w
  where w.id = p_wish_id
    and w.owner_id = v_uid
    and w.is_seed = false;

  get diagnostics v_deleted = row_count;
  return v_deleted > 0;
end;
$function$;

revoke execute on function public.delete_own_wish(uuid) from public;
grant execute on function public.delete_own_wish(uuid) to authenticated;

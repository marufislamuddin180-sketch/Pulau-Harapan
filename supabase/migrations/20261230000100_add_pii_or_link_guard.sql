-- Pulau Harapan (Wish Island) — Server-side PII & spam-link guard for create_wish
-- Internal helper: detect obvious emails, URLs, and phone-like digit runs
-- without false-positiving on years (2030) or dates (2026-12-30).
create or replace function public.contains_pii_or_link(p_input text)
returns boolean
language sql
immutable
set search_path = ''
as $function$
  select
    coalesce(p_input, '') ~* '[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}'
    or coalesce(p_input, '') ~* '(https?://|www\.)'
    or coalesce(p_input, '') ~ '(\d{9,}|\m08[\d\s\-()]{7,}|\+62[\d\s\-()]{7,}|\+\d{1,3}[\s\-()]*\d[\d\s\-()]{7,})';
$function$;

revoke execute on function public.contains_pii_or_link(text) from public, anon, authenticated;

-- Update create_wish to enforce PII_OR_LINK_DETECTED server-side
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

  if public.contains_pii_or_link(v_text) or public.contains_pii_or_link(v_author) then
    raise exception 'PII_OR_LINK_DETECTED';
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

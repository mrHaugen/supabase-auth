-- The sign-in lock of @mrhaugen/supabase-auth 0.1.0.
--
-- Copy this file into your own supabase/migrations/ (keep the name after the
-- timestamp). Five wrong one-time codes for an email address lock that
-- address for 15 minutes. The app's server counts an attempt here, with the
-- secret key, before it lets Supabase judge the code.
--
-- Safe to apply more than once, and in a database several apps share: it
-- only creates what is missing, and every name starts with mrhaugen_auth.
-- Nothing here is open to `anon` or `authenticated`.

create schema if not exists mrhaugen_auth;
revoke all on schema mrhaugen_auth from public, anon, authenticated;

-- One row per email address someone has tried a code for. A correct code
-- deletes the row; a row untouched for 24 hours is deleted by a later attempt.
create table if not exists mrhaugen_auth.sign_in_lock (
  email text primary key check (email = lower(email)),
  -- Attempts counted since the last correct code, the last lock, or 24 quiet hours.
  attempts integer not null default 0 check (attempts >= 0),
  locked_until timestamptz,
  last_attempt_at timestamptz not null default now()
);

create index if not exists sign_in_lock_last_attempt_at_idx
  on mrhaugen_auth.sign_in_lock (last_attempt_at);

-- No policies: only the functions below, which run as their owner, reach the table.
alter table mrhaugen_auth.sign_in_lock enable row level security;
revoke all on mrhaugen_auth.sign_in_lock from public, anon, authenticated, service_role;

-- Counts one attempt for an address, atomically, and says whether the code
-- may be tried. Called BEFORE the code is judged, so that of many requests at
-- once only as many as there are attempts left get to try a code.
--
--   allowed       false when the address is locked
--   attempt       the number of this attempt, 1 to 5
--   locked_until  set from the fifth attempt on
--   locks         true when this is the fifth attempt: a wrong code now
--                 leaves the address locked
--   replace_code  true when this attempt set the lock and the address has a
--                 user, whose one-time code the server should replace
create or replace function public.mrhaugen_auth_attempt(p_email text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(trim(p_email));
  v_now timestamptz := clock_timestamp();
  v_attempts integer;
  v_locked_until timestamptz;
  v_last_attempt_at timestamptz;
begin
  if v_email is null or v_email = '' then
    raise exception 'email is required' using errcode = 'invalid_parameter_value';
  end if;

  -- Take the row of the address, creating it when it is not there. The loop
  -- covers a correct code deleting the row between the two statements.
  loop
    insert into mrhaugen_auth.sign_in_lock as l (email)
    values (v_email)
    on conflict (email) do nothing;

    select l.attempts, l.locked_until, l.last_attempt_at
    into v_attempts, v_locked_until, v_last_attempt_at
    from mrhaugen_auth.sign_in_lock l
    where l.email = v_email
    for update;

    exit when found;
  end loop;

  -- The time is read again: this call may have waited for the row.
  v_now := clock_timestamp();

  if v_locked_until > v_now then
    return jsonb_build_object(
      'allowed', false, 'attempt', v_attempts, 'locked_until', v_locked_until,
      'locks', false, 'replace_code', false);
  end if;

  -- A lock that has run out, or failures more than 24 hours old: start again.
  if v_locked_until is not null or v_last_attempt_at < v_now - interval '24 hours' then
    v_attempts := 0;
  end if;

  v_attempts := v_attempts + 1;
  v_locked_until := case when v_attempts >= 5 then v_now + interval '15 minutes' end;

  update mrhaugen_auth.sign_in_lock l
  set attempts = v_attempts, locked_until = v_locked_until, last_attempt_at = v_now
  where l.email = v_email;

  -- Addresses nobody has tried for a day are forgotten. Rows another call
  -- holds are skipped, so two calls never wait for each other here.
  delete from mrhaugen_auth.sign_in_lock l
  where l.email in (
    select o.email
    from mrhaugen_auth.sign_in_lock o
    where o.last_attempt_at < v_now - interval '24 hours'
      and o.email <> v_email
    for update skip locked
  );

  return jsonb_build_object(
    'allowed', true, 'attempt', v_attempts, 'locked_until', v_locked_until,
    'locks', v_locked_until is not null,
    'replace_code', v_locked_until is not null
      and exists (select 1 from auth.users u where lower(u.email) = v_email));
end;
$$;

-- Gives back an attempt Supabase never judged (it could not be reached, or
-- it answered with a rate limit). Fewer than five attempts: not locked.
create or replace function public.mrhaugen_auth_release(p_email text)
returns void
language sql
security definer
set search_path = ''
as $$
  update mrhaugen_auth.sign_in_lock l
  set attempts = greatest(l.attempts - 1, 0), locked_until = null
  where l.email = lower(trim(p_email));
$$;

-- Forgets the attempts of an address, after a correct code.
create or replace function public.mrhaugen_auth_clear(p_email text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from mrhaugen_auth.sign_in_lock l
  where l.email = lower(trim(p_email));
$$;

-- When the address is locked until, or null when it is not locked.
create or replace function public.mrhaugen_auth_locked_until(p_email text)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select l.locked_until
  from mrhaugen_auth.sign_in_lock l
  where l.email = lower(trim(p_email))
    and l.locked_until > clock_timestamp();
$$;

-- Supabase lets `anon` and `authenticated` run new functions in `public` by
-- default. These are for the server alone: with them open, anyone holding
-- the publishable key could lock any address.
revoke all on function public.mrhaugen_auth_attempt(text) from public, anon, authenticated;
revoke all on function public.mrhaugen_auth_release(text) from public, anon, authenticated;
revoke all on function public.mrhaugen_auth_clear(text) from public, anon, authenticated;
revoke all on function public.mrhaugen_auth_locked_until(text) from public, anon, authenticated;

grant execute on function public.mrhaugen_auth_attempt(text) to service_role;
grant execute on function public.mrhaugen_auth_release(text) to service_role;
grant execute on function public.mrhaugen_auth_clear(text) to service_role;
grant execute on function public.mrhaugen_auth_locked_until(text) to service_role;

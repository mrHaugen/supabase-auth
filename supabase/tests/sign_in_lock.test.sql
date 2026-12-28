-- pgTAP tests of the sign-in lock (supabase/migrations/*_mrhaugen_auth.sql).
begin;
create extension if not exists pgtap with schema extensions;
select plan(52);

-- What the file creates ------------------------------------------------------

select has_table('mrhaugen_auth', 'sign_in_lock', 'the table is in a schema of its own');
select ok(
  (select relrowsecurity from pg_class where oid = 'mrhaugen_auth.sign_in_lock'::regclass),
  'row level security is on');
select is(
  (select count(*)::int from pg_policies where schemaname = 'mrhaugen_auth'),
  0, 'there are no policies: nobody reaches the table through the API');

select ok(
  not has_table_privilege(r, 'mrhaugen_auth.sign_in_lock', p),
  format('%s has no %s on the table', r, p))
from unnest(array['anon', 'authenticated', 'service_role']) r,
     unnest(array['select', 'insert', 'update', 'delete']) p;

select ok(
  not has_schema_privilege(r, 'mrhaugen_auth', 'usage'),
  format('%s cannot use the schema', r))
from unnest(array['anon', 'authenticated']) r;

select ok(
  not has_function_privilege(r, f, 'execute'),
  format('%s may not run %s', r, f))
from unnest(array['anon', 'authenticated']) r,
     unnest(array[
       'public.mrhaugen_auth_attempt(text)',
       'public.mrhaugen_auth_release(text)',
       'public.mrhaugen_auth_clear(text)',
       'public.mrhaugen_auth_locked_until(text)']) f;

select ok(
  has_function_privilege('service_role', f, 'execute'),
  format('service_role may run %s', f))
from unnest(array[
  'public.mrhaugen_auth_attempt(text)',
  'public.mrhaugen_auth_release(text)',
  'public.mrhaugen_auth_clear(text)',
  'public.mrhaugen_auth_locked_until(text)']) f;

-- The roles of the API, for real -------------------------------------------

set local role anon;
select throws_ok(
  $$ select public.mrhaugen_auth_attempt('victim@example.com') $$,
  '42501', null, 'anon cannot lock an address');
set local role authenticated;
select throws_ok(
  $$ select public.mrhaugen_auth_attempt('victim@example.com') $$,
  '42501', null, 'a signed-in user cannot lock an address');
select throws_ok(
  $$ select * from mrhaugen_auth.sign_in_lock $$,
  '42501', null, 'a signed-in user cannot read who has tried to sign in');
reset role;

-- Counting -------------------------------------------------------------------

set local role service_role;

select is(
  public.mrhaugen_auth_attempt('  Kari@Example.com '),
  '{"allowed": true, "attempt": 1, "locked_until": null, "locks": false, "replace_code": false}'::jsonb,
  'the first attempt is allowed, and the address is trimmed and lowercased');
select is(public.mrhaugen_auth_attempt('kari@example.com') ->> 'attempt', '2', 'the second attempt');
select is(public.mrhaugen_auth_attempt('kari@example.com') ->> 'attempt', '3', 'the third attempt');
select is(
  public.mrhaugen_auth_attempt('kari@example.com') - 'locked_until',
  '{"allowed": true, "attempt": 4, "locks": false, "replace_code": false}'::jsonb,
  'the fourth attempt does not lock');
select is(public.mrhaugen_auth_locked_until('kari@example.com'), null, 'four attempts: not locked');

select is(
  public.mrhaugen_auth_attempt('kari@example.com') - 'locked_until',
  '{"allowed": true, "attempt": 5, "locks": true, "replace_code": false}'::jsonb,
  'the fifth attempt is allowed and sets the lock; an unknown address has no code to replace');
select ok(
  public.mrhaugen_auth_locked_until('KARI@example.com')
    between now() + interval '14 minutes' and clock_timestamp() + interval '15 minutes',
  'the lock lasts 15 minutes');
select is(
  public.mrhaugen_auth_attempt('kari@example.com') - 'locked_until',
  '{"allowed": false, "attempt": 5, "locks": false, "replace_code": false}'::jsonb,
  'a locked address is refused, and the refusal is not counted');

-- Giving back and clearing ---------------------------------------------------

select lives_ok($$ select public.mrhaugen_auth_release('kari@example.com') $$, 'an attempt can be given back');
select is(
  public.mrhaugen_auth_locked_until('kari@example.com'), null,
  'with one of the five given back the address is not locked');
select is(
  public.mrhaugen_auth_attempt('kari@example.com') ->> 'attempt', '5',
  'and the next attempt is the fifth again');

select lives_ok($$ select public.mrhaugen_auth_clear('Kari@example.com') $$, 'a correct code clears the count');
select is(public.mrhaugen_auth_attempt('kari@example.com') ->> 'attempt', '1', 'after that the count starts at one');
select lives_ok($$ select public.mrhaugen_auth_release('nobody@example.com') $$, 'giving back for an address without a row does nothing');

reset role;

-- Time -------------------------------------------------------------------------

update mrhaugen_auth.sign_in_lock
set attempts = 4, last_attempt_at = now() - interval '25 hours'
where email = 'kari@example.com';
insert into mrhaugen_auth.sign_in_lock (email, attempts, last_attempt_at)
values ('forgotten@example.com', 2, now() - interval '2 days'),
       ('recent@example.com', 2, now() - interval '2 hours');

select is(
  public.mrhaugen_auth_attempt('kari@example.com') ->> 'attempt', '1',
  'failures more than 24 hours old do not count');
select is(
  -- Only the addresses of this test: the database may hold others.
  (select array_agg(email order by email) from mrhaugen_auth.sign_in_lock
   where email in ('kari@example.com', 'forgotten@example.com', 'recent@example.com')),
  array['kari@example.com', 'recent@example.com'],
  'an address nobody has tried for a day is forgotten');

update mrhaugen_auth.sign_in_lock
set attempts = 5, locked_until = now() - interval '1 second'
where email = 'kari@example.com';
select is(
  public.mrhaugen_auth_attempt('kari@example.com') - 'locked_until',
  '{"allowed": true, "attempt": 1, "locks": false, "replace_code": false}'::jsonb,
  'when the lock has run out the count starts again');

-- Replacing the code -------------------------------------------------------------

insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000001', 'known@example.com');
select public.mrhaugen_auth_attempt('known@example.com') from generate_series(1, 4);
select is(
  public.mrhaugen_auth_attempt('Known@Example.com') - 'locked_until',
  '{"allowed": true, "attempt": 5, "locks": true, "replace_code": true}'::jsonb,
  'locking an address that has a user asks for its code to be replaced');
select is(
  (select count(*)::int from auth.users where email in ('kari@example.com', 'nobody@example.com')),
  0, 'the lock never makes a user');

select throws_ok(
  $$ select public.mrhaugen_auth_attempt('  ') $$,
  '22023', null, 'an empty address is refused');

select * from finish();
rollback;

-- Blast Squad accounts and cloud save for a Supabase project.
-- Paste this whole file into the Supabase dashboard: SQL Editor -> New query -> Run. Running it
-- again is harmless (accounts and saves are kept).
--
-- Players log in with an ID and a password. The game never touches the tables: it can only call
-- the five functions at the bottom, which check the password or the session themselves.
--   * passwords are stored as bcrypt hashes, sessions as SHA-256 hashes of a random token
--   * 10 wrong passwords in a row lock an ID for 5 minutes
--   * a save is accepted only on top of the version it was based on, so two devices cannot
--     silently overwrite each other

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create table if not exists public.bs_accounts (
  id text primary key,
  pw text not null,
  data text,
  rev bigint not null default 0,
  saved_at timestamptz,
  created_at timestamptz not null default now(),
  fails int not null default 0,
  locked_until timestamptz
);
create table if not exists public.bs_sessions (
  token_hash text primary key,
  id text not null references public.bs_accounts (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists bs_sessions_id on public.bs_sessions (id);

-- Row level security with no policies: nobody reads or writes the tables through the API.
alter table public.bs_accounts enable row level security;
alter table public.bs_sessions enable row level security;
revoke all on public.bs_accounts from anon, authenticated;
revoke all on public.bs_sessions from anon, authenticated;

create or replace function public.bs_new_session(p_id text) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare t text := encode(gen_random_bytes(24), 'hex');
begin
  insert into bs_sessions (token_hash, id) values (encode(digest(t, 'sha256'), 'hex'), p_id);
  -- keep the 10 newest sessions (devices) of an account
  delete from bs_sessions s where s.id = p_id and s.token_hash not in
    (select token_hash from bs_sessions where id = p_id order by created_at desc limit 10);
  return t;
end $$;

create or replace function public.bs_session_id(p_token text) returns text
language sql stable security definer set search_path = public, extensions as $$
  select id from bs_sessions where token_hash = encode(digest(coalesce(p_token, ''), 'sha256'), 'hex');
$$;

create or replace function public.bs_signup(p_id text, p_pw text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare v_id text := lower(btrim(coalesce(p_id, '')));
begin
  if v_id !~ '^[a-z0-9][a-z0-9._-]{2,19}$' then return json_build_object('error', 'badid'); end if;
  if length(coalesce(p_pw, '')) < 6 or length(p_pw) > 72 then return json_build_object('error', 'weak'); end if;
  begin
    insert into bs_accounts (id, pw) values (v_id, crypt(p_pw, gen_salt('bf', 10)));
  exception when unique_violation then
    return json_build_object('error', 'taken');
  end;
  return json_build_object('id', v_id, 'token', bs_new_session(v_id));
end $$;

create or replace function public.bs_login(p_id text, p_pw text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare v_id text := lower(btrim(coalesce(p_id, ''))); a bs_accounts%rowtype;
begin
  select * into a from bs_accounts where id = v_id for update;
  if not found then return json_build_object('error', 'wrong'); end if;
  if a.locked_until is not null and a.locked_until > now() then return json_build_object('error', 'locked'); end if;
  if a.pw <> crypt(coalesce(p_pw, ''), a.pw) then
    update bs_accounts set fails = case when a.fails + 1 >= 10 then 0 else a.fails + 1 end,
      locked_until = case when a.fails + 1 >= 10 then now() + interval '5 minutes' else null end where id = v_id;
    return json_build_object('error', 'wrong');
  end if;
  update bs_accounts set fails = 0, locked_until = null where id = v_id;
  return json_build_object('id', v_id, 'token', bs_new_session(v_id));
end $$;

create or replace function public.bs_load(p_token text) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare v_id text := bs_session_id(p_token); a bs_accounts%rowtype;
begin
  if v_id is null then return json_build_object('error', 'session'); end if;
  select * into a from bs_accounts where id = v_id;
  return json_build_object('data', a.data, 'rev', a.rev, 'at', (extract(epoch from a.saved_at) * 1000)::bigint);
end $$;

-- Stores p_data if the account is still at version p_base; answers the new version, or 'conflict'.
create or replace function public.bs_save(p_token text, p_data text, p_base bigint) returns json
language plpgsql security definer set search_path = public, extensions as $$
declare v_id text := bs_session_id(p_token); v_rev bigint;
begin
  if v_id is null then return json_build_object('error', 'session'); end if;
  if p_data is null or length(p_data) > 200000 then return json_build_object('error', 'toobig'); end if;
  update bs_accounts set data = p_data, rev = rev + 1, saved_at = now()
    where id = v_id and rev = coalesce(p_base, 0) returning rev into v_rev;
  if v_rev is null then return json_build_object('error', 'conflict'); end if;
  return json_build_object('rev', v_rev);
end $$;

create or replace function public.bs_logout(p_token text) returns json
language plpgsql security definer set search_path = public, extensions as $$
begin
  delete from bs_sessions where token_hash = encode(digest(coalesce(p_token, ''), 'sha256'), 'hex');
  return json_build_object('ok', true);
end $$;

-- Only the five entry points are callable with the public key.
revoke all on function public.bs_new_session(text), public.bs_session_id(text) from public, anon, authenticated;
revoke all on function public.bs_signup(text, text), public.bs_login(text, text), public.bs_load(text),
  public.bs_save(text, text, bigint), public.bs_logout(text) from public;
grant execute on function public.bs_signup(text, text), public.bs_login(text, text), public.bs_load(text),
  public.bs_save(text, text, bigint), public.bs_logout(text) to anon, authenticated;

notify pgrst, 'reload schema';

-- The roles and empty schemas every migration expects. Run by an administrator, once per database
-- (`pnpm db:start` does it for the local database). Safe to run again: it creates only what is missing
-- and sets the two passwords.
--
--   psql "$ADMIN_URL" -v owner_password=... -v api_password=... -f database/bootstrap.sql
--
--   postgres       owns the tables and functions and runs migrations. Not a superuser.
--   service_role   what the API may do, granted piece by piece in the migrations. Cannot sign in.
--   commerce_api   the API's login. It has no rights of its own; it can only act as service_role.
--   anon, authenticated   row-level-security roles the migrations and their tests refer to. Cannot sign in.
\set ON_ERROR_STOP on

select format('create role %I %s', name, options)
from (values
  ('postgres', 'login createrole createdb bypassrls'),
  ('anon', 'nologin'),
  ('authenticated', 'nologin'),
  ('service_role', 'nologin bypassrls'),
  ('commerce_api', 'login noinherit')
) as wanted(name, options)
where not exists (select from pg_catalog.pg_roles where rolname = wanted.name)
\gexec

alter role postgres with password :'owner_password';
alter role commerce_api with password :'api_password';

grant service_role to commerce_api with inherit false, set true;
grant anon, authenticated, service_role to postgres with admin option;

select format('alter database %I owner to postgres', current_database())
\gexec
grant usage on schema public to anon, authenticated, service_role;

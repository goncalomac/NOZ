-- Stand-ins for what Supabase has and a plain Postgres does not, so server/avisos.sql runs as it is.
create table auth.users(id uuid primary key,email text);
insert into auth.users values('11111111-1111-4111-8111-111111111111','ana@example.com'),('22222222-2222-4222-8222-222222222222','rui@example.com'),('33333333-3333-4333-8333-333333333333','eve@example.com');
create schema vault; create table vault.decrypted_secrets(name text unique, decrypted_secret text);
create function vault.create_secret(s text,n text) returns void language sql as $$insert into vault.decrypted_secrets values(n,s)$$;
create schema extensions; create function extensions.gen_random_bytes(n int) returns bytea language sql as $$select decode(substr(string_agg(md5(random()::text),''),1,n*2),'hex') from generate_series(1,4)$$;
create schema cron; create table cron.job(name text,at text,cmd text); create table cron.job_run_details(end_time timestamptz);
create function cron.schedule(n text,a text,c text) returns void language sql as $$insert into cron.job values(n,a,c)$$;
create schema net; create table net.calls(url text,headers jsonb);
create function net.http_post(url text,headers jsonb,body jsonb,timeout_milliseconds int) returns void language sql as $$insert into net.calls values(url,headers)$$;

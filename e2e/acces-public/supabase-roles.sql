-- Doar pentru teste: rolurile și drepturile implicite din Supabase, plus un rol de aplicație ca `postgres` de acolo
-- (deține tabelele, are BYPASSRLS, NU e superuser).
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE ROLE app_owner NOLOGIN BYPASSRLS CREATEROLE;
GRANT anon, authenticated, service_role TO app_owner;
GRANT ALL ON SCHEMA public TO app_owner; GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
DO $$ DECLARE o record; BEGIN
  FOR o IN SELECT c.relname FROM pg_class c WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' LOOP
    EXECUTE format('ALTER TABLE public.%I OWNER TO app_owner', o.relname); END LOOP;
  FOR o IN SELECT typname FROM pg_type WHERE typnamespace = 'public'::regnamespace AND typtype = 'e' LOOP
    EXECUTE format('ALTER TYPE public.%I OWNER TO app_owner', o.typname); END LOOP;
END $$;
-- ca în producție, unde `postgres` poate citi storage.objects (unele suite creează schema înainte)
DO $$ BEGIN IF to_regnamespace('storage') IS NOT NULL THEN
  GRANT USAGE ON SCHEMA storage TO app_owner; GRANT ALL ON ALL TABLES IN SCHEMA storage TO app_owner; END IF; END $$;
SET ROLE app_owner;
GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;

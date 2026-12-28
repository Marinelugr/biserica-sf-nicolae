-- Închide accesul public (rolurile Supabase `anon` și `authenticated`) la schema `public`.
-- Idempotent: se rulează DUPĂ FIECARE migrare de schemă. Vezi docs/securitate-baza-de-date.md.
-- Rolul care rulează (postgres) deține tabelele și are BYPASSRLS, deci Prisma nu e afectată. `service_role` rămâne neschimbat.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

DO $$
DECLARE t record;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = current_user AND (rolbypassrls OR rolsuper)) THEN
    RAISE EXCEPTION 'Rolul % nu ocolește RLS: aplicația ar rămâne fără date. Nu s-a schimbat nimic.', current_user;
  END IF;
  FOR t IN SELECT c.relname FROM pg_class c
           WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') AND NOT c.relrowsecurity ORDER BY 1
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.relname);
  END LOOP;
END $$;

REVOKE ALL ON ALL TABLES    IN SCHEMA public FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL ROUTINES  IN SCHEMA public FROM PUBLIC, anon, authenticated;

-- Obiectele create de acum înainte de rolul care rulează migrările
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES    FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated;
-- EXECUTE pentru PUBLIC vine dintr-o regulă globală, care nu se poate retrage doar pentru o schemă
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

-- Dacă a rămas ceva deschis, totul se anulează
DO $$
DECLARE open_objects text;
BEGIN
  SELECT string_agg(DISTINCT c.relname, ', ') INTO open_objects
  FROM pg_class c CROSS JOIN (VALUES ('anon'), ('authenticated')) r(role)
  WHERE c.relnamespace = 'public'::regnamespace AND (
    (c.relkind IN ('r', 'p') AND NOT c.relrowsecurity)
    OR (c.relkind IN ('r', 'p', 'v', 'm', 'f') AND (
      has_table_privilege(r.role, c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
      OR has_any_column_privilege(r.role, c.oid, 'SELECT, INSERT, UPDATE, REFERENCES')))
    OR (CASE WHEN c.relkind = 'S' THEN has_sequence_privilege(r.role, c.oid, 'USAGE, SELECT, UPDATE') ELSE false END));
  IF open_objects IS NOT NULL THEN RAISE EXCEPTION 'Au rămas deschise: %', open_objects; END IF;
  SELECT string_agg(DISTINCT p.proname, ', ') INTO open_objects
  FROM pg_proc p CROSS JOIN (VALUES ('anon'), ('authenticated')) r(role)
  WHERE p.pronamespace = 'public'::regnamespace AND has_function_privilege(r.role, p.oid, 'EXECUTE');
  IF open_objects IS NOT NULL THEN RAISE EXCEPTION 'Funcții rămase deschise: %', open_objects; END IF;
END $$;
COMMIT;

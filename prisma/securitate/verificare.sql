-- Doar citire. Fiecare rând afișat este o problemă; niciun rând = accesul public e închis.
SELECT c.relname AS obiect, r.role AS rol, CASE WHEN c.relkind IN ('r','p') AND NOT c.relrowsecurity THEN 'fără RLS' ELSE 'are drepturi' END AS problema
FROM pg_class c CROSS JOIN (VALUES ('anon'), ('authenticated')) r(role)
WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','p','v','m','f')
  AND ((c.relkind IN ('r','p') AND NOT c.relrowsecurity)
    OR has_table_privilege(r.role, c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
    OR has_any_column_privilege(r.role, c.oid, 'SELECT, INSERT, UPDATE, REFERENCES'))
UNION ALL
SELECT c.relname, r.role, 'secvență deschisă' FROM pg_class c CROSS JOIN (VALUES ('anon'), ('authenticated')) r(role)
WHERE c.relnamespace = 'public'::regnamespace AND CASE WHEN c.relkind = 'S' THEN has_sequence_privilege(r.role, c.oid, 'USAGE, SELECT, UPDATE') ELSE false END
UNION ALL
SELECT p.proname, r.role, 'funcție deschisă' FROM pg_proc p CROSS JOIN (VALUES ('anon'), ('authenticated')) r(role)
WHERE p.pronamespace = 'public'::regnamespace AND has_function_privilege(r.role, p.oid, 'EXECUTE')
UNION ALL
SELECT tablename, array_to_string(roles, ','), 'politică: ' || policyname FROM pg_policies WHERE schemaname = 'public'
ORDER BY 1, 2;

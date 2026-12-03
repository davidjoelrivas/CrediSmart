-- 0019_explicit_deny_policies: la regla «nadie entra directo a las tablas» pasa de estar implícita a estar escrita.
--
-- Desde 0005 todas las tablas tienen la seguridad por fila (RLS) activada SIN políticas: para cualquier rol que no sea
-- el dueño de la tabla, PostgreSQL niega todo por omisión. Eso es seguro, pero no se ve: quien revisa la base (el panel de
-- Supabase, una auditoría) no encuentra ninguna política y no sabe si fue una decisión o un descuido.
--
-- Esta migración deja la decisión por escrito: en cada tabla, una política que no permite leer ni escribir a nadie
-- por la vía directa (USING false / WITH CHECK false). No cambia el comportamiento (antes ya se negaba todo):
-- el servidor se conecta como dueño de las tablas y sigue entrando igual, porque el dueño no pasa por RLS.
--
-- Regla para migraciones futuras: toda tabla nueva en `public` activa RLS y lleva su política «sin acceso directo».
-- Una prueba automática falla si se olvida.

DO $$
DECLARE
  target record;
BEGIN
  FOR target IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', target.tablename);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', target.tablename || '_sin_acceso_directo', target.tablename);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I AS PERMISSIVE FOR ALL TO PUBLIC USING (false) WITH CHECK (false)',
      target.tablename || '_sin_acceso_directo',
      target.tablename
    );
  END LOOP;
END
$$;

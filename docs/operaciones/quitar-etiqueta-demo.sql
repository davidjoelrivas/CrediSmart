-- Quita la marca "(demo)" de los nombres que ya existen en la base de datos.
--
-- Qué hace: a los nombres que TERMINAN EXACTAMENTE en " (demo)" les quita esa marca (negocio, usuarios,
-- clientes y solicitantes). Nada más. Lo que escribiste tú sin esa marca no se toca.
-- Qué NO hace: no cambia pagos, recibos, asientos contables ni la bitácora. Esos registros son
-- inalterables a propósito (la base lo impide), así que las referencias antiguas "DEMO-..." de los pagos
-- de ejemplo se quedan como están.
--
-- Cómo usarlo: Supabase -> SQL Editor -> pega todo -> Run. Se puede repetir sin problema: si ya no hay
-- nada que quitar, no cambia nada.

begin;

update organizations
   set name = btrim(regexp_replace(name, '\s*\(demo\)\s*$', '', 'i'))
 where name ~* '\(demo\)\s*$';

update users
   set full_name = btrim(regexp_replace(full_name, '\s*\(demo\)\s*$', '', 'i'))
 where full_name ~* '\(demo\)\s*$';

update borrowers
   set full_name = btrim(regexp_replace(full_name, '\s*\(demo\)\s*$', '', 'i'))
 where full_name ~* '\(demo\)\s*$';

update prescreening_submissions
   set applicant_name = btrim(regexp_replace(applicant_name, '\s*\(demo\)\s*$', '', 'i'))
 where applicant_name ~* '\(demo\)\s*$';

-- El enlace público del formulario de solicitud pasa de
--   .../aplicar/credito-inteligente-demo   a   .../aplicar/credito-inteligente
-- OJO: el enlace viejo deja de funcionar. Si ya lo imprimiste en un QR o lo compartiste con alguien,
-- borra este bloque (las 3 líneas siguientes) antes de ejecutar y cámbialo cuando estés listo.
update organizations
   set slug = 'credito-inteligente'
 where slug = 'credito-inteligente-demo'
   and not exists (select 1 from organizations where slug = 'credito-inteligente');

commit;

-- Comprobación: las cuatro cifras deben ser 0 y el enlace debe salir como credito-inteligente.
select
  (select count(*) from organizations where name ~* 'demo')                 as negocios_con_demo,
  (select count(*) from users where full_name ~* 'demo')                    as usuarios_con_demo,
  (select count(*) from borrowers where full_name ~* 'demo')                as clientes_con_demo,
  (select count(*) from prescreening_submissions where applicant_name ~* 'demo') as solicitantes_con_demo,
  (select string_agg(slug, ', ') from organizations)                        as enlaces_publicos;

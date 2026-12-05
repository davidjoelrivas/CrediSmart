-- 0024_lender_plans: el plan de cada prestamista (Prueba, Básico, Profesional, Empresarial).
-- El plan pone límites que el sistema aplica: préstamos abiertos (por firmar o activos) y usuarios del equipo.
-- Vacío = prestamista piloto, sin límites: así quedan los negocios que ya existían (Crédito Inteligente), para no frenar a nadie.
-- Los prestamistas que se verifiquen desde ahora empiezan en Prueba; el administrador de plataforma lo cambia.
-- El cobro sigue siendo manual: aquí no se guarda ningún precio.

ALTER TABLE organizations ADD COLUMN plan varchar(20) NULL;
ALTER TABLE organizations ADD CONSTRAINT ck_organizations_plan CHECK (plan IS NULL OR plan IN ('PRUEBA', 'BASICO', 'PROFESIONAL', 'EMPRESARIAL'));

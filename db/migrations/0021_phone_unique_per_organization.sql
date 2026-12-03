-- 0021_phone_unique_per_organization: un mismo teléfono puede ser cliente de varios prestamistas.
--
-- Hasta ahora el teléfono era único en TODA la base (igual que el correo), así que una persona que fuera cliente de dos
-- prestamistas no podía tener acceso al portal de ambos. Desde ahora el teléfono es único POR NEGOCIO: dentro de un mismo
-- prestamista sigue sin repetirse, pero dos prestamistas distintos pueden tener un cliente con el mismo número.
-- El correo (personal, dueños y administradores) sigue siendo único en toda la base.
--
-- Cómo se entra: el cliente usa la dirección de su prestamista (/l/<prestamista>), que le indica a qué negocio pertenece.
-- Si entra por la dirección general y su teléfono existe en más de un negocio, el sistema no adivina: pide usar la dirección
-- de su prestamista. Es aditiva y compatible con el código anterior mientras se despliega el nuevo.

DROP INDEX IF EXISTS uq_users_phone;
CREATE UNIQUE INDEX uq_users_org_phone ON users (organization_id, phone) WHERE phone IS NOT NULL;
-- La búsqueda por teléfono (con o sin negocio) sigue siendo rápida.
CREATE INDEX ix_users_phone ON users (phone) WHERE phone IS NOT NULL;

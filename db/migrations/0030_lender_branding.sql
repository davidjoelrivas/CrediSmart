-- 0030_lender_branding: marca propia del prestamista.
-- organizations.brand_color: el color de su negocio (#rrggbb). Se valida que se lea con texto blanco encima.
-- organizations.logo / logo_content_type: su logo (PNG o JPEG, hasta 256 KB). Sale en la entrada de sus clientes (/l/<su-direccion>),
-- en el inicio de sesión de esa dirección y en lo que imprime (recibos, contrato y constancia de cancelación).
-- Sin logo ni color, todo se ve como siempre (los colores de CrediSmart).
ALTER TABLE organizations ADD COLUMN brand_color varchar(7) NULL;
ALTER TABLE organizations ADD COLUMN logo bytea NULL;
ALTER TABLE organizations ADD COLUMN logo_content_type varchar(12) NULL;
ALTER TABLE organizations ADD CONSTRAINT ck_organizations_brand_color CHECK (brand_color IS NULL OR brand_color ~ '^#[0-9a-f]{6}$');
ALTER TABLE organizations ADD CONSTRAINT ck_organizations_logo CHECK (
  (logo IS NULL AND logo_content_type IS NULL)
  OR (logo IS NOT NULL AND logo_content_type IS NOT NULL AND logo_content_type IN ('image/png', 'image/jpeg') AND octet_length(logo) <= 262144)
);

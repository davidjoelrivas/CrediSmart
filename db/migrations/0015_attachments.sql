-- 0015_attachments: archivos adjuntos (documentos del cliente, contrato firmado y comprobantes de pago).
-- Se guardan en la propia base de datos (máximo 2 MB cada uno; solo imágenes JPEG/PNG y PDF), para no depender
-- de otro servicio. El tipo real del archivo se comprueba por su contenido, no por lo que diga el navegador.
-- Un adjunto no se edita: si hubo un error, se quita y se sube otro (queda en la bitácora).

CREATE TABLE attachments (
  id              uuid         PRIMARY KEY,
  organization_id uuid         NOT NULL REFERENCES organizations (id),
  owner_type      varchar(20)  NOT NULL,
  owner_id        uuid         NOT NULL,
  kind            varchar(30)  NOT NULL,
  filename        varchar(120) NOT NULL,
  content_type    varchar(40)  NOT NULL,
  size_bytes      integer      NOT NULL,
  content         bytea        NOT NULL,
  uploaded_by     uuid         NOT NULL REFERENCES users (id),
  created_at      timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT ck_attachments_owner_type CHECK (owner_type IN ('BORROWER', 'LOAN', 'PAYMENT_REPORT')),
  CONSTRAINT ck_attachments_kind CHECK (kind IN ('ID_FRONT', 'ID_BACK', 'PROOF_OF_ADDRESS', 'OTHER', 'SIGNED_CONTRACT', 'VOUCHER')),
  CONSTRAINT ck_attachments_content_type CHECK (content_type IN ('application/pdf', 'image/jpeg', 'image/png')),
  CONSTRAINT ck_attachments_size CHECK (size_bytes > 0 AND size_bytes <= 2097152 AND size_bytes = octet_length(content))
);
CREATE INDEX ix_attachments_owner ON attachments (organization_id, owner_type, owner_id, created_at);

ALTER TABLE attachments ENABLE ROW LEVEL SECURITY;

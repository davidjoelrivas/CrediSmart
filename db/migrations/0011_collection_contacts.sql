-- 0011_collection_contacts: bitácora de contactos de cobranza y promesas de pago.
-- Cada vez que alguien llama, escribe o visita a un cliente atrasado, queda registrado quién, cuándo, cómo y qué se acordó.
-- Es un historial: no se edita ni se borra (si hubo un error, se agrega otro contacto que lo aclara).

CREATE TABLE collection_contacts (
  id              uuid         PRIMARY KEY,
  organization_id uuid         NOT NULL REFERENCES organizations (id),
  loan_id         uuid         NOT NULL,
  contacted_by    uuid         NOT NULL REFERENCES users (id),
  channel         varchar(20)  NOT NULL,
  outcome         varchar(20)  NOT NULL,
  note            varchar(500) NULL,
  promised_on     date         NULL,
  promised_amount bigint       NULL,
  created_at      timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT fk_collection_contacts_loan_same_org FOREIGN KEY (organization_id, loan_id) REFERENCES loans (organization_id, id),
  CONSTRAINT ck_collection_contacts_channel CHECK (channel IN ('CALL', 'WHATSAPP', 'VISIT', 'OTHER')),
  CONSTRAINT ck_collection_contacts_outcome CHECK (outcome IN ('NO_ANSWER', 'SPOKE', 'PROMISED', 'REFUSED')),
  -- Una promesa lleva fecha y monto; los demás resultados no.
  CONSTRAINT ck_collection_contacts_promise CHECK (
    (outcome = 'PROMISED' AND promised_on IS NOT NULL AND promised_amount IS NOT NULL AND promised_amount > 0)
    OR (outcome <> 'PROMISED' AND promised_on IS NULL AND promised_amount IS NULL)
  )
);
CREATE INDEX ix_collection_contacts_loan ON collection_contacts (organization_id, loan_id, created_at DESC);
CREATE INDEX ix_collection_contacts_org_recent ON collection_contacts (organization_id, created_at DESC);

CREATE TRIGGER trg_collection_contacts_immutable BEFORE UPDATE OR DELETE ON collection_contacts
  FOR EACH ROW EXECUTE FUNCTION prevent_modification();

ALTER TABLE collection_contacts ENABLE ROW LEVEL SECURITY;

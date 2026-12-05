-- 0023_marketplace_followup: seguimiento del mercado de ofertas.
-- 1) Cuando alguien elige una oferta se crea su pedido en el negocio del prestamista; aquí se guarda cuál es, para que la
--    persona vea qué pasó con él (en revisión, aprobado o rechazado con su motivo).
-- 2) Un prestamista puede corregir su oferta mientras la solicitud siga abierta; queda la fecha de la corrección para que
--    quien compara sepa que cambió.
-- Solo agrega columnas que aceptan vacío: el código anterior sigue funcionando mientras se despliega.

ALTER TABLE credit_requests ADD COLUMN handoff_loan_request_id uuid NULL REFERENCES loan_requests (id);
ALTER TABLE credit_requests ADD CONSTRAINT ck_credit_requests_handoff CHECK (handoff_loan_request_id IS NULL OR status = 'ACCEPTED');

ALTER TABLE credit_offers ADD COLUMN revised_at timestamptz NULL;

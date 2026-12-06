-- 0028_collector_portfolio: cartera asignada a cada cobrador.
-- borrowers.collector_id: el cobrador a cargo de ese cliente. Un cliente sin cobrador (NULL) lo ve solo el dueño. Un cobrador
-- ve y toca únicamente los clientes de su cartera (y sus préstamos, cobros, contactos y recibos); lo demás «no existe» para él.
-- Quien se va del equipo no borra nada: su cartera se reasigna a otra persona (la fila de users se conserva).
ALTER TABLE borrowers ADD COLUMN collector_id uuid NULL REFERENCES users (id);
CREATE INDEX ix_borrowers_collector ON borrowers (organization_id, collector_id) WHERE collector_id IS NOT NULL;

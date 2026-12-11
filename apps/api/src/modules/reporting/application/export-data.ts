import { daysOverdue, Money, outstandingOf, statusOf } from "@app/domain";
import type { Repositories } from "../../../shared/application/repositories";
import type { Clock, RequestContext } from "../../../shared/application/ports";
import { maskNationalId } from "../../borrowers/domain/borrower";

export const EXPORT_KINDS = ["clientes", "prestamos", "pagos"] as const;
export type ExportKind = (typeof EXPORT_KINDS)[number];

export interface ExportFile {
  filename: string;
  /** CSV listo para abrir en Excel: UTF-8 con marca de orden de bytes. */
  content: string;
}

const MAX_ROWS = 20_000;

/** Convierte un valor a una celda CSV segura: comillas escapadas y sin fórmulas ejecutables al abrirlo en Excel. */
export function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) {
    return "";
  }
  let text = String(value);
  // Una celda que empieza con = + - @ se interpretaría como fórmula (inyección de CSV): se antepone un apóstrofo.
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  return /[",\r\n;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(header: string[], rows: Array<Array<string | number | null | undefined>>): string {
  const lines = [header, ...rows].map((row) => row.map(csvCell).join(","));
  return `﻿${lines.join("\r\n")}\r\n`;
}

const lempiras = (cents: number) => (cents / 100).toFixed(2);

/**
 * Exportación de datos del negocio a CSV (clientes, préstamos y pagos): el prestamista siempre puede llevarse su información.
 * El documento de identidad sale enmascarado, igual que en pantalla.
 */
export class ExportData {
  constructor(private readonly deps: { repositories: Repositories; clock: Clock }) {}

  async execute(context: RequestContext, kind: ExportKind): Promise<ExportFile> {
    const today = this.deps.clock.today();
    const filename = `CrediSmart-${kind}-${today}.csv`;
    switch (kind) {
      case "clientes": {
        const { borrowers } = this.deps.repositories;
        const all = [];
        // La búsqueda pagina de 200 en 200: se recorre hasta agotar.
        for (let offset = 0; offset < MAX_ROWS; offset += 200) {
          const page = await borrowers.search(context.organizationId, { limit: 200, offset });
          all.push(...page);
          if (page.length < 200) {
            break;
          }
        }
        return {
          filename,
          content: toCsv(
            ["Nombre", "Documento", "Teléfono", "Dirección", "Estado", "Consentimiento de privacidad", "Alta"],
            all.map((b) => [b.fullName, maskNationalId(b.nationalId), b.phone, b.address, b.status, b.privacyConsentOn, b.createdOn]),
          ),
        };
      }
      case "prestamos": {
        const { repositories } = this.deps;
        const loans = await repositories.loans.listByOrganization(context.organizationId);
        const names = await repositories.borrowers.namesByIds(context.organizationId, [
          ...new Set(loans.map((loan) => loan.borrowerId)),
        ]);
        return {
          filename,
          content: toCsv(
            ["Código", "Cliente", "Estado", "Capital (L)", "TEA (%)", "Cuotas", "Saldo pendiente (L)", "Próximo vencimiento", "Días de atraso", "Aprobado", "Desembolsado"],
            loans.map((l) => {
              const open = l.status === "ACTIVE";
              const outstanding = open ? l.balances.reduce((sum, b) => sum.add(outstandingOf(b).total), Money.zero()) : Money.zero();
              const next = open ? l.balances.find((b) => statusOf(b) !== "PAID") : undefined;
              return [
                l.code,
                names.get(l.borrowerId) ?? "",
                l.status,
                lempiras(l.terms.principal.toCents()),
                (l.aprBp / 100).toFixed(2),
                l.terms.installments,
                lempiras(outstanding.toCents()),
                next?.dueDate ?? "",
                open ? daysOverdue(l.balances, today) : 0,
                l.approvedOn,
                l.disbursedOn,
              ];
            }),
          ),
        };
      }
      case "pagos": {
        const { repositories } = this.deps;
        const [payments, loans] = await Promise.all([
          repositories.payments.listRecent(context.organizationId, MAX_ROWS),
          repositories.loans.listByOrganization(context.organizationId),
        ]);
        const loanById = new Map(loans.map((loan) => [loan.id, loan]));
        const names = await repositories.borrowers.namesByIds(context.organizationId, [
          ...new Set(loans.map((loan) => loan.borrowerId)),
        ]);
        return {
          filename,
          content: toCsv(
            ["Fecha", "Préstamo", "Cliente", "Monto (L)", "Forma", "Referencia", "Tipo", "Motivo del reverso"],
            payments
              .slice()
              .sort((a, b) => a.receivedOn.localeCompare(b.receivedOn))
              .map((p) => {
                const loan = loanById.get(p.loanId);
                return [
                  p.receivedOn,
                  loan?.code ?? "",
                  (loan && names.get(loan.borrowerId)) ?? "",
                  lempiras(p.amount.toCents()),
                  p.method,
                  p.reference,
                  p.reversesPaymentId !== null ? "Reverso" : "Pago",
                  p.reversalReason,
                ];
              }),
          ),
        };
      }
    }
  }
}

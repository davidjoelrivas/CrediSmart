import { Money, summarize } from "@app/domain";
import { ConflictError } from "../../../shared/application/errors";
import type { Repositories } from "../../../shared/application/repositories";

/** Cuánto dinero hay para prestar: lo que hay en caja y bancos menos lo ya prometido en préstamos aprobados que todavía no se entregan. */
export interface LendingCapacity {
  cash: Money;
  committed: Money;
  available: Money;
}

export async function lendingCapacity(repositories: Repositories, organizationId: string): Promise<LendingCapacity> {
  const cash = summarize(await repositories.ledger.entriesOf(organizationId)).cash;
  // Una venta a plazos sin entregar no compromete efectivo: al entregarla no sale dinero de caja.
  const sales = await repositories.installmentSales.undeliveredLoanIds(organizationId);
  const committed = (await repositories.loans.listByOrganization(organizationId))
    .filter((loan) => loan.status === "PENDING_SIGNATURE" && !sales.has(loan.id))
    .reduce((sum, loan) => sum.add(loan.terms.principal), Money.zero());
  return { cash, committed, available: cash.subtract(committed) };
}

/**
 * Rechaza un préstamo que no cabe en el capital disponible. Si el capital se agotó (disponible cero o menos), no entra
 * ninguno, ni de un lempira. A quien pide el crédito NO se le dicen las cifras del prestamista: solo que ese monto no es posible.
 */
export function assertCanLend(capacity: LendingCapacity, amount: Money, audience: "STAFF" | "CLIENT"): void {
  if (amount.compareTo(capacity.available) <= 0 && amount.toCents() > 0) {
    return;
  }
  if (audience === "CLIENT") {
    throw new ConflictError("En este momento no es posible tramitar un pedido por ese monto. Prueba con un monto menor o consúltalo con tu prestamista.");
  }
  const committed = capacity.committed.isZero() ? "" : ` y ${capacity.committed.format()} ya comprometidos en préstamos aprobados pendientes de entrega`;
  if (capacity.available.compareTo(Money.zero()) <= 0) {
    throw new ConflictError(
      `No hay capital disponible para prestar: tienes ${capacity.cash.format()} en caja y bancos${committed}. Registra un aporte de capital en Contabilidad antes de crear préstamos.`,
    );
  }
  throw new ConflictError(
    `El préstamo de ${amount.format()} supera el capital disponible para prestar (${capacity.available.format()}). Tienes ${capacity.cash.format()} en caja y bancos${committed}. Baja el monto o registra un aporte de capital en Contabilidad.`,
  );
}

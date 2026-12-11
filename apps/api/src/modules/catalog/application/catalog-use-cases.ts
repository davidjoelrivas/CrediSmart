import type { CatalogReportView, InstallmentSaleRequest, ProductRequest, ProductView, StockMovementRequest, StockMovementView, UpdateProductRequest } from "@app/contracts";
import { availableUnits, installmentSaleAmounts, InvalidInstallmentSaleError, saleDeliveryEntry, summarizeMargin, type PaymentMethod } from "@app/domain";
import { ConflictError, NotFoundError, ValidationError } from "../../../shared/application/errors";
import type { Clock, IdGenerator, RequestContext, UnitOfWork } from "../../../shared/application/ports";
import type { Repositories } from "../../../shared/application/repositories";
import type { ApproveLoan } from "../../lending/application/approve-loan";
import { activateLoan, InvalidLoanTransitionError, type Loan } from "../../lending/domain/loan";
import type { InstallmentSale, Product, StockMovement } from "../domain/catalog";

const clean = (value: string | undefined | null) => {
  const trimmed = (value ?? "").trim();
  return trimmed === "" ? null : trimmed;
};

function viewOf(product: Product, salesCount: number, pendingDeliveries: number): ProductView {
  return {
    id: product.id,
    name: product.name,
    sku: product.sku,
    priceCents: product.priceCents,
    active: product.active,
    salesCount,
    costCents: product.costCents,
    trackStock: product.trackStock,
    stockUnits: product.stockUnits,
    availableUnits: product.trackStock ? availableUnits(product.stockUnits, pendingDeliveries) : null,
    pendingDeliveries,
  };
}

/** El catálogo del negocio: artículos con su precio, su costo y, si el negocio quiere, sus existencias. */
export class ProductCatalog {
  constructor(private readonly deps: { unitOfWork: UnitOfWork<Repositories>; clock: Clock; ids: IdGenerator }) {}

  async list(context: RequestContext): Promise<ProductView[]> {
    return this.deps.unitOfWork.run(async (repositories) => {
      const products = await repositories.products.list(context.organizationId);
      const counts = await repositories.products.salesCountByProduct(context.organizationId);
      const pending = await repositories.installmentSales.pendingDeliveriesByProduct(context.organizationId);
      return products.map((product) => viewOf(product, counts.get(product.id) ?? 0, pending.get(product.id) ?? 0));
    });
  }

  async create(context: RequestContext, input: ProductRequest): Promise<ProductView> {
    return this.deps.unitOfWork.run(async (repositories) => {
      const sku = clean(input.sku);
      if (sku && (await repositories.products.skuTaken(context.organizationId, sku, null))) {
        throw new ConflictError(`Ya tienes un artículo con el código «${sku}».`);
      }
      const product: Product = {
        id: this.deps.ids.newId(),
        organizationId: context.organizationId,
        name: input.name.trim(),
        sku,
        priceCents: input.priceCents,
        active: true,
        costCents: input.costCents ?? null,
        trackStock: input.trackStock ?? false,
        stockUnits: 0,
      };
      await repositories.products.save(product);
      await repositories.audit.record({
        organizationId: context.organizationId,
        actorId: context.actorId,
        action: "PRODUCT_CREATED",
        entity: "product",
        entityId: product.id,
        on: this.deps.clock.today(),
        details: { name: product.name, sku, priceCents: product.priceCents, ...(product.costCents === null ? {} : { costCents: product.costCents }), ...(product.trackStock ? { trackStock: true } : {}) },
      });
      return viewOf(product, 0, 0);
    });
  }

  /** Cambiar el precio NO cambia las ventas ya hechas: cada venta guardó el precio con el que se vendió. */
  async update(context: RequestContext, productId: string, input: UpdateProductRequest): Promise<ProductView> {
    return this.deps.unitOfWork.run(async (repositories) => {
      const current = await repositories.products.findById(context.organizationId, productId);
      if (!current) {
        throw new NotFoundError("Artículo", productId);
      }
      const sku = input.sku === undefined ? current.sku : clean(input.sku);
      if (sku && sku !== current.sku && (await repositories.products.skuTaken(context.organizationId, sku, current.id))) {
        throw new ConflictError(`Ya tienes un artículo con el código «${sku}».`);
      }
      const next: Product = {
        ...current,
        name: input.name?.trim() ?? current.name,
        sku,
        priceCents: input.priceCents ?? current.priceCents,
        active: input.active ?? current.active,
        costCents: input.costCents === undefined ? current.costCents : input.costCents,
        trackStock: input.trackStock ?? current.trackStock,
      };
      await repositories.products.save(next);
      await repositories.audit.record({
        organizationId: context.organizationId,
        actorId: context.actorId,
        action: "PRODUCT_UPDATED",
        entity: "product",
        entityId: next.id,
        on: this.deps.clock.today(),
        details: {
          name: next.name,
          ...(next.priceCents === current.priceCents ? {} : { fromPriceCents: current.priceCents, toPriceCents: next.priceCents }),
          ...(next.active === current.active ? {} : { active: next.active }),
          ...(next.costCents === current.costCents ? {} : { fromCostCents: current.costCents, toCostCents: next.costCents }),
          ...(next.trackStock === current.trackStock ? {} : { trackStock: next.trackStock }),
        },
      });
      const counts = await repositories.products.salesCountByProduct(context.organizationId);
      const pending = await repositories.installmentSales.pendingDeliveriesByProduct(context.organizationId);
      return viewOf(next, counts.get(next.id) ?? 0, pending.get(next.id) ?? 0);
    });
  }
}

/**
 * Vende a plazos un artículo del catálogo: lo financiado (precio menos prima) es el capital de un crédito con el mismo motor de cuotas,
 * contrato, recibos y mora. Queda pendiente de firma, como cualquier crédito; el artículo se entrega después (DeliverSale).
 * No revisa el capital para prestar: vender a plazos no saca dinero de caja.
 */
export class CreateInstallmentSale {
  constructor(private readonly deps: { unitOfWork: UnitOfWork<Repositories>; approveLoan: ApproveLoan }) {}

  async execute(context: RequestContext, input: InstallmentSaleRequest): Promise<Loan> {
    // El precio se lee del catálogo dentro de la transacción; aquí solo se valida la forma (la prima contra el precio, más abajo).
    return this.deps.unitOfWork.run(async (repositories) => {
      const product = await repositories.products.findById(context.organizationId, input.productId);
      if (!product) {
        throw new NotFoundError("Artículo", input.productId);
      }
      if (!product.active) {
        throw new ConflictError(`«${product.name}» está desactivado en tu catálogo: actívalo para venderlo.`);
      }
      if (product.trackStock) {
        const pending = (await repositories.installmentSales.pendingDeliveriesByProduct(context.organizationId)).get(product.id) ?? 0;
        if (availableUnits(product.stockUnits, pending) < 1) {
          throw new ConflictError(
            `«${product.name}» no tiene existencias para vender: hay ${product.stockUnits} en bodega y ${pending} ${pending === 1 ? "venta pendiente" : "ventas pendientes"} de entrega. Registra una entrada de mercadería.`,
          );
        }
      }
      let amounts;
      try {
        amounts = installmentSaleAmounts(product.priceCents, input.downPaymentCents);
      } catch (error) {
        if (error instanceof InvalidInstallmentSaleError) {
          throw new ValidationError(error.message);
        }
        throw error;
      }
      const approval = {
        borrowerId: input.borrowerId,
        terms: {
          principal: amounts.financed,
          rateBp: input.rateBp,
          ratePeriod: input.ratePeriod,
          paymentFrequency: input.paymentFrequency,
          installments: input.installments,
          interestMethod: input.interestMethod,
          startDate: input.startDate,
        },
        lateFee: input.lateFee,
        graceDays: input.graceDays,
        ...(input.aprCapOverride ? { aprCapOverride: input.aprCapOverride } : {}),
      };
      const prepared = await this.deps.approveLoan.prepare(context, approval);
      const loan = await this.deps.approveLoan.approveWithin(repositories, context, approval, prepared, {
        checkCapacity: false,
        auditDetails: { sale: true, item: product.name, priceCents: product.priceCents, downPaymentCents: amounts.downPayment.toCents() },
      });
      const sale: InstallmentSale = {
        loanId: loan.id,
        organizationId: context.organizationId,
        productId: product.id,
        itemName: product.name,
        priceCents: amounts.price.toCents(),
        downPaymentCents: amounts.downPayment.toCents(),
        financedCents: amounts.financed.toCents(),
        deliveredOn: null,
        downPaymentMethod: null,
        costCents: null,
        stockDiscounted: false,
      };
      await repositories.installmentSales.save(sale);
      return loan;
    });
  }
}

/**
 * Entrega el artículo de una venta a plazos: el crédito pasa a activo y el asiento es Dr Cartera (lo financiado) + Dr Caja o Bancos
 * (la prima) / Cr Ventas a plazos (el precio). A diferencia del desembolso de un préstamo, no sale dinero de caja ni se revisa.
 */
export class DeliverSale {
  constructor(private readonly deps: { unitOfWork: UnitOfWork<Repositories>; clock: Clock; ids: IdGenerator }) {}

  async execute(context: RequestContext, loanId: string, input: { downPaymentMethod: PaymentMethod }): Promise<Loan> {
    const today = this.deps.clock.today();
    return this.deps.unitOfWork.run(async (repositories) => {
      const existing = await repositories.loans.findById(context.organizationId, loanId);
      const sale = existing ? await repositories.installmentSales.findByLoan(context.organizationId, loanId) : null;
      if (!existing || !sale) {
        throw new NotFoundError("Venta a plazos", loanId);
      }
      let loan: Loan;
      try {
        loan = activateLoan(existing, today);
      } catch (error) {
        if (error instanceof InvalidLoanTransitionError) {
          throw new ConflictError(error.message);
        }
        throw error;
      }
      const method = sale.downPaymentCents > 0 ? input.downPaymentMethod : "CASH";
      // El artículo sale de la bodega: se descuenta una unidad de forma atómica (si alguien más vació la bodega, esto falla y no se entrega).
      // El costo con el que sale queda fijo en la venta, aunque el costo del artículo cambie después.
      const product = await repositories.products.findById(context.organizationId, sale.productId);
      const discount = product?.trackStock === true;
      if (product && discount) {
        const left = await repositories.products.adjustStock(context.organizationId, product.id, -1);
        if (left === null) {
          throw new ConflictError(`No hay existencias de «${product.name}» para entregarlo. Registra una entrada de mercadería y vuelve a intentar.`);
        }
        await repositories.stockMovements.append({
          id: this.deps.ids.newId(),
          organizationId: context.organizationId,
          productId: product.id,
          kind: "SALE",
          units: -1,
          loanId: loan.id,
          note: null,
          actorId: context.actorId,
          occurredOn: today,
        });
      }
      await repositories.loans.save(loan);
      await repositories.installmentSales.save({ ...sale, deliveredOn: today, downPaymentMethod: method, costCents: product?.costCents ?? null, stockDiscounted: discount });
      const amounts = installmentSaleAmounts(sale.priceCents, sale.downPaymentCents);
      await repositories.ledger.append(
        context.organizationId,
        saleDeliveryEntry({ date: today, loanId: loan.id, financed: amounts.financed, downPayment: amounts.downPayment, downPaymentMethod: method }),
      );
      await repositories.audit.record({
        organizationId: context.organizationId,
        actorId: context.actorId,
        action: "SALE_DELIVERED",
        entity: "loan",
        entityId: loan.id,
        on: today,
        details: { code: loan.code, item: sale.itemName, priceCents: sale.priceCents, downPaymentCents: sale.downPaymentCents, downPaymentMethod: method },
      });
      return loan;
    });
  }
}

/** Entradas y ajustes de existencias. Las salidas por venta las hace DeliverSale; aquí nunca se pasa de cero. */
export class StockKeeper {
  constructor(private readonly deps: { unitOfWork: UnitOfWork<Repositories>; clock: Clock; ids: IdGenerator }) {}

  async record(context: RequestContext, productId: string, input: StockMovementRequest): Promise<ProductView> {
    const today = this.deps.clock.today();
    return this.deps.unitOfWork.run(async (repositories) => {
      const product = await repositories.products.findById(context.organizationId, productId);
      if (!product) {
        throw new NotFoundError("Artículo", productId);
      }
      if (!product.trackStock) {
        throw new ConflictError(`«${product.name}» no lleva existencias: actívalo en el artículo para poder registrar entradas.`);
      }
      const left = await repositories.products.adjustStock(context.organizationId, productId, input.units);
      if (left === null) {
        throw new ConflictError(`Solo hay ${product.stockUnits} de «${product.name}» en bodega: no se pueden restar ${-input.units}.`);
      }
      const movement: StockMovement = {
        id: this.deps.ids.newId(),
        organizationId: context.organizationId,
        productId,
        kind: input.kind,
        units: input.units,
        loanId: null,
        note: clean(input.note),
        actorId: context.actorId,
        occurredOn: today,
      };
      await repositories.stockMovements.append(movement);
      await repositories.audit.record({
        organizationId: context.organizationId,
        actorId: context.actorId,
        action: "STOCK_MOVED",
        entity: "product",
        entityId: productId,
        on: today,
        details: { name: product.name, kind: input.kind, units: input.units, left, ...(movement.note ? { note: movement.note } : {}) },
      });
      const counts = await repositories.products.salesCountByProduct(context.organizationId);
      const pending = (await repositories.installmentSales.pendingDeliveriesByProduct(context.organizationId)).get(productId) ?? 0;
      return viewOf({ ...product, stockUnits: left }, counts.get(productId) ?? 0, pending);
    });
  }

  async movements(context: RequestContext, productId: string): Promise<StockMovementView[]> {
    return this.deps.unitOfWork.run(async (repositories) => {
      const product = await repositories.products.findById(context.organizationId, productId);
      if (!product) {
        throw new NotFoundError("Artículo", productId);
      }
      const rows = await repositories.stockMovements.listByProduct(context.organizationId, productId, 100);
      return rows.map((row) => ({ id: row.id, productId: row.productId, kind: row.kind, units: row.units, loanCode: row.loanCode, note: row.note, occurredOn: row.occurredOn }));
    });
  }
}

/** Costo y margen de lo vendido, y lo que vale la bodega al costo. Solo cuenta lo entregado; lo sin costo conocido se informa aparte. */
export class CatalogReport {
  constructor(private readonly deps: { unitOfWork: UnitOfWork<Repositories> }) {}

  async get(context: RequestContext): Promise<CatalogReportView> {
    return this.deps.unitOfWork.run(async (repositories) => {
      const products = await repositories.products.list(context.organizationId);
      const sold = new Map((await repositories.installmentSales.soldSummaryByProduct(context.organizationId)).map((item) => [item.productId, item]));
      const lines = products
        .map((product) => {
          const summary = sold.get(product.id);
          const margin = summarizeMargin(summary ? [summary] : []);
          const stockValueCents = product.trackStock && product.costCents !== null ? product.stockUnits * product.costCents : null;
          return {
            productId: product.id,
            name: product.name,
            sku: product.sku,
            unitsSold: margin.units,
            revenueCents: margin.revenueCents,
            costCents: margin.costCents,
            unitsWithoutCost: margin.unitsWithoutCost,
            marginCents: margin.marginCents,
            marginBp: margin.marginBp,
            trackStock: product.trackStock,
            stockUnits: product.stockUnits,
            stockValueCents,
          };
        })
        .filter((line) => line.unitsSold > 0 || line.trackStock);
      const total = summarizeMargin([...sold.values()]);
      return {
        lines,
        totals: {
          unitsSold: total.units,
          revenueCents: total.revenueCents,
          costCents: total.costCents,
          unitsWithoutCost: total.unitsWithoutCost,
          marginCents: total.marginCents,
          marginBp: total.marginBp,
          stockValueCents: lines.reduce((sum, line) => sum + (line.stockValueCents ?? 0), 0),
        },
      };
    });
  }
}

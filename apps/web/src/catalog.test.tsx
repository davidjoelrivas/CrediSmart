import type { LoanDetailView, ProductView } from "@app/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { describeAudit } from "./lib/audit-text";
import { collector, loanDetail, mockServer, owner, renderAt } from "./test-utils";

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => vi.unstubAllGlobals());

const PRODUCT_ID = "44444444-4444-4444-8444-444444444444";
const BORROWER_ID = "22222222-2222-4222-8222-222222222222";
const fridge: ProductView = { id: PRODUCT_ID, name: "Refrigeradora de 14 pies", sku: "REF-14", priceCents: 1_800_000, active: true, salesCount: 2 };
const oldTv: ProductView = { id: "55555555-5555-4555-8555-555555555555", name: "Televisor de tubo", sku: null, priceCents: 300_000, active: false, salesCount: 0 };
const borrower = {
  id: BORROWER_ID,
  fullName: "María Fernanda López",
  nationalIdMasked: "****-****-12345",
  phone: "99887766",
  address: "Barrio El Centro",
  status: "ACTIVE",
  privacyConsentOn: "2026-11-27",
  createdOn: "2026-11-27",
};
const sale: LoanDetailView = {
  ...loanDetail,
  status: "PENDING_SIGNATURE",
  principalCents: 1_500_000,
  disbursedOn: null,
  terms: { ...loanDetail.terms, rateBp: 0, paymentFrequency: "MONTHLY" },
  sale: {
    productId: PRODUCT_ID,
    itemName: "Refrigeradora de 14 pies",
    priceCents: 1_800_000,
    downPaymentCents: 300_000,
    financedCents: 1_500_000,
    deliveredOn: null,
    downPaymentMethod: null,
  },
};
const simulation = {
  schedule: [{ number: 1, dueDate: "2027-01-10", principalCents: 250_000, interestCents: 0, totalCents: 250_000 }],
  totalInterestCents: 0,
  totalToPayCents: 1_500_000,
  aprBp: 0,
  aprCapBp: null,
  exceedsAprCap: false,
};

describe("catálogo", () => {
  it("lista los artículos, agrega uno nuevo y cambia el precio de otro", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      "GET /auth/me": { body: { user: owner } },
      "GET /catalog/products": { body: { products: [fridge, oldTv] } },
      "POST /catalog/products": { status: 201, body: { product: { ...fridge, id: "66666666-6666-4666-8666-666666666666", name: "Moto 125 cc", salesCount: 0 } } },
      [`PATCH /catalog/products/${PRODUCT_ID}`]: { body: { product: { ...fridge, priceCents: 1_950_000 } } },
    });
    renderAt("/catalogo");

    const fridgeRow = (await screen.findByText("Refrigeradora de 14 pies")).closest("tr")!;
    expect(within(fridgeRow).getByText("L 18,000.00")).toBeInTheDocument();
    expect(within(fridgeRow).getByText("A la venta")).toBeInTheDocument();
    const tvRow = screen.getByText("Televisor de tubo").closest("tr")!;
    expect(within(tvRow).getByText("Desactivado")).toBeInTheDocument();
    expect(within(tvRow).queryByRole("link", { name: /Vender/ })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Agregar artículo" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText(/Nombre del artículo/), "Moto 125 cc");
    await user.type(within(dialog).getByLabelText(/Precio de venta/), "45000");
    await user.click(within(dialog).getByRole("button", { name: "Agregar al catálogo" }));
    await waitFor(() => expect(server.last("POST", "/catalog/products")).toBeDefined());
    expect(server.last("POST", "/catalog/products")!.body).toEqual({ name: "Moto 125 cc", priceCents: 4_500_000 });

    await user.click(screen.getByRole("button", { name: "Cambiar Refrigeradora de 14 pies" }));
    const edit = await screen.findByRole("dialog");
    const price = within(edit).getByLabelText(/Precio de venta/);
    await user.clear(price);
    await user.type(price, "19500");
    await user.click(within(edit).getByRole("button", { name: "Guardar cambios" }));
    await waitFor(() => expect(server.last("PATCH", `/catalog/products/${PRODUCT_ID}`)).toBeDefined());
    expect(server.last("PATCH", `/catalog/products/${PRODUCT_ID}`)!.body).toEqual({ name: "Refrigeradora de 14 pies", sku: "REF-14", priceCents: 1_950_000, active: true });
  });

  it("el menú muestra «Catálogo» solo a quien tiene el módulo", async () => {
    mockServer({ "GET /auth/me": { body: { user: owner } }, "GET /catalog/products": { body: { products: [] } } });
    const view = renderAt("/catalogo");
    expect(await screen.findByRole("link", { name: "Catálogo" })).toBeInTheDocument();
    view.unmount();

    vi.unstubAllGlobals();
    const sinModulo = { ...owner, permissions: owner.permissions.filter((permission) => !permission.startsWith("catalog:")) };
    mockServer({ "GET /auth/me": { body: { user: sinModulo } }, "GET /dashboard": { body: {} } });
    renderAt("/clientes");
    await screen.findAllByRole("link", { name: "Clientes" });
    expect(screen.queryByRole("link", { name: "Catálogo" })).toBeNull();
  });
});

describe("vender a plazos", () => {
  it("calcula lo financiado con la prima, simula sin el campo de monto y envía la venta", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      "GET /auth/me": { body: { user: owner } },
      "GET /catalog/products": { body: { products: [fridge, oldTv] } },
      "GET /borrowers": { body: { borrowers: [borrower] } },
      "POST /loans/simulate": { body: simulation },
      "POST /catalog/sales": { status: 201, body: { loan: sale } },
      [`GET /loans/${sale.id}`]: { body: { loan: sale } },
    });
    renderAt(`/catalogo/vender?articulo=${PRODUCT_ID}`);

    const register = await screen.findByRole("button", { name: "Registrar la venta" });
    expect(register).toBeDisabled();
    expect(screen.queryByLabelText("Monto del préstamo")).toBeNull();
    // Lo desactivado no se puede vender.
    expect(screen.queryByRole("option", { name: /Televisor de tubo/ })).toBeNull();
    await screen.findByRole("option", { name: /María Fernanda López/ });
    await user.selectOptions(screen.getByLabelText("Cliente"), BORROWER_ID);
    await user.type(screen.getByLabelText(/Prima/), "3000");

    expect(await screen.findByText("L 15,000.00")).toBeInTheDocument();
    await waitFor(() => expect(server.last("POST", "/loans/simulate")).toBeDefined());
    expect(server.last("POST", "/loans/simulate")!.body).toMatchObject({ terms: { principalCents: 1_500_000, rateBp: 0, paymentFrequency: "MONTHLY", installments: 6 } });
    await waitFor(() => expect(register).toBeEnabled());
    await user.click(register);

    await waitFor(() => expect(server.last("POST", "/catalog/sales")).toBeDefined());
    expect(server.last("POST", "/catalog/sales")!.body).toMatchObject({
      productId: PRODUCT_ID,
      borrowerId: BORROWER_ID,
      downPaymentCents: 300_000,
      rateBp: 0,
      paymentFrequency: "MONTHLY",
      installments: 6,
      lateFee: { type: "NONE" },
      graceDays: 0,
    });
    expect(await screen.findByText("Venta a plazos")).toBeInTheDocument();
  });

  it("si la prima cubre todo el precio avisa que es de contado y no deja vender", async () => {
    const user = userEvent.setup();
    mockServer({
      "GET /auth/me": { body: { user: owner } },
      "GET /catalog/products": { body: { products: [fridge] } },
      "GET /borrowers": { body: { borrowers: [borrower] } },
      "POST /loans/simulate": { body: simulation },
    });
    renderAt(`/catalogo/vender?articulo=${PRODUCT_ID}`);

    await screen.findByRole("option", { name: /María Fernanda López/ });
    await user.selectOptions(screen.getByLabelText("Cliente"), BORROWER_ID);
    await user.type(screen.getByLabelText(/Prima/), "18000");

    expect(await screen.findByText(/eso es una venta de contado/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Registrar la venta" })).toBeDisabled();
  });
});

describe("crédito de una venta a plazos", () => {
  const detailRoutes = (loan: LoanDetailView) => ({
    [`GET /loans/${loan.id}`]: { body: { loan } },
    [`GET /loans/${loan.id}/guarantor`]: { body: { guarantor: null } },
    [`GET /loans/${loan.id}/signed-contracts`]: { body: { documents: [] } },
    [`GET /loans/${loan.id}/contacts`]: { body: { contacts: [] } },
  });

  it("muestra el artículo y pide «Entregar el artículo» (no «Desembolsar»), con la forma de cobro de la prima", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      "GET /auth/me": { body: { user: owner } },
      ...detailRoutes(sale),
      [`POST /loans/${sale.id}/deliver`]: { body: { loan: { ...sale, status: "ACTIVE" } } },
    });
    renderAt(`/prestamos/${sale.id}`);

    expect(await screen.findByText("Venta a plazos")).toBeInTheDocument();
    expect(screen.getByText("Saldo financiado")).toBeInTheDocument();
    expect(screen.getByText(/el cliente aún no se lleva el artículo/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Desembolsar" })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Entregar el artículo" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/No sale dinero de caja/)).toBeInTheDocument();
    await user.selectOptions(within(dialog).getByLabelText(/Cómo se cobró la prima/), "TRANSFER");
    await user.click(within(dialog).getByRole("button", { name: "Confirmar entrega" }));

    await waitFor(() => expect(server.last("POST", `/loans/${sale.id}/deliver`)).toBeDefined());
    expect(server.last("POST", `/loans/${sale.id}/deliver`)!.body).toEqual({ downPaymentMethod: "TRANSFER" });
  });

  it("sin prima no pregunta cómo se cobró", async () => {
    const user = userEvent.setup();
    const noDown = { ...sale, sale: { ...sale.sale!, downPaymentCents: 0, financedCents: 1_800_000 } };
    const server = mockServer({ "GET /auth/me": { body: { user: owner } }, ...detailRoutes(noDown), [`POST /loans/${sale.id}/deliver`]: { body: { loan: noDown } } });
    renderAt(`/prestamos/${sale.id}`);

    await user.click(await screen.findByRole("button", { name: "Entregar el artículo" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).queryByLabelText(/Cómo se cobró la prima/)).toBeNull();
    expect(within(dialog).getByText("Esta venta no lleva prima.")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Confirmar entrega" }));
    await waitFor(() => expect(server.last("POST", `/loans/${sale.id}/deliver`)).toBeDefined());
  });

  it("el cobrador no ve el botón de entrega", async () => {
    mockServer({ "GET /auth/me": { body: { user: collector } }, ...detailRoutes(sale) });
    renderAt(`/prestamos/${sale.id}`);

    expect(await screen.findByText("Venta a plazos")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Entregar el artículo" })).toBeNull();
  });
});

describe("bitácora de ventas", () => {
  it("cuenta la venta, la entrega y el cambio de precio en frases", () => {
    expect(describeAudit("LOAN_APPROVED", { sale: true, item: "Refrigeradora", code: "V-0001", priceCents: 1_800_000, downPaymentCents: 300_000, principalCents: 1_500_000 })).toBe(
      "Se vendió a plazos Refrigeradora (V-0001) por L 18,000.00, con prima de L 3,000.00; se financian L 15,000.00.",
    );
    expect(describeAudit("SALE_DELIVERED", { code: "V-0001", item: "Refrigeradora", downPaymentCents: 300_000, downPaymentMethod: "CASH" })).toBe(
      "Se entregó Refrigeradora de la venta V-0001, con la prima de L 3,000.00 cobrada en efectivo. No salió dinero de caja.",
    );
    expect(describeAudit("SALE_DELIVERED", { code: "V-0002", item: "Moto", downPaymentCents: 0, downPaymentMethod: "CASH" })).toBe("Se entregó Moto de la venta V-0002, sin prima. No salió dinero de caja.");
    expect(describeAudit("PRODUCT_UPDATED", { name: "Moto", fromPriceCents: 4_500_000, toPriceCents: 4_800_000 })).toBe(
      "Se cambió el artículo «Moto»: el precio pasó de L 45,000.00 a L 48,000.00 (las ventas ya hechas no cambian).",
    );
  });
});

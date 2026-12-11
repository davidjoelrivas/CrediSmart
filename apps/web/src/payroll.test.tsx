import type { BusinessProfileView, PayrollPreviewView, PayrollRowView, SessionUser } from "@app/contracts";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { describeAudit } from "./lib/audit-text";
import { suggestedPayDates } from "./pages/PayrollPage";
import { mockServer, owner, renderAt, type RecordedCall } from "./test-utils";

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => vi.unstubAllGlobals());

const business: BusinessProfileView = {
  name: "Cooperativa Empleados Copán",
  displayName: null,
  businessType: "EMPLOYER",
  slug: "cooperativa-copan",
  color: null,
  hasLogo: false,
  modules: { TEAM: true, ACCOUNTING: true, PRESCREENING: true, MARKETPLACE: false, CATALOG: false, PAYROLL: true, BRANDING: true, API: true },
};
const employer: SessionUser = { ...owner, permissions: [...owner.permissions, "payroll:read", "payroll:apply"], business };
const accountant: SessionUser = { ...owner, id: "u-acc", role: "ACCOUNTANT", permissions: ["reports:read", "accounting:read", "payroll:read"], business };

const row = (overrides: Partial<PayrollRowView>): PayrollRowView => ({
  loanId: "11111111-1111-4111-8111-111111111111",
  loanCode: "PR-0001",
  borrowerId: "22222222-2222-4222-8222-222222222222",
  borrowerName: "Ana Pérez",
  employeeCode: "EMP-001",
  installments: [1],
  principalCents: 250_000,
  interestCents: 25_000,
  lateFeeCents: 0,
  amountCents: 275_000,
  applied: false,
  receiptFolio: null,
  ...overrides,
});

const previewOf = (payDate: string, rows: PayrollRowView[]): PayrollPreviewView => {
  const pending = rows.filter((item) => !item.applied);
  const done = rows.filter((item) => item.applied);
  return {
    payDate,
    rows,
    pendingCount: pending.length,
    pendingCents: pending.reduce((sum, item) => sum + item.amountCents, 0),
    appliedCount: done.length,
    appliedCents: done.reduce((sum, item) => sum + item.amountCents, 0),
    canApply: pending.length > 0,
  };
};

const payDateOf = (call: RecordedCall) => new URLSearchParams(call.query).get("payDate")!;

describe("planilla de deducciones", () => {
  it("muestra lo que se descuenta a cada colaborador y la aplica con confirmación", async () => {
    const user = userEvent.setup();
    let applied = false;
    const server = mockServer({
      "GET /auth/me": { body: { user: employer } },
      "GET /payroll": (call) => ({
        body: {
          payroll: previewOf(payDateOf(call), [
            row({ applied, receiptFolio: applied ? "REC-000010" : null }),
            row({ loanId: "33333333-3333-4333-8333-333333333333", loanCode: "PR-0002", borrowerName: "Luis Gómez", employeeCode: null, installments: [1, 2], amountCents: 550_000, applied, receiptFolio: applied ? "REC-000011" : null }),
          ]),
        },
      }),
      "GET /payroll/runs": () => ({ body: { runs: applied ? [{ payDate: "2026-12-15", count: 2, totalCents: 825_000, lastAppliedAt: "2026-12-15T15:00:00.000Z" }] : [] } }),
      "POST /payroll/apply": (call) => {
        applied = true;
        return { body: { result: { payDate: (call.body as { payDate: string }).payDate, applied: 2, appliedCents: 825_000, alreadyApplied: 0 } } };
      },
    });
    renderAt("/planilla");

    expect(await screen.findByRole("link", { name: /Planilla/ })).toBeInTheDocument();
    const table = (await screen.findAllByRole("table"))[0]!;
    expect(within(table).getByText("EMP-001")).toBeInTheDocument();
    expect(within(table).getByText("Sin código")).toBeInTheDocument();
    expect(within(table).getByText("Cuotas 1, 2")).toBeInTheDocument();
    expect(screen.getAllByText("L 8,250.00")).toHaveLength(2); // por aplicar y total
    expect(screen.getByRole("link", { name: "Descargar CSV para Recursos Humanos" }).getAttribute("href")).toMatch(/^\/api\/v1\/payroll\/deductions\.csv\?payDate=\d{4}-\d{2}-\d{2}$/);

    await user.click(screen.getByRole("button", { name: "Aplicar planilla" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/2 en total/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Aplicar planilla" }));

    await waitFor(() => expect(server.last("POST", "/payroll/apply")?.body).toEqual({ payDate: payDateOf(server.last("GET", "/payroll")!) }));
    expect(await screen.findByText(/Planilla aplicada: 2 pagos por L 8,250.00/)).toBeInTheDocument();
    expect(await screen.findByText("Aplicada · REC-000010")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Aplicar planilla" })).not.toBeInTheDocument();

    // El historial lleva a la planilla de esa fecha.
    await user.click(await screen.findByRole("button", { name: "Ver" }));
    await waitFor(() => expect(payDateOf(server.last("GET", "/payroll")!)).toBe("2026-12-15"));
  });

  it("quien solo puede leerla (contador) no ve el botón de aplicar", async () => {
    mockServer({
      "GET /auth/me": { body: { user: accountant } },
      "GET /payroll": (call) => ({ body: { payroll: previewOf(payDateOf(call), [row({})]) } }),
      "GET /payroll/runs": { body: { runs: [] } },
    });
    renderAt("/planilla");

    expect(await screen.findByText("EMP-001")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Aplicar planilla" })).not.toBeInTheDocument();
    expect(screen.getByText("Todavía no has aplicado una planilla")).toBeInTheDocument();
  });

  it("sin nada vencido lo dice, en palabras de la empresa", async () => {
    mockServer({
      "GET /auth/me": { body: { user: employer } },
      "GET /payroll": (call) => ({ body: { payroll: previewOf(payDateOf(call), []) } }),
      "GET /payroll/runs": { body: { runs: [] } },
    });
    renderAt("/planilla");

    expect(await screen.findByText("Nada que descontar en esa fecha")).toBeInTheDocument();
    expect(screen.getByText(/Ninguna cuota de tus colaboradores vence/)).toBeInTheDocument();
  });
});

describe("las piezas de la planilla", () => {
  it("sugiere hoy, el 15 y el fin de mes que vienen", () => {
    expect(suggestedPayDates("2026-12-11").map((option) => option.date)).toEqual(["2026-12-11", "2026-12-15", "2026-12-31"]);
    expect(suggestedPayDates("2026-12-20").map((option) => option.date)).toEqual(["2026-12-20", "2026-12-31", "2027-01-15"]);
    expect(suggestedPayDates("2027-02-15").map((option) => option.date)).toEqual(["2027-02-15", "2027-02-28", "2027-03-15"]);
  });

  it("la bitácora cuenta la planilla aplicada en una frase", () => {
    expect(describeAudit("PAYROLL_APPLIED", { payDate: "2026-12-15", applied: 2, appliedCents: 825_000, alreadyApplied: 1 })).toBe(
      "Se aplicó la planilla del 15 dic 2026: 2 pagos por L 8,250.00, cada uno con su recibo. 1 ya estaban aplicados y no se cobraron dos veces.",
    );
  });
});

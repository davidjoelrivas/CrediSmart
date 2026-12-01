import type { LoanRequestView, RiskAssessmentView } from "@app/contracts";
import { screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { client, collector, loanSummary, mockServer, owner, renderAt } from "./test-utils";

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => vi.unstubAllGlobals());

const BORROWER_ID = loanSummary.borrowerId;
const borrower = { id: BORROWER_ID, fullName: "María Fernanda López", nationalIdMasked: "****-****-12345", phone: "99887766", address: null, status: "ACTIVE", privacyConsentOn: "2026-12-01", createdOn: "2026-12-01" };

const RULES: RiskAssessmentView["rules"] = { minHistoryInstallments: 3, onTimeGraceDays: 3, mediumOverdueDays: 4, highOverdueDays: 30, mediumLatePercent: 20, highLatePercent: 40, manyActiveLoans: 3 };
const STATS: RiskAssessmentView["stats"] = { dueInstallments: 5, paidOnTime: 2, paidLate: 1, unpaidOverdue: 2, currentDaysOverdue: 45, worstDaysLate: 45, activeLoans: 1, paidOffLoans: 0, writtenOffLoans: 0 };

const highRisk: RiskAssessmentView = {
  level: "HIGH",
  levelLabel: "Riesgo alto",
  rules: RULES,
  stats: STATS,
  factors: [
    { code: "OVERDUE_NOW_HIGH", effect: "BAD", label: "Atraso grave hoy", detail: "Lleva 45 días de atraso (más de 30)." },
    { code: "ON_TIME", effect: "GOOD", label: "Cuotas pagadas a tiempo", detail: "2 de 5 cuotas vencidas se pagaron a tiempo (hasta 3 días de tolerancia)." },
    { code: "SHORT_HISTORY", effect: "NEUTRAL", label: "Historial corto", detail: "Solo 2 cuotas vencidas." },
  ],
};

describe("guía de riesgo en la ficha del cliente", () => {
  it("muestra el nivel, los motivos con sus cifras y las reglas exactas", async () => {
    mockServer({
      "GET /auth/me": { body: { user: collector } },
      [`GET /borrowers/${BORROWER_ID}`]: { body: { borrower } },
      "GET /loans": { body: { loans: [] } },
      [`GET /borrowers/${BORROWER_ID}/references`]: { body: { references: [] } },
      [`GET /borrowers/${BORROWER_ID}/documents`]: { body: { documents: [] } },
      [`GET /borrowers/${BORROWER_ID}/risk`]: { body: { risk: highRisk } },
    });
    renderAt(`/clientes/${BORROWER_ID}`);

    expect(await screen.findByText("Guía de riesgo")).toBeInTheDocument();
    // El nivel sale como etiqueta; el mismo texto también aparece dentro de la explicación de reglas.
    expect((await screen.findAllByText("Riesgo alto"))[0]).toHaveClass("badge");
    expect(screen.getByText("Atraso grave hoy.")).toBeInTheDocument();
    expect(screen.getByText("Lleva 45 días de atraso (más de 30).")).toBeInTheDocument();
    expect(screen.getByLabelText("En contra")).toHaveTextContent("!");
    expect(screen.getByLabelText("A favor")).toHaveTextContent("✓");
    expect(screen.getByText("¿Cómo se calcula?")).toBeInTheDocument();
    expect(screen.getByText(/no aprueba ni rechaza nada, decides tú/)).toBeInTheDocument();
    expect(screen.getByText(/más de 30 días de atraso hoy/)).toBeInTheDocument();
  });

  it("un cliente sin historial lo dice con claridad, sin alarma", async () => {
    mockServer({
      "GET /auth/me": { body: { user: owner } },
      [`GET /borrowers/${BORROWER_ID}`]: { body: { borrower } },
      "GET /loans": { body: { loans: [] } },
      [`GET /borrowers/${BORROWER_ID}/references`]: { body: { references: [] } },
      [`GET /borrowers/${BORROWER_ID}/documents`]: { body: { documents: [] } },
      [`GET /borrowers/${BORROWER_ID}/risk`]: {
        body: { risk: { level: "NO_HISTORY", levelLabel: "Sin historial suficiente", rules: RULES, stats: { ...STATS, dueInstallments: 0 }, factors: [{ code: "NO_HISTORY", effect: "NEUTRAL", label: "Todavía no tiene cuotas vencidas", detail: "Sin cuotas vencidas no hay cómo saber cómo paga." }] } },
      },
    });
    renderAt(`/clientes/${BORROWER_ID}`);

    expect((await screen.findAllByText("Sin historial suficiente"))[0]).toHaveClass("badge");
    expect(screen.getByText("Todavía no tiene cuotas vencidas.")).toBeInTheDocument();
    expect(screen.queryByLabelText("En contra")).not.toBeInTheDocument();
  });
});

describe("guía de riesgo en los pedidos de clientes", () => {
  const request: LoanRequestView = {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    borrowerId: BORROWER_ID,
    borrowerName: "María Fernanda López",
    borrowerPhone: "99887766",
    amountCents: 800_000,
    installments: 6,
    paymentFrequency: "BIWEEKLY",
    purpose: "Mercadería",
    status: "PENDING",
    decisionNote: null,
    decidedOn: null,
    createdOn: "2026-12-01",
    activeLoans: 1,
    maxDaysOverdue: 45,
    risk: highRisk,
  };

  it("el dueño ve el nivel y el motivo principal junto a la situación del cliente", async () => {
    mockServer({
      "GET /auth/me": { body: { user: owner } },
      "GET /loan-requests": { body: { requests: [request] } },
    });
    renderAt("/pedidos");

    const row = (await screen.findByText("María Fernanda López")).closest("tr")!;
    expect(within(row).getByText("Riesgo alto")).toBeInTheDocument();
    expect(within(row).getByText("Atraso grave hoy")).toBeInTheDocument();
    expect(within(row).queryByText("Cuotas pagadas a tiempo")).not.toBeInTheDocument();
  });

  it("si el pedido no trae guía (por ejemplo, la vista del cliente), no inventa nada", async () => {
    mockServer({
      "GET /auth/me": { body: { user: client } },
      "GET /portal/loans": { body: { loans: [] } },
      "GET /portal/loan-requests": { body: { requests: [{ ...request, risk: null }] } },
    });
    renderAt("/portal");

    expect(await screen.findByText("Por revisar")).toBeInTheDocument();
    expect(screen.queryByText(/Riesgo|riesgo/)).not.toBeInTheDocument();
  });
});

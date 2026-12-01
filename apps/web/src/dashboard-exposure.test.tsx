import { screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockServer, owner, renderAt } from "./test-utils";

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => vi.unstubAllGlobals());

const dashboard = (exposure: object) => ({
  asOf: "2026-12-01",
  capital: { cashCents: 9_100_000, portfolioCents: 900_000, totalCents: 10_000_000 },
  income: { interestCents: 0, lateFeeCents: 0, netIncomeCents: 0, collectedThisMonthCents: 0 },
  loans: { active: 1, pendingSignature: 0, paidOff: 0, total: 1 },
  risk: { outstandingPrincipalCents: 900_000, overdueLoans: 0, overdueAmountCents: 0, par7Bp: 0, par30Bp: 0 },
  exposure,
  alerts: [],
  topOverdue: [],
  upcoming: [],
  recentPayments: [],
});

describe("tablero: mayor deudor y liquidez", () => {
  it("muestra quién concentra más capital, qué parte del capital es y cuántos días cubre la caja", async () => {
    mockServer({
      "GET /auth/me": { body: { user: owner } },
      "GET /dashboard": { body: dashboard({ largestBorrowerName: "Ana Pérez", largestBorrowerCents: 900_000, concentrationBp: 900, liquidityDays: 910 }) },
    });
    renderAt("/");

    expect(await screen.findByText(/Ana Pérez · L 9,000.00/)).toBeInTheDocument();
    expect(screen.getByText(/Tu caja cubre 910 días de desembolsos/)).toBeInTheDocument();
  });

  it("sin préstamos ni desembolsos recientes lo dice con claridad", async () => {
    mockServer({
      "GET /auth/me": { body: { user: owner } },
      "GET /dashboard": { body: dashboard({ largestBorrowerName: null, largestBorrowerCents: 0, concentrationBp: 0, liquidityDays: null }) },
    });
    renderAt("/");

    expect(await screen.findByText("Sin desembolsos recientes")).toBeInTheDocument();
  });
});

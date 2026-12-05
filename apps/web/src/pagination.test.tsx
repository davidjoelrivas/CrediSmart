import type { LoanSummaryView } from "@app/contracts";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loanSummary, mockServer, owner, renderAt } from "./test-utils";

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => vi.unstubAllGlobals());

const loansOf = (from: number, count: number): LoanSummaryView[] =>
  Array.from({ length: count }, (_, index) => ({ ...loanSummary, id: `loan-${from + index}`, code: `PR-${String(1000 - from - index).padStart(4, "0")}` }));

describe("paginación de listas", () => {
  it("préstamos: muestra «1–25 de 30», pide la página siguiente y vuelve a la primera al cambiar de pestaña", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      "GET /auth/me": { body: { user: owner } },
      "GET /notifications": { body: { unread: 0, notifications: [] } },
      "GET /loans": (call) => {
        const offset = Number(new URLSearchParams(call.query ?? "").get("offset") ?? 0);
        return { body: { loans: loansOf(offset, offset === 0 ? 25 : 5), page: { total: 30, limit: 25, offset } } };
      },
    });

    renderAt("/prestamos");

    expect(await screen.findByText("1–25 de 30")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Anterior" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Siguiente" }));
    expect(await screen.findByText("26–30 de 30")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Siguiente" })).toBeDisabled();
    expect(server.calls.some((call) => call.path === "/loans" && (call.query ?? "").includes("offset=25"))).toBe(true);

    await user.click(screen.getByRole("tab", { name: "Activos" }));
    await waitFor(() => expect(server.calls.at(-1)!.query ?? "").toContain("status=ACTIVE"));
    expect(server.calls.at(-1)!.query ?? "").not.toContain("offset=25");
  });

  it("si todo cabe en una página, no se muestran los botones", async () => {
    mockServer({
      "GET /auth/me": { body: { user: owner } },
      "GET /notifications": { body: { unread: 0, notifications: [] } },
      "GET /loans": { body: { loans: loansOf(0, 3), page: { total: 3, limit: 25, offset: 0 } } },
    });

    renderAt("/prestamos");

    await screen.findByText(loansOf(0, 3)[0]!.code);
    expect(screen.queryByRole("navigation", { name: "Páginas" })).not.toBeInTheDocument();
  });
});

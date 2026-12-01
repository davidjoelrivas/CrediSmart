import { INTERVIEW_ITEMS, type InterviewChecklistView } from "@app/contracts";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { collector, mockServer, renderAt } from "./test-utils";

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => vi.unstubAllGlobals());

const submission = {
  id: "55555555-5555-4555-8555-555555555555",
  applicantName: "Oscar David Pineda",
  phone: "99000003",
  receivedOn: "2026-11-27",
  formVersion: 1,
  outcome: "REVIEW",
  score: 3,
  reasons: [],
  answers: [],
  status: "NEW",
  decision: null,
  decisionNote: null,
  decidedOn: null,
  contradictsOutcome: null,
};

const checklistWith = (checked: string[]): InterviewChecklistView => ({
  submissionId: submission.id,
  items: INTERVIEW_ITEMS.map((item) => ({ key: item.key, label: item.label, checked: checked.includes(item.key) })),
  checkedCount: checked.length,
  totalCount: INTERVIEW_ITEMS.length,
  updatedOn: null,
});

describe("lista de verificación de la entrevista", () => {
  it("muestra los puntos, guarda al marcar y actualiza el avance", async () => {
    const user = userEvent.setup();
    let saved: string[] = [];
    const server = mockServer({
      "GET /auth/me": { body: { user: collector } },
      "GET /prescreening": { body: { submissions: [submission] } },
      "GET /prescreening/form": { body: { form: { slug: "mi-negocio", version: 1, isDefault: true, definition: { questions: [], rules: [], thresholds: { appliesMin: 5, reviewMin: 3 } } } } },
      [`GET /prescreening/${submission.id}`]: { body: { submission } },
      [`GET /prescreening/${submission.id}/checklist`]: () => ({ body: { checklist: checklistWith(saved) } }),
      [`PUT /prescreening/${submission.id}/checklist`]: (call) => {
        saved = (call.body as { checked: string[] }).checked;
        return { body: { checklist: checklistWith(saved) } };
      },
    });
    renderAt("/precalificacion");

    await user.click(await screen.findByRole("button", { name: "Oscar David Pineda" }));
    expect(await screen.findByText("0 de 7")).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: "Vi su DNI original y coincide con la persona" }));

    await waitFor(() => expect(server.last("PUT", `/prescreening/${submission.id}/checklist`)).toBeDefined());
    expect(server.last("PUT", `/prescreening/${submission.id}/checklist`)!.body).toEqual({ checked: ["IDENTITY"] });
    expect(await screen.findByText("1 de 7")).toBeInTheDocument();
  });

  it("una solicitud ya decidida muestra la lista sin poder cambiarla", async () => {
    mockServer({
      "GET /auth/me": { body: { user: collector } },
      "GET /prescreening": { body: { submissions: [{ ...submission, status: "DECIDED", decision: "DISCARD", decidedOn: "2026-11-28" }] } },
      "GET /prescreening/form": { body: { form: { slug: "mi-negocio", version: 1, isDefault: true, definition: { questions: [], rules: [], thresholds: { appliesMin: 5, reviewMin: 3 } } } } },
      [`GET /prescreening/${submission.id}`]: { body: { submission: { ...submission, status: "DECIDED", decision: "DISCARD", decidedOn: "2026-11-28" } } },
      [`GET /prescreening/${submission.id}/checklist`]: { body: { checklist: checklistWith(["IDENTITY", "INCOME"]) } },
    });
    renderAt("/precalificacion");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Oscar David Pineda" }));

    expect(await screen.findByText("2 de 7")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Vi su DNI original y coincide con la persona" })).toBeDisabled();
  });
});

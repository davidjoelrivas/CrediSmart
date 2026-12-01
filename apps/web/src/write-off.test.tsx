import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { collector, loanDetail, mockServer, owner, renderAt } from "./test-utils";

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => vi.unstubAllGlobals());

const active = { ...loanDetail, status: "ACTIVE" as const };

function server(user: typeof owner) {
  return mockServer({
    "GET /auth/me": { body: { user } },
    [`GET /loans/${active.id}`]: { body: { loan: active } },
    [`GET /loans/${active.id}/guarantor`]: { body: { guarantor: null } },
    [`GET /loans/${active.id}/signed-contracts`]: { body: { documents: [] } },
    [`GET /loans/${active.id}/contacts`]: { body: { contacts: [] } },
    [`POST /loans/${active.id}/write-off`]: { body: { loan: { ...active, status: "WRITTEN_OFF" } } },
  });
}

describe("castigar un préstamo", () => {
  it("exige un motivo y confirmar que no se deshace antes de habilitar el botón, y envía el motivo", async () => {
    const user = userEvent.setup();
    const mock = server(owner);
    renderAt(`/prestamos/${active.id}`);

    await user.click(await screen.findByRole("button", { name: "Castigar" }));
    const dialog = await screen.findByRole("dialog");
    const confirm = within(dialog).getByRole("button", { name: "Castigar préstamo" });
    expect(confirm).toBeDisabled();
    await user.type(within(dialog).getByLabelText(/Motivo del castigo/), "El cliente se fue del país");
    expect(confirm).toBeDisabled();
    await user.click(within(dialog).getByLabelText(/Entiendo que no se puede deshacer/));
    expect(confirm).toBeEnabled();
    await user.click(confirm);

    await waitFor(() => expect(mock.last("POST", `/loans/${active.id}/write-off`)).toBeDefined());
    expect(mock.last("POST", `/loans/${active.id}/write-off`)!.body).toEqual({ reason: "El cliente se fue del país" });
  });

  it("el cobrador no ve el botón", async () => {
    server(collector);
    renderAt(`/prestamos/${active.id}`);

    await screen.findByText(/Debe en total/);
    expect(screen.queryByRole("button", { name: "Castigar" })).not.toBeInTheDocument();
  });
});

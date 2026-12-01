import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { collector, mockServer, owner, renderAt } from "./test-utils";

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => vi.unstubAllGlobals());

describe("restablecer la contraseña de alguien del equipo", () => {
  it("el dueño crea una provisional, la ve una sola vez y no puede restablecer la suya desde aquí", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      "GET /auth/me": { body: { user: owner } },
      "GET /users": { body: { users: [owner, collector] } },
      "GET /payment-accounts": { body: { accounts: [] } },
      [`POST /users/${collector.id}/reset-password`]: { body: { fullName: collector.fullName, temporaryPassword: "Zx81kQp3LwT9" } },
    });
    renderAt("/usuarios");

    const buttons = await screen.findAllByRole("button", { name: "Restablecer contraseña" });
    expect(buttons).toHaveLength(1);
    await user.click(buttons[0]!);
    const dialog = await screen.findByRole("dialog");
    expect(server.last("POST", `/users/${collector.id}/reset-password`)).toBeUndefined();
    await user.click(within(dialog).getByRole("button", { name: "Crear contraseña provisional" }));

    expect(await within(await screen.findByRole("dialog")).findByText("Zx81kQp3LwT9")).toBeInTheDocument();
    expect(screen.getByText(/no se vuelve a mostrar/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Listo" }));
    await waitFor(() => expect(screen.queryByText("Zx81kQp3LwT9")).not.toBeInTheDocument());
  });
});

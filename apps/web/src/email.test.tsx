import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockServer, owner, renderAt } from "./test-utils";

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => vi.unstubAllGlobals());

const noSession = { "GET /auth/me": { status: 401, body: { error: { code: "UNAUTHORIZED", message: "x" } } } };
const ownerHome = {
  "GET /auth/me": { body: { user: owner } },
  "GET /dashboard": { status: 500, body: { error: { code: "X", message: "x" } } },
  "GET /notifications": { body: { notifications: [], unread: 0 } },
};

describe("recuperar la contraseña por correo", () => {
  it("el inicio de sesión ofrece «¿Olvidaste tu contraseña?» solo si el servidor tiene correo", async () => {
    mockServer({ ...noSession, "GET /public/features": { body: { features: { email: false } } } });
    const first = renderAt("/login");
    expect(await screen.findByRole("button", { name: "Entrar" })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("link", { name: "¿Olvidaste tu contraseña?" })).not.toBeInTheDocument());
    first.unmount();

    mockServer({ ...noSession, "GET /public/features": { body: { features: { email: true } } } });
    renderAt("/login");
    expect(await screen.findByRole("link", { name: "¿Olvidaste tu contraseña?" })).toHaveAttribute("href", "/recuperar");
  });

  it("pide el enlace y responde lo mismo exista o no la cuenta", async () => {
    const user = userEvent.setup();
    const server = mockServer({ ...noSession, "POST /auth/password-reset": { status: 202, body: { ok: true } } });
    renderAt("/recuperar");

    await user.type(await screen.findByLabelText("Correo"), "duena@ejemplo.com");
    await user.click(screen.getByRole("button", { name: "Enviarme el enlace" }));

    expect(await screen.findByRole("heading", { name: "Revisa tu correo" })).toBeInTheDocument();
    expect(server.last("POST", "/auth/password-reset")?.body).toEqual({ email: "duena@ejemplo.com" });
  });

  it("con el enlace del correo elige una contraseña nueva; el código viaja en el cuerpo, no en la dirección", async () => {
    const user = userEvent.setup();
    const server = mockServer({ ...noSession, "POST /auth/password-reset/confirm": { body: { ok: true } } });
    renderAt("/restablecer#codigo-del-enlace-0123456789");

    await user.type(await screen.findByLabelText("Contraseña nueva"), "otra-clave-nueva-456");
    await user.type(screen.getByLabelText("Repite la contraseña nueva"), "otra-clave-nueva-456");
    await user.click(screen.getByRole("button", { name: "Guardar contraseña" }));

    expect(await screen.findByRole("heading", { name: "Contraseña cambiada" })).toBeInTheDocument();
    expect(server.last("POST", "/auth/password-reset/confirm")?.body).toEqual({ token: "codigo-del-enlace-0123456789", newPassword: "otra-clave-nueva-456" });
  });

  it("sin el código del enlace, ofrece pedir uno nuevo", async () => {
    mockServer(noSession);
    renderAt("/restablecer");
    expect(await screen.findByRole("heading", { name: "Enlace incompleto" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Pedir un enlace nuevo" })).toHaveAttribute("href", "/recuperar");
  });
});

describe("Mi correo", () => {
  it("agrega el correo con un código y luego enciende los avisos por correo", async () => {
    const user = userEvent.setup();
    let account = { email: null as string | null, verified: false, notifications: true, mailEnabled: true };
    const server = mockServer({
      ...ownerHome,
      "GET /account/email": () => ({ body: { account } }),
      "POST /account/email/code": { status: 202, body: { ok: true } },
      "POST /account/email/verify": () => {
        account = { ...account, email: "duena@ejemplo.com", verified: true, notifications: false };
        return { body: { account } };
      },
      "PUT /account/email/notifications": (call) => {
        account = { ...account, notifications: (call.body as { enabled: boolean }).enabled };
        return { body: { account } };
      },
    });
    renderAt("/");

    await user.click(await screen.findByRole("button", { name: `Cuenta de ${owner.fullName}` }));
    await user.click(screen.getByRole("menuitem", { name: "Mi correo" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Tu cuenta todavía no tiene correo.")).toBeInTheDocument();
    expect(within(dialog).getByRole("checkbox")).toBeDisabled();

    await user.type(within(dialog).getByLabelText("Correo"), "Duena@Ejemplo.com");
    await user.click(within(dialog).getByRole("button", { name: "Enviarme un código" }));
    await user.type(await within(dialog).findByLabelText(/Código que llegó a duena@ejemplo.com/), "12a3456");
    await user.click(within(dialog).getByRole("button", { name: "Comprobar" }));

    expect(await within(dialog).findByText("Comprobado")).toBeInTheDocument();
    expect(server.last("POST", "/account/email/verify")?.body).toEqual({ code: "123456" });
    await user.click(within(dialog).getByRole("checkbox"));
    await waitFor(() => expect(within(dialog).getByRole("checkbox")).toBeChecked());
    expect(server.last("PUT", "/account/email/notifications")?.body).toEqual({ enabled: true });
  });

  it("si el servidor no tiene correo, lo dice y no ofrece nada que no funcione", async () => {
    const user = userEvent.setup();
    mockServer({ ...ownerHome, "GET /account/email": { body: { account: { email: owner.email, verified: false, notifications: true, mailEnabled: false } } } });
    renderAt("/");

    await user.click(await screen.findByRole("button", { name: `Cuenta de ${owner.fullName}` }));
    await user.click(screen.getByRole("menuitem", { name: "Mi correo" }));
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText(/todavía no está activo/)).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "Enviarme un código" })).not.toBeInTheDocument();
  });
});

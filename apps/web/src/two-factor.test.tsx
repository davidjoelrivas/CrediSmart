import type { SessionUser } from "@app/contracts";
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
const admin: SessionUser = { id: "u-admin", fullName: "Admin Plataforma", role: "PLATFORM_ADMIN", email: "admin@plataforma.test", phone: null, permissions: ["platform:manage"] };
// Clave de ejemplo inventada para la prueba (no es de ninguna cuenta).
const setupReply = { body: { setup: { secret: "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP", otpauthUri: "otpauth://totp/CrediSmart:duena%40ejemplo.com?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=CrediSmart" } } }; // secret-scan: allow
const CODES = ["ABCDE-FGHJK", "MNPQR-STUVW", "XYZ23-45678"];

describe("iniciar sesión con dos pasos", () => {
  async function fillPassword(user: ReturnType<typeof userEvent.setup>) {
    await user.type(await screen.findByLabelText("Correo o teléfono"), "duena@ejemplo.com");
    await user.type(screen.getByLabelText("Contraseña"), "una-clave-larga-123");
    await user.click(screen.getByRole("button", { name: "Entrar" }));
  }

  it("con la contraseña correcta pide el código de la app y, con él, entra", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      ...noSession,
      "POST /auth/login": { body: { twoFactorRequired: true, challenge: "reto-de-prueba-0123456789" } },
      "POST /auth/login/two-factor": { body: { user: owner } },
    });
    renderAt("/login");
    await fillPassword(user);

    expect(await screen.findByRole("heading", { name: "Verificación en dos pasos" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Contraseña")).not.toBeInTheDocument();
    const verify = screen.getByRole("button", { name: "Verificar" });
    expect(verify).toBeDisabled();
    await user.type(screen.getByLabelText("Código de verificación"), "123456");
    await user.click(verify);

    await waitFor(() => expect(server.last("POST", "/auth/login/two-factor")?.body).toEqual({ challenge: "reto-de-prueba-0123456789", code: "123456" }));
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Verificación en dos pasos" })).not.toBeInTheDocument());
  });

  it("un código equivocado deja intentar otra vez; un reto vencido vuelve a pedir la contraseña", async () => {
    const user = userEvent.setup();
    let answers = 0;
    mockServer({
      ...noSession,
      "POST /auth/login": { body: { twoFactorRequired: true, challenge: "reto-de-prueba-0123456789" } },
      "POST /auth/login/two-factor": () => {
        answers += 1;
        return answers === 1
          ? { status: 401, body: { error: { code: "UNAUTHORIZED", message: "El código no es correcto." } } }
          : { status: 401, body: { error: { code: "UNAUTHORIZED", message: "El inicio de sesión venció. Escribe tu contraseña de nuevo." } } };
      },
    });
    renderAt("/login");
    await fillPassword(user);

    await user.type(await screen.findByLabelText("Código de verificación"), "111111");
    await user.click(screen.getByRole("button", { name: "Verificar" }));
    expect(await screen.findByText("El código no es correcto.")).toBeInTheDocument();
    expect(screen.getByLabelText("Código de verificación")).toHaveValue("");

    await user.type(screen.getByLabelText("Código de verificación"), "ABCDE-FGHJK");
    await user.click(screen.getByRole("button", { name: "Verificar" }));
    expect(await screen.findByRole("button", { name: "Entrar" })).toBeInTheDocument();
    expect(screen.getByText(/El inicio de sesión venció/)).toBeInTheDocument();
  });

  it("«Volver» regresa a la contraseña", async () => {
    const user = userEvent.setup();
    mockServer({ ...noSession, "POST /auth/login": { body: { twoFactorRequired: true, challenge: "reto-de-prueba-0123456789" } } });
    renderAt("/login");
    await fillPassword(user);
    await user.click(await screen.findByRole("button", { name: "Volver" }));
    expect(await screen.findByRole("button", { name: "Entrar" })).toBeInTheDocument();
  });
});

describe("Mi seguridad", () => {
  async function openSecurity(user: ReturnType<typeof userEvent.setup>) {
    await user.click(await screen.findByRole("button", { name: `Cuenta de ${owner.fullName}` }));
    await user.click(screen.getByRole("menuitem", { name: "Mi seguridad" }));
    return screen.findByRole("dialog");
  }

  it("se activa con el código QR y el primer código; los códigos de respaldo se muestran una vez y hay que confirmarlos", async () => {
    const user = userEvent.setup();
    let enabled = false;
    const server = mockServer({
      ...ownerHome,
      "GET /account/two-factor": () => ({ body: { twoFactor: { enabled, required: false, backupCodesLeft: enabled ? 3 : 0 } } }),
      "POST /account/two-factor/setup": setupReply,
      "POST /account/two-factor/confirm": () => {
        enabled = true;
        return { body: { backupCodes: CODES } };
      },
    });
    renderAt("/");
    const dialog = await openSecurity(user);

    expect(await within(dialog).findByText("Desactivada")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Empezar" }));
    expect(await within(dialog).findByRole("img", { name: "Código QR para tu app autenticadora" })).toBeInTheDocument();
    expect(within(dialog).getByText("JBSW Y3DP EHPK 3PXP JBSW Y3DP EHPK 3PXP")).toBeInTheDocument();

    const activate = within(dialog).getByRole("button", { name: "Activar" });
    expect(activate).toBeDisabled();
    await user.type(within(dialog).getByLabelText(/Código de 6 dígitos/), "12a3456");
    await user.click(activate);

    expect(await within(dialog).findByText(/no se vuelven a mostrar/)).toBeInTheDocument();
    expect(server.last("POST", "/account/two-factor/confirm")?.body).toEqual({ code: "123456" });
    for (const code of CODES) expect(within(dialog).getByText(code)).toBeInTheDocument();
    // Todavía no se refrescó el estado: primero guarda sus códigos.
    const done = within(dialog).getByRole("button", { name: "Listo" });
    expect(done).toBeDisabled();
    await user.click(within(dialog).getByRole("checkbox", { name: /Ya guardé/ }));
    await user.click(done);
    await waitFor(() => expect(screen.queryByText(CODES[0]!)).not.toBeInTheDocument());
  });

  it("activada: muestra cuántos códigos de respaldo quedan y se desactiva con contraseña y código", async () => {
    const user = userEvent.setup();
    let enabled = true;
    const server = mockServer({
      ...ownerHome,
      "GET /account/two-factor": () => ({ body: { twoFactor: { enabled, required: false, backupCodesLeft: 2 } } }),
      "POST /account/two-factor/disable": () => {
        enabled = false;
        return { body: { ok: true } };
      },
    });
    renderAt("/");
    const dialog = await openSecurity(user);

    expect(await within(dialog).findByText("Activada")).toBeInTheDocument();
    expect(within(dialog).getByText(/Te quedan pocos códigos/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Desactivar" }));

    const ask = await screen.findByRole("dialog", { name: "Desactivar la verificación en dos pasos" });
    await user.type(within(ask).getByLabelText("Tu contraseña"), "una-clave-larga-123");
    await user.type(within(ask).getByLabelText(/Código de tu app/), "123456");
    await user.click(within(ask).getByRole("button", { name: "Desactivar" }));

    await waitFor(() => expect(server.last("POST", "/account/two-factor/disable")?.body).toEqual({ password: "una-clave-larga-123", code: "123456" }));
    expect(await screen.findByText("Desactivada")).toBeInTheDocument();
  });

  it("cuando el rol la exige, no ofrece desactivarla", async () => {
    const user = userEvent.setup();
    mockServer({ ...ownerHome, "GET /account/two-factor": { body: { twoFactor: { enabled: true, required: true, backupCodesLeft: 10 } } } });
    renderAt("/");
    const dialog = await openSecurity(user);
    expect(await within(dialog).findByText(/no se puede desactivar/)).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "Desactivar" })).not.toBeInTheDocument();
  });

  it("los códigos de respaldo nuevos piden un código de la app", async () => {
    const user = userEvent.setup();
    const server = mockServer({
      ...ownerHome,
      "GET /account/two-factor": { body: { twoFactor: { enabled: true, required: false, backupCodesLeft: 8 } } },
      "POST /account/two-factor/backup-codes": { body: { backupCodes: CODES } },
    });
    renderAt("/");
    const dialog = await openSecurity(user);
    await user.click(await within(dialog).findByRole("button", { name: "Códigos de respaldo nuevos" }));
    const ask = await screen.findByRole("dialog", { name: "Códigos de respaldo nuevos" });
    await user.type(within(ask).getByLabelText(/Código de tu app/), "654321");
    await user.click(within(ask).getByRole("button", { name: "Crear códigos nuevos" }));

    expect(await screen.findByText(CODES[0]!)).toBeInTheDocument();
    expect(server.last("POST", "/account/two-factor/backup-codes")?.body).toEqual({ code: "654321" });
  });
});

describe("administrador de plataforma", () => {
  it("sin la verificación en dos pasos no ve el panel: solo la pantalla para activarla", async () => {
    mockServer({
      "GET /auth/me": { body: { user: admin } },
      "GET /account/two-factor": { body: { twoFactor: { enabled: false, required: true, backupCodesLeft: 0 } } },
      "GET /platform/applications": { body: { applications: [] } },
    });
    renderAt("/");
    expect(await screen.findByRole("heading", { name: "Activa la verificación en dos pasos" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Empezar" })).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Mercado" })).not.toBeInTheDocument();
  });

  it("con la verificación activa entra a su panel", async () => {
    mockServer({
      "GET /auth/me": { body: { user: admin } },
      "GET /account/two-factor": { body: { twoFactor: { enabled: true, required: true, backupCodesLeft: 10 } } },
      "GET /platform/applications": { body: { applications: [] } },
      "GET /notifications": { body: { notifications: [], unread: 0 } },
    });
    renderAt("/");
    expect(await screen.findByRole("tab", { name: "Mercado" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Activa la verificación en dos pasos" })).not.toBeInTheDocument();
  });
});

describe("quitar los dos pasos a quien perdió su teléfono", () => {
  it("el dueño ve quién la tiene y se la quita a alguien de su equipo", async () => {
    const user = userEvent.setup();
    let carlosTwoFactor = true;
    const server = mockServer({
      ...ownerHome,
      "GET /users": () => ({
        body: {
          users: [
            { ...owner, twoFactor: false },
            { id: "u-carlos", fullName: "Carlos Cobrador", role: "COLLECTOR", email: "carlos@ejemplo.com", phone: null, permissions: [], twoFactor: carlosTwoFactor },
            { id: "u-ana", fullName: "Ana Contadora", role: "ACCOUNTANT", email: "ana@ejemplo.com", phone: null, permissions: [], twoFactor: false },
          ],
        },
      }),
      "POST /users/u-carlos/two-factor/reset": () => {
        carlosTwoFactor = false;
        return { body: { fullName: "Carlos Cobrador" } };
      },
    });
    renderAt("/usuarios");

    const row = (await screen.findByText("Carlos Cobrador")).closest("tr")!;
    expect(within(row).getByText("Activada")).toBeInTheDocument();
    expect(within(screen.getByText("Ana Contadora").closest("tr")!).queryByRole("button", { name: "Quitar dos pasos" })).not.toBeInTheDocument();

    await user.click(within(row).getByRole("button", { name: "Quitar dos pasos" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/perdió su teléfono/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Quitar verificación en dos pasos" }));

    await waitFor(() => expect(server.last("POST", "/users/u-carlos/two-factor/reset")).toBeDefined());
    await waitFor(() => expect(within(screen.getByText("Carlos Cobrador").closest("tr")!).queryByRole("button", { name: "Quitar dos pasos" })).not.toBeInTheDocument());
  });
});

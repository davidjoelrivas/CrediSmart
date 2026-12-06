import type { SessionUser } from "@app/contracts";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockServer, owner, renderAt } from "./test-utils";

/**
 * Accesibilidad automática (axe-core, la herramienta estándar de la industria): cada pantalla principal se revisa contra
 * las reglas WCAG que se pueden comprobar sin un navegador real (nombres de botones y campos, roles, estructura, ARIA).
 * El contraste de colores tiene su propia prueba (las paletas se miden aparte), porque jsdom no pinta la página.
 */
async function violationsOf(): Promise<string[]> {
  const results = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } });
  return results.violations.map((violation) => `${violation.id}: ${violation.help} (${violation.nodes.length})`);
}

const noSession = { "GET /auth/me": { status: 401, body: { error: { code: "UNAUTHORIZED", message: "x" } } } };
const applicant: SessionUser = { id: "u-juan", fullName: "Juan Pérez", role: "APPLICANT", email: null, phone: "99887766", permissions: ["marketplace:request"] };
const admin: SessionUser = { id: "u-admin", fullName: "Admin Plataforma", role: "PLATFORM_ADMIN", email: "admin@plataforma.test", phone: null, permissions: ["platform:manage"] };

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => vi.unstubAllGlobals());

describe("accesibilidad de las pantallas principales", () => {
  it.each([
    ["la portada", "/", "Necesito un crédito"],
    ["los planes", "/planes", "Planes para prestamistas"],
    ["crear cuenta de solicitante", "/credito/registro", "Crear mi cuenta"],
    ["solicitar acceso de prestamista", "/prestamistas/solicitar", "Enviar solicitud"],
    ["el inicio de sesión", "/login", "Inicia sesión"],
    ["olvidé mi contraseña", "/recuperar", "Enviarme el enlace"],
    ["elegir una contraseña nueva", "/restablecer#codigo-del-enlace-0123456789", "Guardar contraseña"],
  ])("%s no tiene fallas de accesibilidad", async (_name, path, text) => {
    mockServer(noSession);
    renderAt(path);
    await screen.findAllByText(text);

    expect(await violationsOf()).toEqual([]);
  });

  it("el segundo paso del inicio de sesión (código de la app) no tiene fallas", async () => {
    const user = userEvent.setup();
    mockServer({ ...noSession, "POST /auth/login": { body: { twoFactorRequired: true, challenge: "reto-de-prueba-0123456789" } } });
    renderAt("/login");
    await user.type(await screen.findByLabelText("Correo o teléfono"), "duena@ejemplo.com");
    await user.type(screen.getByLabelText("Contraseña"), "una-clave-larga-123");
    await user.click(screen.getByRole("button", { name: "Entrar" }));
    await screen.findByLabelText("Código de verificación");

    expect(await violationsOf()).toEqual([]);
  });

  it("la pantalla que obliga al administrador a activar los dos pasos no tiene fallas", async () => {
    mockServer({
      "GET /auth/me": { body: { user: admin } },
      "GET /account/two-factor": { body: { twoFactor: { enabled: false, required: true, backupCodesLeft: 0 } } },
    });
    renderAt("/");
    await screen.findByRole("heading", { name: "Activa la verificación en dos pasos" });

    expect(await violationsOf()).toEqual([]);
  });

  it("el tablero del dueño, con la barra superior y el menú, no tiene fallas", async () => {
    mockServer({
      "GET /auth/me": { body: { user: owner } },
      "GET /dashboard": { status: 403, body: { error: { code: "FORBIDDEN", message: "x" } } },
      "GET /borrowers": { body: { borrowers: [] } },
      "GET /notifications": { body: { unread: 0, notifications: [] } },
    });
    renderAt("/clientes");
    await screen.findByRole("button", { name: /^Cuenta de / });

    expect(await violationsOf()).toEqual([]);
  });

  it("la lista de clientes del dueño, con la cartera de cada cobrador y las casillas para asignar, no tiene fallas", async () => {
    mockServer({
      "GET /auth/me": { body: { user: owner } },
      "GET /notifications": { body: { unread: 0, notifications: [] } },
      "GET /users": { body: { users: [{ ...owner, twoFactor: false, status: "ACTIVE" }, { id: "u-ana", fullName: "Ana", role: "COLLECTOR", email: null, phone: "99887766", permissions: [], twoFactor: false, status: "ACTIVE" }] } },
      "GET /borrowers": { body: { borrowers: [{ id: "b-1", fullName: "María López", nationalIdMasked: "****-****-12345", phone: "99887766", address: null, status: "ACTIVE", privacyConsentOn: null, createdOn: "2026-11-27", collectorId: "u-ana" }], page: { total: 1, limit: 25, offset: 0 } } },
    });
    renderAt("/clientes");
    await screen.findByText("María López");

    expect(await violationsOf()).toEqual([]);
  });

  it("la pantalla del solicitante no tiene fallas", async () => {
    mockServer({
      "GET /auth/me": { body: { user: applicant } },
      "GET /marketplace/requests/mine": { body: { requests: [] } },
      "GET /notifications": { body: { unread: 0, notifications: [] } },
    });
    renderAt("/mercado");
    await screen.findByRole("button", { name: "Publicar mi solicitud" });

    expect(await violationsOf()).toEqual([]);
  });

  it("el panel de plataforma no tiene fallas", async () => {
    mockServer({
      "GET /auth/me": { body: { user: admin } },
      "GET /platform/applications": { body: { applications: [] } },
      "GET /notifications": { body: { unread: 0, notifications: [] } },
    });
    renderAt("/");
    await screen.findByRole("tab", { name: "Mercado" });

    expect(await violationsOf()).toEqual([]);
  });
});

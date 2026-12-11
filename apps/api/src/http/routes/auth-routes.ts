import {
  changePasswordRequest,
  createUserRequest,
  emailCodeRequest,
  emailNotificationsRequest,
  emailVerifyRequest,
  loginRequest,
  passwordResetConfirmRequest,
  passwordResetRequest,
  twoFactorConfirmRequest,
  twoFactorDisableRequest,
  twoFactorLoginRequest,
  type LoginResponse,
} from "@app/contracts";
import { z } from "zod";
import type { FastifyInstance, FastifyReply } from "fastify";
import { TwoFactorRequiredError, type LoginResult } from "../../modules/identity/application/login";
import { effectivePermissions, type User } from "../../modules/identity/domain/user";
import { sessionUserOf } from "../presenters";
import { authorize, contextOf, requireSession, SESSION_COOKIE } from "../security";
import type { AppConfig } from "../config";
import type { Services } from "../services";

export function registerAuthRoutes(app: FastifyInstance, services: Services, config: AppConfig): void {
  /** La sesión nace en la cookie (httpOnly): el token nunca llega al JavaScript de la página. */
  /** La sesión lleva los permisos efectivos (rol menos módulos apagados) y el perfil del negocio (nombre, tipo y módulos). */
  const sessionFor = async (user: User) => {
    const disabled = await services.businessProfiles.disabledModulesOf(user.organizationId);
    return sessionUserOf(user, effectivePermissions(user.role, disabled), await services.businessProfiles.view(user.organizationId));
  };

  const startSession = async (reply: FastifyReply, result: LoginResult): Promise<LoginResponse> => {
    void reply.setCookie(SESSION_COOKIE, result.token, {
      httpOnly: true,
      secure: config.secureCookies,
      sameSite: "lax",
      path: "/",
      expires: result.expiresAt,
    });
    return { user: await sessionFor(result.user) };
  };

  app.post(
    "/api/v1/auth/login",
    { config: { rateLimit: { max: config.loginRateLimitPerMinute, timeWindow: "1 minute" } } },
    async (request, reply): Promise<LoginResponse> => {
      const body = loginRequest.parse(request.body);
      try {
        return await startSession(
          reply,
          await services.login.execute({
            login: body.login,
            password: body.password,
            organizationSlug: body.organization,
            userAgent: request.headers["user-agent"] ?? null,
            ip: request.ip,
          }),
        );
      } catch (error) {
        // La contraseña es correcta y la cuenta tiene dos pasos: todavía no hay sesión, solo el reto para el código.
        if (error instanceof TwoFactorRequiredError) {
          return { twoFactorRequired: true, challenge: error.challenge };
        }
        throw error;
      }
    },
  );

  // Segundo paso: el código de la app autenticadora (o uno de respaldo) convierte el reto en sesión.
  app.post(
    "/api/v1/auth/login/two-factor",
    { config: { rateLimit: { max: config.loginRateLimitPerMinute, timeWindow: "1 minute" } } },
    async (request, reply): Promise<LoginResponse> => {
      const body = twoFactorLoginRequest.parse(request.body);
      return startSession(reply, await services.completeTwoFactorLogin.execute({ ...body, userAgent: request.headers["user-agent"] ?? null, ip: request.ip }));
    },
  );

  app.post("/api/v1/auth/logout", async (request, reply) => {
    await services.logout.execute(request.cookies[SESSION_COOKIE]);
    void reply.clearCookie(SESSION_COOKIE, { path: "/" });
    return { ok: true };
  });

  app.get("/api/v1/auth/me", { preHandler: requireSession(services, { allowTwoFactorSetup: true }) }, async (request) => {
    const auth = request.auth!;
    const user = (await services.users.findById(auth.userId))!;
    return { user: await sessionFor(user) };
  });

  app.post("/api/v1/auth/change-password", { preHandler: requireSession(services) }, async (request) => {
    const body = changePasswordRequest.parse(request.body);
    await services.changePassword.execute({
      userId: request.auth!.userId,
      currentSessionId: request.auth!.sessionId,
      currentPassword: body.currentPassword,
      newPassword: body.newPassword,
    });
    return { ok: true };
  });

  // Qué funciones opcionales están encendidas (la web muestra «¿Olvidaste tu contraseña?» solo si hay correo).
  app.get("/api/v1/public/features", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } }, async () => ({ features: { email: services.mailEnabled } }));

  // «¿Olvidaste tu contraseña?»: la respuesta es la misma exista o no la cuenta.
  app.post("/api/v1/auth/password-reset", { config: { rateLimit: { max: 5, timeWindow: "15 minutes" } } }, async (request, reply) => {
    const body = passwordResetRequest.parse(request.body);
    await services.passwordRecovery.request(body.email);
    void reply.status(202);
    return { ok: true };
  });

  app.post("/api/v1/auth/password-reset/confirm", { config: { rateLimit: { max: 10, timeWindow: "15 minutes" } } }, async (request) => {
    const body = passwordResetConfirmRequest.parse(request.body);
    await services.passwordRecovery.confirm(body.token, body.newPassword);
    return { ok: true };
  });

  // El correo de mi cuenta: agregarlo o cambiarlo con un código, y encender o apagar los avisos por correo.
  app.get("/api/v1/account/email", { preHandler: requireSession(services) }, async (request) => ({ account: await services.emailAccount.status(request.auth!.userId) }));

  app.post("/api/v1/account/email/code", { preHandler: requireSession(services), config: { rateLimit: { max: 5, timeWindow: "15 minutes" } } }, async (request, reply) => {
    const body = emailCodeRequest.parse(request.body);
    await services.emailAccount.sendCode(request.auth!.userId, body.email);
    void reply.status(202);
    return { ok: true };
  });

  app.post("/api/v1/account/email/verify", { preHandler: requireSession(services), config: { rateLimit: { max: 10, timeWindow: "15 minutes" } } }, async (request) => {
    const body = emailVerifyRequest.parse(request.body);
    return { account: await services.emailAccount.verify(request.auth!.userId, body.code) };
  });

  app.put("/api/v1/account/email/notifications", { preHandler: requireSession(services) }, async (request) => {
    const body = emailNotificationsRequest.parse(request.body);
    return { account: await services.emailAccount.setNotifications(request.auth!.userId, body.enabled) };
  });

  // Mi seguridad: la verificación en dos pasos (app autenticadora). Quien está obligado a tenerla y aún no la activa
  // solo puede usar estas rutas.
  const twoFactorSession = { preHandler: requireSession(services, { allowTwoFactorSetup: true }) };
  const twoFactorSensitive = { ...twoFactorSession, config: { rateLimit: { max: 10, timeWindow: "15 minutes" } } };

  app.get("/api/v1/account/two-factor", twoFactorSession, async (request) => ({ twoFactor: await services.twoFactorAccount.status(request.auth!.userId) }));

  app.post("/api/v1/account/two-factor/setup", twoFactorSensitive, async (request) => ({ setup: await services.twoFactorAccount.begin(request.auth!.userId) }));

  app.post("/api/v1/account/two-factor/confirm", twoFactorSensitive, async (request) => {
    const body = twoFactorConfirmRequest.parse(request.body);
    return services.twoFactorAccount.confirm(request.auth!.userId, body.code, request.auth!.sessionId);
  });

  app.post("/api/v1/account/two-factor/backup-codes", twoFactorSensitive, async (request) => {
    const body = twoFactorConfirmRequest.parse(request.body);
    return services.twoFactorAccount.regenerateBackupCodes(request.auth!.userId, body.code);
  });

  app.post("/api/v1/account/two-factor/disable", twoFactorSensitive, async (request) => {
    const body = twoFactorDisableRequest.parse(request.body);
    await services.twoFactorAccount.disable(request.auth!.userId, body.password, body.code);
    return { ok: true };
  });

  app.get("/api/v1/users", { preHandler: authorize(services, "users:manage") }, async (request) => {
    const users = await services.users.listByOrganization(contextOf(request).organizationId);
    const withTwoFactor = await services.twoFactor.enabledAmong(users.map((user) => user.id));
    return { users: users.map((user) => ({ ...sessionUserOf(user), twoFactor: withTwoFactor.has(user.id), status: user.status })) };
  });

  // El dueño quita la verificación en dos pasos de alguien de su equipo que perdió su teléfono.
  app.post("/api/v1/users/:id/two-factor/reset", { preHandler: authorize(services, "users:manage"), config: { rateLimit: { max: 20, timeWindow: "1 minute" } } }, async (request) => {
    const { id } = z.object({ id: z.uuid() }).parse(request.params);
    return services.resetTwoFactor.execute(contextOf(request), id, "OWNER");
  });

  // El dueño restablece la contraseña de alguien que la olvidó: se muestra la provisional UNA sola vez.
  app.post("/api/v1/users/:id/reset-password", { preHandler: authorize(services, "users:manage"), config: { rateLimit: { max: 20, timeWindow: "1 minute" } } }, async (request) => {
    const { id } = z.object({ id: z.uuid() }).parse(request.params);
    const result = await services.resetUserPassword.execute(contextOf(request), id);
    return { fullName: result.fullName, temporaryPassword: result.temporaryPassword };
  });

  app.post("/api/v1/users", { preHandler: authorize(services, "users:manage") }, async (request, reply) => {
    const body = createUserRequest.parse(request.body);
    // Con límite de usuarios según el plan del prestamista.
    const user = await services.createStaffUser.execute({
      ...body,
      organizationId: contextOf(request).organizationId,
    });
    void reply.status(201);
    return { user: sessionUserOf(user) };
  });
}

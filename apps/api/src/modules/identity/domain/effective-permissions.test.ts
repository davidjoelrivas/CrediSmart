import { describe, expect, it } from "vitest";
import { effectivePermissions, permissionsOf } from "./user";

describe("permisos efectivos (rol menos módulos apagados)", () => {
  it("sin módulos apagados son los del rol", () => {
    expect(effectivePermissions("OWNER", [])).toEqual(permissionsOf("OWNER"));
  });

  it("un módulo apagado quita solo sus permisos", () => {
    const owner = effectivePermissions("OWNER", ["ACCOUNTING", "PRESCREENING"]);
    expect(owner).not.toContain("accounting:read");
    expect(owner).not.toContain("reconciliation:read");
    expect(owner).not.toContain("prescreening:decide");
    expect(owner).toContain("loans:approve");
    expect(owner).toContain("capital:manage");
    expect(owner.length).toBe(permissionsOf("OWNER").length - 4);
  });

  it("sin equipo, el cobrador y el contador no pueden hacer nada; el dueño pierde administrar personas", () => {
    expect(effectivePermissions("COLLECTOR", ["TEAM"])).toEqual([]);
    expect(effectivePermissions("ACCOUNTANT", ["TEAM"])).toEqual([]);
    expect(effectivePermissions("OWNER", ["TEAM"])).not.toContain("users:manage");
  });

  it("los módulos no tocan a quien pide crédito ni a la plataforma", () => {
    expect(effectivePermissions("APPLICANT", ["MARKETPLACE"])).toEqual(["marketplace:request"]);
    expect(effectivePermissions("PLATFORM_ADMIN", ["TEAM", "API"])).toEqual(["platform:manage"]);
  });
});

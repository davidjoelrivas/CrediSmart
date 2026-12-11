import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMemoryServices } from "../testing/memory-services";
import { buildApp } from "./app";
import { SESSION_COOKIE } from "./security";
import { classifySiteRoute, looksLikeFile } from "./site";

describe("rutas de la aplicación web", () => {
  it("toda pantalla declarada en la web existe para el servidor (si no, al abrir o recargar su dirección sale un 404)", () => {
    const app = readFileSync(join(__dirname, "../../../web/src/App.tsx"), "utf8");
    const paths = [...app.matchAll(/path="([^"]+)"/g)].map((match) => match[1]!).filter((path) => path !== "*");
    expect(paths.length).toBeGreaterThan(30);
    for (const path of paths) {
      // Los parámetros (:id, :slug) se prueban con un valor cualquiera.
      expect(classifySiteRoute(path.replace(/:[a-z]+/gi, "x1")), path).not.toBe("unknown");
    }
  });

  it("el ranking es público y el catálogo es privado", () => {
    expect(classifySiteRoute("/ranking")).toBe("public");
    expect(classifySiteRoute("/catalogo")).toBe("private");
    expect(classifySiteRoute("/catalogo/vender?articulo=1")).toBe("private");
  });

  it("reconoce las pantallas públicas", () => {
    for (const path of ["/", "/login", "/privacidad", "/planes", "/credito", "/prestamistas/solicitar", "/l/mauricio", "/verificar/ABC123", "/constancia/ABCDEFGH2345", "/aplicar/credito-inteligente", "/login?x=1", "/login/", "/recuperar", "/restablecer"]) {
      expect(classifySiteRoute(path), path).toBe("public");
    }
  });

  it("reconoce las pantallas privadas, con o sin detalle", () => {
    for (const path of ["/clientes", "/clientes/01900000", "/prestamos/nuevo", "/portal", "/portal/prestamos/1", "/ruta", "/contabilidad", "/plataforma", "/configuracion?x=1"]) {
      expect(classifySiteRoute(path), path).toBe("private");
    }
  });

  it("no confunde una dirección inventada con una pantalla real", () => {
    for (const path of ["/nada", "/ruta-que-no-existe", "/clientesx", "/admin", "/wp-login.php", "/prestamosnuevo"]) {
      expect(classifySiteRoute(path), path).toBe("unknown");
    }
  });

  it("distingue una pantalla de un archivo", () => {
    expect(looksLikeFile("/robots.txt")).toBe(true);
    expect(looksLikeFile("/assets/index-abc123.js")).toBe(true);
    expect(looksLikeFile("/prestamos/PR-0001")).toBe(false);
    expect(looksLikeFile("/clientes?q=ana.maria")).toBe(false);
  });
});

describe("sitio web servido por el servidor", () => {
  let folder: string;
  let app: FastifyInstance;

  beforeEach(async () => {
    folder = mkdtempSync(join(tmpdir(), "credismart-web-"));
    writeFileSync(join(folder, "index.html"), "<!doctype html><title>Inicio</title><div id=root></div>");
    writeFileSync(join(folder, "404.html"), "<!doctype html><title>Página no encontrada</title><h1>404</h1>");
    writeFileSync(join(folder, "robots.txt"), "User-agent: *\nDisallow: /api/\n");
    writeFileSync(join(folder, "verificacion.txt"), "CODIGO-DE-PRUEBA\n");
    mkdirSync(join(folder, "assets"));
    const system = createMemoryServices({ today: "2026-12-01" });
    app = await buildApp(system.services, { webDist: folder, globalRateLimitPerMinute: 10_000 });
  });

  afterEach(async () => {
    await app.close();
    rmSync(folder, { recursive: true, force: true });
  });

  it("entrega la pantalla principal y el inicio de sesión", async () => {
    for (const url of ["/", "/login", "/privacidad"]) {
      const response = await app.inject({ method: "GET", url });
      expect(response.statusCode, url).toBe(200);
      expect(response.body).toContain("<title>Inicio</title>");
    }
  });

  it("responde también a HEAD en las pantallas reales", async () => {
    const response = await app.inject({ method: "HEAD", url: "/login" });
    expect(response.statusCode).toBe(200);
  });

  it("sirve robots.txt y el código de verificación como archivos de texto", async () => {
    const robots = await app.inject({ method: "GET", url: "/robots.txt" });
    expect(robots.statusCode).toBe(200);
    expect(robots.headers["content-type"]).toContain("text/plain");
    expect(robots.body).toContain("Disallow: /api/");

    const code = await app.inject({ method: "GET", url: "/verificacion.txt" });
    expect(code.statusCode).toBe(200);
    expect(code.body.trim()).toBe("CODIGO-DE-PRUEBA");
  });

  it("una dirección inventada da 404 con una página clara, no la pantalla principal", async () => {
    const response = await app.inject({ method: "GET", url: "/ruta-que-no-existe", headers: { accept: "text/html" } });
    expect(response.statusCode).toBe(404);
    expect(response.headers["content-type"]).toContain("text/html");
    expect(response.body).toContain("Página no encontrada");
  });

  it("un archivo que no existe da 404 en JSON", async () => {
    const response = await app.inject({ method: "GET", url: "/sitemap.xml", headers: { accept: "text/html" } });
    expect(response.statusCode).toBe(404);
    expect(response.json().error.code).toBe("NOT_FOUND");
  });

  it("una pantalla privada sin sesión manda al inicio de sesión y no entrega la pantalla", async () => {
    for (const url of ["/clientes", "/prestamos/nuevo", "/portal", "/contabilidad"]) {
      const response = await app.inject({ method: "GET", url });
      expect(response.statusCode, url).toBe(302);
      expect(response.headers.location).toBe("/login");
      expect(response.body).not.toContain("Inicio");
    }
  });

  it("una pantalla privada con una cookie de sesión carga la aplicación (la validez de la sesión la comprueba la API)", async () => {
    const response = await app.inject({ method: "GET", url: "/clientes", cookies: { [SESSION_COOKIE]: "cualquier-valor" } });
    expect(response.statusCode).toBe(200);
  });

  it("la API sigue respondiendo en JSON y no se confunde con el sitio", async () => {
    const response = await app.inject({ method: "GET", url: "/api/v1/nada" });
    expect(response.statusCode).toBe(404);
    expect(response.json().error.code).toBe("NOT_FOUND");
  });

  it("todas las respuestas llevan la política de permisos del navegador", async () => {
    const response = await app.inject({ method: "GET", url: "/api/v1/health" });
    expect(response.headers["permissions-policy"]).toContain("geolocation=(self)");
    expect(response.headers["permissions-policy"]).toContain("camera=()");
  });
});

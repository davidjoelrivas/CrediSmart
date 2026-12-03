import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// En desarrollo, la web (puerto 5173) reenvía /api al servidor (puerto 3000): así la cookie de sesión
// es del mismo origen, igual que en producción.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { "/api": { target: "http://localhost:3000", changeOrigin: false } },
  },
  // cssTarget: sin esto el compilador reescribe «@media (max-width: 860px)» como «(width<=860px)», sintaxis nueva que
  // herramientas de revisión y navegadores algo antiguos no reconocen. Con este objetivo se conserva la forma clásica.
  build: { outDir: "dist", sourcemap: false, cssTarget: ["chrome90", "safari14", "firefox90"] },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test-setup.ts"],
    css: false,
  },
});

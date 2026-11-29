import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Configuración local: evita heredar el vitest.config.ts del frontend
    // cuando se ejecutan las pruebas desde esta carpeta.
    root: __dirname,
    include: ["tests/**/*.test.ts"],
    environment: "node",
  },
});

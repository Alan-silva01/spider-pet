import { defineConfig } from "vite";
import { resolve } from "node:path";

// Configuração recomendada pelo Tauri 2: porta fixa, sem limpar a tela
// e sem observar a pasta do Rust (o próprio `tauri dev` recompila o Rust).
export default defineConfig({
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**"] },
  },
  envPrefix: ["VITE_", "TAURI_ENV_"],
  build: {
    target: "es2022",
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: {
      // Duas páginas: a do personagem (uma janela por monitor) e a de configurações.
      input: {
        pet: resolve(import.meta.dirname, "index.html"),
        settings: resolve(import.meta.dirname, "settings.html"),
        chat: resolve(import.meta.dirname, "chat.html"),
      },
    },
  },
});

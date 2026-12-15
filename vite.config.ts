import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";
import fs from "fs";
import type { Plugin } from "vite";

// La versión se muestra en el panel y en el portal del repartidor para saber qué está publicado.
const VERSION = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "package.json"), "utf8")).version as string;

// Escribe /precargas.json con el código que la portada necesita. El Worker los anuncia en el HTML de "/" para que el teléfono los pida desde
// el principio, en vez de esperar a que arranque la app. Las demás pantallas no se ven afectadas.
function precargasDeLaPortada(): Plugin {
  return {
    name: "delywa-precargas",
    apply: "build",
    generateBundle(_opts, bundle) {
      const chunks = Object.values(bundle).filter((b) => b.type === "chunk") as Array<import("rollup").OutputChunk>;
      const entrada = chunks.find((c) => c.isEntry);
      const home = chunks.find((c) => c.facadeModuleId?.replace(/\\/g, "/").endsWith("client/src/pages/home.tsx"));
      if (!entrada || !home) return;
      const yaCargados = new Set<string>([entrada.fileName]);
      const pendientes = [...entrada.imports];
      while (pendientes.length) { const f = pendientes.pop()!; if (!yaCargados.has(f)) { yaCargados.add(f); pendientes.push(...(chunks.find((c) => c.fileName === f)?.imports || [])); } }
      const modulos: string[] = [];
      const visitar = (f: string) => {
        if (yaCargados.has(f) || modulos.includes(f)) return;
        modulos.push(f);
        for (const i of chunks.find((c) => c.fileName === f)?.imports || []) visitar(i);
      };
      visitar(home.fileName);
      // Las letras no se adelantan: con la red lenta del teléfono le quitan velocidad al código (medido).
      this.emitFile({ type: "asset", fileName: "precargas.json", source: JSON.stringify({ "/": { modulos: modulos.map((f) => `/${f}`) } }) });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), precargasDeLaPortada()],
  define: { __DELYWA_VERSION__: JSON.stringify(VERSION) },
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "client", "src"),
      "@shared": path.resolve(import.meta.dirname, "shared"),
      "@assets": path.resolve(import.meta.dirname, "client", "src", "assets"),
    },
  },
  root: path.resolve(import.meta.dirname, "client"),
  build: {
    outDir: path.resolve(import.meta.dirname, "dist/client"),
    emptyOutDir: true,
    rollupOptions: {
      output: {
        // Librerías base en archivos aparte: el navegador las guarda y no las vuelve a bajar en cada versión.
        // Las gráficas, los mapas y el PDF quedan dentro de las pantallas que los usan (no en la portada).
        manualChunks(id) {
          if (!id.includes("node_modules")) return undefined;
          if (/[\\/]node_modules[\\/](react|react-dom|scheduler|wouter)[\\/]/.test(id)) return "react";
          if (id.includes("@tanstack")) return "query";
          if (id.includes("@radix-ui")) return "ui";
          if (id.includes("lucide-react")) return "iconos";
          return undefined;
        },
      },
    },
  },
  server: {
    port: 5173,
    // En desarrollo la API corre con `npm run dev:worker` (wrangler dev, puerto 8787).
    proxy: {
      "/api": "http://localhost:8787",
      "/uploads": "http://localhost:8787",
      "/compartir": "http://localhost:8787",
    },
  },
});

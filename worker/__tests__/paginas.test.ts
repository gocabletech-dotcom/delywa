// @vitest-environment node
// Título, descripción, canónica y 404 de cada página; una sola dirección. D1 local; los archivos de la app, simulados.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { colmados } from "@shared/schema";
import { PAGINAS, resolverRuta } from "@shared/paginas";
import { createTestApp } from "./helpers";
import { redireccionCanonica, servirPagina } from "../lib/paginas";

let t: Awaited<ReturnType<typeof createTestApp>>;
const SHELL = `<!DOCTYPE html><html lang="es"><head><title>Viejo</title><meta property="og:title" content="Viejo" /><meta property="og:description" content="Vieja" /></head><body><div id="root"></div></body></html>`;
const assets = {
  fetch: async (r: Request | string) => {
    const url = new URL(typeof r === "string" ? r : r.url);
    if (url.pathname === "/delywa-logo.png") return new Response("png", { headers: { "content-type": "image/png" } });
    if (url.pathname === "/precargas.json") return new Response(JSON.stringify({ "/": { modulos: ["/assets/home-abc.js", "https://malo.example/x.js"] } }), { headers: { "content-type": "application/json" } });
    return new Response(SHELL, { headers: { "content-type": "text/html; charset=utf-8" } }); // como el modo «una sola página»
  },
};
const pedir = (ruta: string, host = "https://delywa.com") => servirPagina(new Request(`${host}${ruta}`), { ...t.env, ASSETS: assets } as any);

beforeAll(async () => {
  t = await createTestApp();
  await t.db.insert(colmados).values({ nombre: "Colmado La Esquina", slug: "colmado-la-esquina", whatsappNumero: "18094550001", direccion: "Calle 1", planId: 1, estado: "activo" });
}, 60_000);
afterAll(async () => { await t?.dispose(); });

describe("una sola dirección", () => {
  it("http y www pasan con 301 a https://delywa.com, con la misma ruta", () => {
    const r1 = redireccionCanonica(new Request("http://delywa.com/legal?x=1"))!;
    expect(r1.status).toBe(301);
    expect(r1.headers.get("location")).toBe("https://delywa.com/legal?x=1");
    expect(redireccionCanonica(new Request("https://www.delywa.com/manual"))!.headers.get("location")).toBe("https://delywa.com/manual");
    expect(redireccionCanonica(new Request("http://colmadoelsol.delywa.com/"))!.headers.get("location")).toBe("https://colmadoelsol.delywa.com/");
    expect(redireccionCanonica(new Request("https://delywa.com/"))).toBeNull();
    expect(redireccionCanonica(new Request("http://localhost:8799/"))).toBeNull();
  });
});

describe("cada página con lo suyo", () => {
  it("las públicas llevan título, descripción, canónica y Open Graph propios", async () => {
    for (const [ruta, p] of Object.entries(PAGINAS)) {
      const r = await pedir(ruta);
      expect(r.status).toBe(200);
      const html = await r.text();
      expect(html).toContain(`<title>${p.titulo}</title>`);
      expect(html).toContain(`<meta name="description" content="${p.descripcion}" />`);
      expect(html.match(/name="description"/g)).toHaveLength(1);
      expect(html).toContain(`<meta property="og:title" content="${p.titulo}" />`);
      expect(html).toContain(p.indexar ? 'content="index, follow"' : 'content="noindex, nofollow"');
      expect(html).toContain(`<link rel="canonical" href="https://delywa.com${ruta}" />`);
      expect(html).toContain(`<meta property="og:url" content="https://delywa.com${ruta}" />`);
    }
    // Ningún título se repite.
    expect(new Set(Object.values(PAGINAS).map((p) => p.titulo)).size).toBe(Object.keys(PAGINAS).length);
  });

  it("el panel y los portales no se indexan", async () => {
    for (const ruta of ["/negocio/pedidos", "/admin/platform", "/repartidor/colmado-x", "/seguimiento/12"]) {
      const r = await pedir(ruta);
      expect(r.status).toBe(200);
      expect(r.headers.get("x-robots-tag")).toBe("noindex, nofollow");
      expect(await r.text()).not.toContain('rel="canonical"');
    }
  });

  it("la página de un colmado lleva su nombre; un colmado que no existe es 404", async () => {
    const r = await pedir("/pedir/colmado-la-esquina");
    const html = await r.text();
    expect(html).toContain("<title>Pide en Colmado La Esquina · Delywa</title>");
    expect(html).toContain('href="https://delywa.com/pedir/colmado-la-esquina"');
    expect((await pedir("/sucursal/colmado-la-esquina")).status).toBe(200);
    expect((await pedir("/pedir/no-existe-nunca")).status).toBe(404);
  });

  it("lo que no existe responde 404 de verdad, sin indexar; los archivos que faltan también", async () => {
    const r = await pedir("/esto-no-existe");
    expect(r.status).toBe(404);
    expect(await r.text()).toContain("Página no encontrada");
    expect((await pedir("/favicon-que-no-esta.ico")).status).toBe(404);
    expect((await pedir("/delywa-logo.png")).status).toBe(200);
  });

  it("las direcciones viejas pasan con 301", async () => {
    const r = await pedir("/terms");
    expect(r.status).toBe(301);
    expect(r.headers.get("location")).toBe("https://delywa.com/legal#terminos");
    expect(resolverRuta("/privacy")).toEqual({ tipo: "redireccion", destino: "/legal#privacidad" });
  });
});

describe("robots.txt y sitemap.xml", () => {
  it("robots.txt deja pasar lo público, cierra lo privado y apunta al mapa del sitio", async () => {
    const r = await pedir("/robots.txt");
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toContain("text/plain");
    const txt = await r.text();
    expect(txt).toContain("User-agent: *\nAllow: /");
    for (const d of ["/api/", "/negocio", "/admin", "/repartidor/", "/seguimiento/"]) expect(txt).toContain(`Disallow: ${d}\n`);
    expect(txt).not.toMatch(/Disallow: \/pedir/);
    expect(txt).toContain("Sitemap: https://delywa.com/sitemap.xml");
  });

  it("en el subdominio de un colmado, robots.txt no deja indexar nada", async () => {
    const txt = await (await pedir("/robots.txt", "https://colmadolaesquina.delywa.com")).text();
    expect(txt).toBe("User-agent: *\nDisallow: /\n");
  });

  it("sitemap.xml lista las públicas y los colmados activos, no lo privado ni los inactivos", async () => {
    await t.db.insert(colmados).values({ nombre: "Colmado Cerrado", slug: "colmado-cerrado", whatsappNumero: "18094550002", direccion: "Calle 2", planId: 1, estado: "pendiente_revision" });
    const r = await pedir("/sitemap.xml");
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toContain("application/xml");
    const x = await r.text();
    expect(x.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    const locs = [...x.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    expect(locs).toContain("https://delywa.com/");
    expect(locs).toContain("https://delywa.com/manual");
    expect(locs).toContain("https://delywa.com/pedir/colmado-la-esquina");
    expect(locs).not.toContain("https://delywa.com/pedir/colmado-cerrado");
    expect(locs).not.toContain("https://delywa.com/login");
    expect(locs.some((l) => /negocio|admin|recuperar/.test(l))).toBe(false);
  });
});

describe("íconos", () => {
  it("index.html y el manifiesto apuntan a íconos que existen, con su tamaño", async () => {
    const fs = await import("node:fs");
    const { imageSize } = await import("./tamano-imagen");
    const html = fs.readFileSync("client/index.html", "utf8");
    expect(html).toContain('href="/favicon.ico"');
    expect(html).toContain('href="/apple-touch-icon.png"');
    expect(html).not.toMatch(/rel="(icon|apple-touch-icon)"[^>]*delywa-logo/);
    expect(imageSize(fs.readFileSync("client/public/apple-touch-icon.png"))).toEqual([180, 180]);
    expect(imageSize(fs.readFileSync("client/public/iconos/icono-32.png"))).toEqual([32, 32]);
    const ico = fs.readFileSync("client/public/favicon.ico");
    expect(ico.readUInt16LE(2)).toBe(1); // es un .ico
    expect(ico.readUInt16LE(4)).toBe(3); // 16, 32 y 48 px
    const m = JSON.parse(fs.readFileSync("client/public/manifest.webmanifest", "utf8"));
    for (const i of m.icons) {
      const [w, h] = i.sizes.split("x").map(Number);
      expect(imageSize(fs.readFileSync(`client/public${i.src}`))).toEqual([w, h]);
    }
    expect(m.icons.some((i: any) => i.purpose === "maskable")).toBe(true);
  });
});

describe("portada rápida", () => {
  it("la portada anuncia su código desde el HTML; las demás páginas no", async () => {
    const html = await (await pedir("/")).text();
    expect(html).toContain('<link rel="modulepreload" crossorigin href="/assets/home-abc.js" />');
    expect(html).not.toContain("malo.example");
    expect(await (await pedir("/legal")).text()).not.toContain("home-abc");
  });

  it("sin letras de Google: se sirven desde delywa.com", async () => {
    const fs = await import("node:fs");
    expect(fs.readFileSync("client/index.html", "utf8")).not.toContain("fonts.googleapis");
    expect(fs.readFileSync("client/public/_headers", "utf8")).not.toMatch(/fonts\.(googleapis|gstatic)/);
    expect(fs.readFileSync("client/src/main.tsx", "utf8")).toContain('import "./fuentes"');
  });
});

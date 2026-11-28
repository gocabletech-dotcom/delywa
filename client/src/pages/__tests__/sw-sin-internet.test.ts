// El service worker (public/sw.js) con caché y red simuladas: nunca toca un servidor de verdad.
import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

type Manejador = (e: any) => void;
const codigo = readFileSync(resolve(__dirname, "../../../public/sw.js"), "utf8");

function montar() {
  const almacen = new Map<string, Map<string, Response>>();
  const abrir = async (n: string) => {
    if (!almacen.has(n)) almacen.set(n, new Map());
    const m = almacen.get(n)!;
    const clave = (r: Request | string) => new URL(typeof r === "string" ? r : r.url, "http://x.test").pathname + (typeof r === "string" ? "" : new URL(r.url).search);
    return {
      match: async (r: Request | string) => m.get(clave(r))?.clone(),
      put: async (r: Request | string, res: Response) => { m.set(clave(r), res); },
      keys: async () => [...m.keys()].map((k) => new Request(`http://x.test${k}`)),
      delete: async (r: Request) => m.delete(clave(r)),
    };
  };
  const caches = {
    open: abrir,
    keys: async () => [...almacen.keys()],
    delete: async (n: string) => almacen.delete(n),
    match: async (r: Request | string, o?: { cacheName?: string }) => (await abrir(o?.cacheName ?? "delywa-app-v1")).match(r),
  };
  const oyentes: Record<string, Manejador> = {};
  let red: (r: Request) => Promise<Response> = async () => new Response("{}");
  const self: any = { addEventListener: (t: string, f: Manejador) => { oyentes[t] = f; }, location: { origin: "http://x.test" }, skipWaiting() {}, clients: { claim: async () => {} }, registration: {} };
  new Function("self", "caches", "fetch", codigo)(self, caches, (r: Request) => red(r));
  const pedir = async (url: string, init: RequestInit & { mode?: string } = {}) => {
    const { mode, ...resto } = init;
    const req = new Request(`http://x.test${url}`, resto);
    if (mode) Object.defineProperty(req, "mode", { value: mode });
    let respuesta: Promise<Response> | null = null;
    const esperas: Promise<unknown>[] = [];
    oyentes.fetch({ request: req, respondWith: (p: Promise<Response>) => { respuesta = p; }, waitUntil: (p: Promise<unknown>) => esperas.push(p) });
    if (!respuesta) return null;
    const r = await respuesta;
    await Promise.all(esperas);
    return r;
  };
  return { almacen, pedir, ponerRed: (f: typeof red) => { red = f; } };
}

describe("service worker: mostrador sin internet", () => {
  let sw: ReturnType<typeof montar>;
  beforeEach(() => { sw = montar(); });

  it("la página se pide nueva y, sin internet, se usa la guardada", async () => {
    sw.ponerRed(async () => new Response("<html>v1</html>", { headers: { "content-type": "text/html" } }));
    expect(await (await sw.pedir("/negocio/dashboard", { mode: "navigate" }))!.text()).toBe("<html>v1</html>");
    sw.ponerRed(async () => { throw new TypeError("sin red"); });
    expect(await (await sw.pedir("/negocio/mostrador", { mode: "navigate" }))!.text()).toBe("<html>v1</html>");
  });

  it("las lecturas del mostrador se guardan de respaldo; el resto de la API no", async () => {
    sw.ponerRed(async (r) => new Response(JSON.stringify({ de: new URL(r.url).pathname, isAuthenticated: true }), { headers: { "content-type": "application/json" } }));
    await sw.pedir("/api/colmados/3/menu");
    expect(await sw.pedir("/api/colmados/3/pedidos")).toBeNull(); // ni pasa por la caché
    sw.ponerRed(async () => { throw new TypeError("sin red"); });
    expect((await (await sw.pedir("/api/colmados/3/menu"))!.json()).de).toBe("/api/colmados/3/menu");
    await expect(sw.pedir("/api/colmados/3/suscripcion")).rejects.toThrow();
  });

  it("cerrar sesión o una sesión que ya no vale (401) borran lo guardado", async () => {
    sw.ponerRed(async () => new Response(JSON.stringify({ isAuthenticated: true }), { headers: { "content-type": "application/json" } }));
    await sw.pedir("/api/auth/session");
    await sw.pedir("/api/user/role");
    expect(sw.almacen.get("delywa-api-v1")!.size).toBe(2);
    await sw.pedir("/api/auth/logout", { method: "POST" });
    expect(sw.almacen.has("delywa-api-v1")).toBe(false);
    await sw.pedir("/api/user/role");
    sw.ponerRed(async () => new Response("{}", { status: 401 }));
    await sw.pedir("/api/user/role");
    expect(sw.almacen.has("delywa-api-v1")).toBe(false);
    // Una sesión cerrada no se guarda.
    sw.ponerRed(async () => new Response(JSON.stringify({ isAuthenticated: false }), { headers: { "content-type": "application/json" } }));
    await sw.pedir("/api/auth/session");
    expect(sw.almacen.get("delywa-api-v1")?.size ?? 0).toBe(0);
  });

  it("los archivos de la app se sirven del aparato una vez guardados", async () => {
    let veces = 0;
    sw.ponerRed(async () => { veces++; return new Response("js"); });
    await sw.pedir("/assets/mostrador-abc.js");
    await sw.pedir("/assets/mostrador-abc.js");
    expect(veces).toBe(1);
  });
});

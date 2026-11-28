import { VERSION_APP } from "@/version";

// Deja el mostrador listo para abrir sin internet: registra el service worker (public/sw.js),
// guarda la página y los archivos de esta versión, el archivo de Venta de mostrador, y las lecturas
// que necesita (sesión, negocio, productos, plan, ventas de hoy). Se hace una vez por versión y
// sesión del navegador, con internet. Los nombres de las cachés son los mismos de sw.js.
export const CACHE_APP = "delywa-app-v1";
export const PAGINA = "/__app";

export async function prepararSinInternet(colmadoId: number | null | undefined): Promise<boolean> {
  try {
    if (typeof window === "undefined" || !("serviceWorker" in navigator) || !("caches" in window)) return false;
    if (navigator.onLine === false || !colmadoId) return false;
    const clave = `delywa-sin-internet-${VERSION_APP}-${colmadoId}`;
    if (sessionStorage.getItem(clave)) return true;
    if (!(await navigator.serviceWorker.getRegistration("/"))) await navigator.serviceWorker.register("/sw.js", { scope: "/" });
    await navigator.serviceWorker.ready;
    // El archivo de la pantalla del mostrador (y lo que usa) se descarga ahora, con internet.
    await import("@/pages/negocio/mostrador");
    const cache = await caches.open(CACHE_APP);
    const pagina = await fetch("/negocio/mostrador", { credentials: "include" });
    if (pagina.ok && (pagina.headers.get("content-type") || "").includes("text/html")) await cache.put(PAGINA, pagina);
    const archivos = new Set(performance.getEntriesByType("resource").map((e) => new URL(e.name, location.origin))
      .filter((u) => u.origin === location.origin && u.pathname.startsWith("/assets/")).map((u) => u.pathname));
    await Promise.all([...archivos].map(async (a) => { if (!(await cache.match(a))) await cache.add(a).catch(() => undefined); }));
    // Las lecturas pasan por el service worker, que guarda su copia de respaldo.
    if (navigator.serviceWorker.controller) {
      await Promise.all(["/api/auth/session", "/api/user/role", `/api/colmados/${colmadoId}`, `/api/colmados/${colmadoId}/menu`,
        `/api/colmados/${colmadoId}/suscripcion`, `/api/colmados/${colmadoId}/mostrador/hoy`]
        .map((u) => fetch(u, { credentials: "include" }).catch(() => undefined)));
    }
    sessionStorage.setItem(clave, "1");
    return true;
  } catch {
    return false;
  }
}

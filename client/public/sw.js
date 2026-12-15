// Delywa: avisos del navegador (Web Push) y la venta de mostrador sin internet.
//
// Qué se guarda en el aparato:
// - La app (la página y sus archivos /assets/…, que traen su versión en el nombre), para poder abrir
//   el mostrador sin señal. La página siempre se pide nueva primero; la guardada solo se usa sin internet.
// - Unas pocas lecturas que necesita el mostrador (sesión, negocio, productos, plan, ventas de hoy),
//   también solo como respaldo sin internet y por 7 días como máximo. Se borran al cerrar sesión o si
//   el servidor dice que la sesión ya no vale (401). Nada más de la API se guarda.
const APP = "delywa-app-v1";
const API = "delywa-api-v1";
const PAGINA = "/__app";
const MAX_ARCHIVOS = 150;
const MAX_EDAD_MS = 7 * 24 * 60 * 60 * 1000;
const LECTURAS = [
  /^\/api\/auth\/session$/,
  /^\/api\/auth\/user$/,
  /^\/api\/user\/role$/,
  /^\/api\/colmados\/\d+$/,
  /^\/api\/colmados\/\d+\/menu$/,
  /^\/api\/colmados\/\d+\/suscripcion$/,
  /^\/api\/colmados\/\d+\/mostrador\/hoy$/,
];

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  const nombres = await caches.keys();
  await Promise.all(nombres.filter((n) => n.startsWith("delywa-") && n !== APP && n !== API).map((n) => caches.delete(n)));
  await self.clients.claim();
})()));

async function recortar(cache) {
  const claves = await cache.keys();
  const archivos = claves.filter((r) => new URL(r.url).pathname !== PAGINA);
  for (const r of archivos.slice(0, Math.max(0, archivos.length - MAX_ARCHIVOS))) await cache.delete(r);
}

const borrarLecturas = () => caches.delete(API);

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Cerrar sesión borra lo guardado de la cuenta.
  if (req.method === "POST" && url.pathname === "/api/auth/logout") {
    e.respondWith(fetch(req).finally(borrarLecturas));
    return;
  }
  if (req.method !== "GET") return;

  // La página: primero la nueva; sin internet, la última que se guardó.
  if (req.mode === "navigate" && !url.pathname.startsWith("/api/") && !url.pathname.startsWith("/uploads/")) {
    e.respondWith((async () => {
      try {
        const r = await fetch(req);
        if (r.ok && (r.headers.get("content-type") || "").includes("text/html")) {
          const copia = r.clone();
          e.waitUntil(caches.open(APP).then((c) => c.put(PAGINA, copia)));
        }
        return r;
      } catch (err) {
        const guardada = await caches.match(PAGINA, { cacheName: APP });
        if (guardada) return guardada;
        throw err;
      }
    })());
    return;
  }

  // Archivos de la app con su versión en el nombre: nunca cambian, se sirven del aparato.
  if (url.pathname.startsWith("/assets/")) {
    e.respondWith((async () => {
      const cache = await caches.open(APP);
      const guardado = await cache.match(req);
      if (guardado) return guardado;
      const r = await fetch(req);
      if (r.ok) e.waitUntil(cache.put(req, r.clone()).then(() => recortar(cache)));
      return r;
    })());
    return;
  }

  // Lecturas del mostrador: siempre del servidor; la copia guardada solo si no hay internet.
  if (LECTURAS.some((re) => re.test(url.pathname))) {
    e.respondWith((async () => {
      try {
        const r = await fetch(req);
        if (r.status === 401) { e.waitUntil(borrarLecturas()); return r; }
        if (r.ok) {
          const cuerpo = await r.clone().arrayBuffer();
          const cabeceras = new Headers(r.headers);
          cabeceras.set("x-delywa-guardado", String(Date.now()));
          cabeceras.delete("vary");
          // Una sesión cerrada no se guarda (y borra lo anterior).
          if (url.pathname === "/api/auth/session") {
            const sesion = await r.clone().json().catch(() => null);
            if (!sesion?.isAuthenticated) { e.waitUntil(borrarLecturas()); return r; }
          }
          e.waitUntil(caches.open(API).then((c) => c.put(req, new Response(cuerpo, { status: r.status, headers: cabeceras }))));
        }
        return r;
      } catch (err) {
        const guardada = await caches.match(req, { cacheName: API });
        const cuando = Number(guardada?.headers.get("x-delywa-guardado") || 0);
        if (guardada && Date.now() - cuando < MAX_EDAD_MS) return guardada;
        throw err;
      }
    })());
  }
});

self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { title: "Delywa", body: e.data ? e.data.text() : "" }; }
  const titulo = d.title || "Delywa";
  e.waitUntil(self.registration.showNotification(titulo, {
    body: d.body || "",
    icon: "/iconos/icono-192.png",
    badge: "/delywa-logo.png",
    tag: d.tag || undefined,
    renotify: Boolean(d.tag),
    requireInteraction: titulo.startsWith("🛒"),
    vibrate: [200, 100, 200, 100, 300],
    data: { url: d.url || "/" },
  }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const destino = new URL(e.notification.data?.url || "/", self.location.origin).href;
  e.waitUntil((async () => {
    const abiertas = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const v of abiertas) {
      if (new URL(v.url).origin === self.location.origin && "focus" in v) {
        await v.focus();
        if ("navigate" in v) await v.navigate(destino).catch(() => undefined);
        return;
      }
    }
    await self.clients.openWindow(destino);
  })());
});

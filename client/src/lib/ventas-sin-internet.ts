import { useEffect, useState } from "react";

// Ventas de mostrador hechas sin internet. Se guardan en este aparato (localStorage) y se suben
// solas cuando vuelve la señal. Cada venta lleva su propio id (`idLocal`): si una subida se corta a
// mitad de camino y se repite, el servidor reconoce el id y no la guarda dos veces.

export type VentaPendiente = {
  idLocal: string;
  colmadoId: number;
  vendidoEn: number;
  total: number;
  /** Lo mismo que se manda a POST /api/colmados/:id/mostrador. */
  cuerpo: Record<string, unknown>;
  estado: "pendiente" | "rechazada";
  error?: string;
};

const CLAVE = "delywa-ventas-pendientes";
const EVENTO = "delywa-ventas-pendientes";

export function nuevoIdLocal(): string {
  try { if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID(); } catch { /* sin crypto */ }
  return `v-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function leerPendientes(): VentaPendiente[] {
  try {
    const v = JSON.parse(localStorage.getItem(CLAVE) || "[]");
    return Array.isArray(v) ? v : [];
  } catch { return []; }
}

function guardar(lista: VentaPendiente[]) {
  try { localStorage.setItem(CLAVE, JSON.stringify(lista)); } catch { /* sin espacio: queda en memoria de la página */ }
  try { window.dispatchEvent(new Event(EVENTO)); } catch { /* fuera del navegador */ }
}

export function agregarPendiente(v: Omit<VentaPendiente, "estado">) {
  const lista = leerPendientes().filter((x) => x.idLocal !== v.idLocal);
  guardar([...lista, { ...v, estado: "pendiente" }]);
}

export function quitarPendiente(idLocal: string) {
  guardar(leerPendientes().filter((x) => x.idLocal !== idLocal));
}

export function reintentarPendiente(idLocal: string) {
  guardar(leerPendientes().map((x) => (x.idLocal === idLocal ? { ...x, estado: "pendiente", error: undefined } : x)));
}

/** ¿El fallo fue por falta de conexión (y no una respuesta del servidor)? */
export const esFalloDeRed = (e: unknown) => e instanceof TypeError || (e instanceof DOMException && e.name === "AbortError");

let subiendo: Promise<ResumenSubida> | null = null;
export type ResumenSubida = { subidas: number; rechazadas: number; quedan: number };

/**
 * Sube las ventas pendientes, una por una y en orden. Si no hay señal, se detiene y lo intenta más
 * tarde. Si el servidor dice que no (por ejemplo, el plan terminó), la venta queda «rechazada» con el
 * motivo, para que el cajero decida. Nunca se suben dos a la vez.
 */
export function subirPendientes(fetcher: typeof fetch = fetch): Promise<ResumenSubida> {
  if (subiendo) return subiendo;
  subiendo = (async () => {
    let subidas = 0, rechazadas = 0;
    for (const v of leerPendientes().filter((x) => x.estado === "pendiente")) {
      let r: Response;
      try {
        r = await fetcher(`/api/colmados/${v.colmadoId}/mostrador`, {
          method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...v.cuerpo, idLocal: v.idLocal, sinConexion: true, vendidoEn: v.vendidoEn }),
        });
      } catch {
        break; // sin señal todavía
      }
      if (r.ok) { quitarPendiente(v.idLocal); subidas++; continue; }
      if (r.status >= 500 || r.status === 429 || r.status === 401) break; // el servidor o la sesión: más tarde
      const j = await r.json().catch(() => ({}));
      guardar(leerPendientes().map((x) => (x.idLocal === v.idLocal ? { ...x, estado: "rechazada", error: String(j?.error || `Error ${r.status}`) } : x)));
      rechazadas++;
    }
    return { subidas, rechazadas, quedan: leerPendientes().length };
  })().finally(() => { subiendo = null; });
  return subiendo;
}

/** Lista de pendientes que se actualiza sola (en esta pestaña y en las demás). */
export function usePendientes(colmadoId?: number | null): VentaPendiente[] {
  const filtrar = () => leerPendientes().filter((v) => !colmadoId || v.colmadoId === colmadoId);
  const [lista, setLista] = useState<VentaPendiente[]>(filtrar);
  useEffect(() => {
    const ver = () => setLista(filtrar());
    ver();
    window.addEventListener(EVENTO, ver);
    window.addEventListener("storage", ver);
    return () => { window.removeEventListener(EVENTO, ver); window.removeEventListener("storage", ver); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [colmadoId]);
  return lista;
}

/** ¿Hay internet? Se actualiza con los eventos del navegador. */
export function useEnLinea(): boolean {
  const [enLinea, setEnLinea] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine !== false));
  useEffect(() => {
    const si = () => setEnLinea(true), no = () => setEnLinea(false);
    window.addEventListener("online", si);
    window.addEventListener("offline", no);
    return () => { window.removeEventListener("online", si); window.removeEventListener("offline", no); };
  }, []);
  return enLinea;
}

/** Sube lo pendiente al abrir el panel, al volver la señal y cada minuto. Va en NegocioLayout. */
export function useSubirVentasPendientes(alSubir?: (r: ResumenSubida) => void) {
  useEffect(() => {
    let vivo = true;
    const intentar = () => {
      if (!leerPendientes().some((v) => v.estado === "pendiente")) return;
      void subirPendientes().then((r) => { if (vivo && (r.subidas || r.rechazadas)) alSubir?.(r); });
    };
    intentar();
    window.addEventListener("online", intentar);
    const t = window.setInterval(intentar, 60_000);
    return () => { vivo = false; window.removeEventListener("online", intentar); window.clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

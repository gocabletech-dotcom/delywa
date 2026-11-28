import { Hono } from "hono";
import type { AppEnv } from "../env";
import { getDb } from "../db";
import { permitirEvento } from "../lib/rate-limit";
import { registrarError } from "../lib/seguridad";

// Errores que ve la gente en el navegador (pantalla «Algo salió mal»). Quedan en la misma tabla
// que los del servidor, con origen «web», para verlos en Plataforma → Seguridad → Errores del sistema.
export const erroresWebRoutes = new Hono<AppEnv>();

const corto = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : "");

erroresWebRoutes.post("/api/errores/web", async (c) => {
  const db = getDb(c.env.DB);
  const ip = c.req.header("CF-Connecting-IP") ?? "sin-ip";
  if (!(await permitirEvento(db, `error-web:${ip}`, 10, 10 * 60 * 1000))) return c.json({ ok: false }, 429);
  const body = ((await c.req.json().catch(() => null)) || {}) as Record<string, unknown>;
  const mensaje = corto(body.mensaje, 500);
  if (!mensaje) return c.json({ error: "Falta el mensaje" }, 400);
  const ref = crypto.randomUUID().slice(0, 8);
  const version = corto(body.version, 20);
  const error = new Error(version ? `${mensaje} (v${version})` : mensaje);
  error.stack = corto(body.pila, 3000) || error.stack;
  await registrarError(c.env, { ref, origen: "web", metodo: "WEB", ruta: corto(body.ruta, 300), error });
  return c.json({ ok: true, ref });
});

import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { menuProductos } from "@shared/schema";
import type { AppEnv } from "../env";
import { getDb } from "../db";
import { requireAuth } from "../lib/auth";
import { puedeOperar } from "../lib/permisos";
import { permitirEvento } from "../lib/rate-limit";
import { tieneFuncion } from "../lib/plan";
import { getColmado } from "../storage/colmados";
import { CupoAgotado, iaDisponible, transcribir } from "../bot/ia";

// Delywa por voz: cuando el navegador no sabe pasar la voz a texto (iPhone, por ejemplo), el audio se manda aquí
// y lo pasa Whisper de Cloudflare. El audio se procesa y se descarta: no se guarda.
export const vozRoutes = new Hono<AppEnv>();

vozRoutes.post("/api/colmados/:id/voz/transcribir", requireAuth, async (c) => {
  const db = getDb(c.env.DB);
  const id = Number(c.req.param("id"));
  if (!(await puedeOperar(db, c.var.user, id))) return c.json({ error: "No autorizado" }, 403);
  const colmado = await getColmado(db, id);
  if (!colmado) return c.json({ error: "No existe ese negocio" }, 404);
  if (colmado.vozActiva === false) return c.json({ error: "La voz está apagada en este negocio" }, 409);
  const body = await c.req.json().catch(() => ({}));
  const m = typeof body.audioData === "string" ? body.audioData.match(/^data:(audio\/[a-z0-9.+-]+)(?:;[^,]*)?;base64,(.+)$/i) : null;
  if (!m) return c.json({ error: "Formato de audio inválido" }, 400);
  if (body.audioData.length > 2_000_000) return c.json({ error: "Habla más corto: una orden a la vez." }, 413);
  if (!(await permitirEvento(db, `voz:${id}`, 40, 10 * 60_000))) return c.json({ error: "Demasiadas órdenes seguidas. Espera un momento." }, 429);
  if (!(await tieneFuncion(db, id, "ia"))) return c.json({ error: "El plan no incluye la voz con IA. Usa el micrófono del navegador o escribe." }, 403);
  if (!iaDisponible(c.env)) return c.json({ error: "La voz con IA no está conectada ahora mismo." }, 503);
  try {
    // Los nombres del menú ayudan a que Whisper oiga bien las marcas.
    const delMenu = await db.select({ nombre: menuProductos.nombre }).from(menuProductos)
      .where(eq(menuProductos.colmadoId, colmado.negocioPrincipalId || colmado.id)).limit(40).catch(() => []);
    const texto = await transcribir(c.env, m[2], delMenu.map((x) => x.nombre).join(", "), db, id);
    if (!texto) return c.json({ error: "No te entendí. Intenta otra vez." }, 422);
    return c.json({ texto });
  } catch (err) {
    if (err instanceof CupoAgotado) return c.json({ error: "Se acabó el cupo de voz de hoy. Usa los botones." }, 429);
    console.error("[voz] No se pudo transcribir:", err instanceof Error ? err.message : err);
    return c.json({ error: "No pude escuchar. Intenta otra vez." }, 502);
  }
});

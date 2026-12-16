import { Hono } from "hono";
import { and, desc, eq, lt } from "drizzle-orm";
import { bitacora, errores, respaldos, users } from "@shared/schema";
import type { AppEnv } from "../env";
import { getDb } from "../db";
import { requireAdmin, requireAuth } from "../lib/auth";
import { descargarRespaldo, iniciarRespaldo, pasoRespaldo } from "../lib/respaldo";
import { inventarioArchivos, parteTar } from "../lib/archivos-respaldo";
import { anotar } from "../lib/seguridad";
import { correoListo, enviarCorreo, escHtml, plantillaCorreo } from "../lib/correo";

// Plataforma → Seguridad: bitácora, errores del sistema y respaldos. Solo platform_admin.
export const seguridadRoutes = new Hono<AppEnv>();
for (const ruta of ["/api/admin/bitacora", "/api/admin/errores", "/api/admin/respaldos", "/api/admin/respaldos/*"]) {
  seguridadRoutes.use(ruta, requireAuth, requireAdmin);
}

const antesDe = (v: string | undefined) => (Number(v) > 0 ? Number(v) : null);

seguridadRoutes.get("/api/admin/bitacora", async (c) => {
  const colmadoId = Number(c.req.query("colmadoId")) || null;
  const antes = antesDe(c.req.query("antes"));
  const filas = await getDb(c.env.DB).select().from(bitacora)
    .where(and(colmadoId ? eq(bitacora.colmadoId, colmadoId) : undefined, antes ? lt(bitacora.id, antes) : undefined))
    .orderBy(desc(bitacora.id)).limit(100);
  return c.json(filas);
});

seguridadRoutes.get("/api/admin/errores", async (c) => {
  const antes = antesDe(c.req.query("antes"));
  const filas = await getDb(c.env.DB).select().from(errores).where(antes ? lt(errores.id, antes) : undefined).orderBy(desc(errores.id)).limit(100);
  return c.json(filas);
});

seguridadRoutes.get("/api/admin/respaldos", async (c) => {
  const filas = await getDb(c.env.DB).select().from(respaldos).orderBy(desc(respaldos.dia)).limit(40);
  return c.json({ disponible: Boolean(c.env.RESPALDOS), respaldos: filas.map(({ tablas, ...r }) => ({ ...r, totalTablas: tablas.length })) });
});

/** "Respaldar ahora": empieza el de hoy y adelanta una parte; el cron sigue con el resto. */
seguridadRoutes.post("/api/admin/respaldos/ahora", async (c) => {
  if (!c.env.RESPALDOS) return c.json({ error: "El bucket de respaldos no está conectado. Vuelve a correr el instalador." }, 503);
  await iniciarRespaldo(c.env);
  const terminado = await pasoRespaldo(c.env);
  return c.json({ ok: true, terminado });
});

/** Cuántos archivos subidos hay (fotos, logos, comprobantes, audios) y en cuántas partes se descargan. */
seguridadRoutes.get("/api/admin/respaldos/archivos", async (c) => {
  return c.json(await inventarioArchivos(c.env.UPLOADS));
});

/**
 * Descarga una parte de los archivos subidos en un .tar. La página pide la parte 1 sin "desde" y
 * sigue con el valor de la cabecera X-Delywa-Siguiente hasta que viene vacía.
 */
seguridadRoutes.get("/api/admin/respaldos/archivos/descargar", async (c) => {
  const desde = c.req.query("desde") || undefined;
  const parte = Math.max(1, Math.floor(Number(c.req.query("parte")) || 1));
  if (desde && desde.length > 1024) return c.json({ error: "Parte no válida" }, 400);
  if (parte === 1) {
    const quien = c.var.user;
    await anotar(getDb(c.env.DB), { userId: quien.id, usuario: quien.email, rol: quien.role, accion: "Descargó la copia de los archivos subidos", ip: c.req.header("CF-Connecting-IP") ?? null });
  }
  const { cuerpo, siguiente, cantidad } = await parteTar(c.env.UPLOADS, desde);
  const fecha = new Date().toISOString().slice(0, 10);
  return new Response(cuerpo, {
    headers: {
      "Content-Type": "application/x-tar",
      "Content-Disposition": `attachment; filename="delywa-archivos-${fecha}-parte-${String(parte).padStart(3, "0")}.tar"`,
      "Cache-Control": "no-store",
      "X-Delywa-Siguiente": siguiente ? encodeURIComponent(siguiente) : "",
      "X-Delywa-Cantidad": String(cantidad),
      "Access-Control-Expose-Headers": "X-Delywa-Siguiente, X-Delywa-Cantidad",
    },
  });
});

seguridadRoutes.get("/api/admin/respaldos/:dia/descargar", async (c) => {
  const dia = c.req.param("dia");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia) || !c.env.RESPALDOS) return c.json({ error: "Respaldo no encontrado" }, 404);
  const [r] = await getDb(c.env.DB).select().from(respaldos).where(eq(respaldos.dia, dia));
  if (!r || r.estado !== "listo") return c.json({ error: "Ese respaldo todavía no está listo" }, 404);
  // Descargar la base completa siempre queda anotado y se avisa por correo a los administradores.
  const quien = c.var.user, ip = c.req.header("CF-Connecting-IP") ?? null;
  await anotar(getDb(c.env.DB), { userId: quien.id, usuario: quien.email, rol: quien.role, accion: `Descargó el respaldo del ${dia}`, ip });
  if (correoListo(c.env)) {
    const admins = await getDb(c.env.DB).select({ email: users.email }).from(users).where(eq(users.role, "platform_admin"));
    const html = plantillaCorreo("Se descargó un respaldo de la base", `<p><b>${escHtml(quien.email ?? "Un administrador")}</b> descargó el respaldo del ${escHtml(dia)}${ip ? ` desde la conexión ${escHtml(ip)}` : ""}.</p><p>Si no fuiste tú, cambia la contraseña de la cuenta de plataforma ahora mismo.</p>`);
    const tarea = Promise.all(admins.filter((a) => a.email).map((a) => enviarCorreo(c.env, { para: a.email!, asunto: "Se descargó un respaldo de DelyWa", html }))).catch(() => undefined);
    try { c.executionCtx.waitUntil(tarea); } catch { /* pruebas */ }
  }
  return new Response(descargarRespaldo(c.env, dia, r.parte), {
    headers: { "Content-Type": "application/sql; charset=utf-8", "Content-Disposition": `attachment; filename="delywa-respaldo-${dia}.sql"`, "Cache-Control": "no-store" },
  });
});

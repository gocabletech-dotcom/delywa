import { Hono } from "hono";
import { and, desc, eq, sql } from "drizzle-orm";
import { buzonCuentas, buzonMensajes } from "@shared/schema";
import type { AppEnv } from "../env";
import { getDb } from "../db";
import { requireAdmin, requireAuth } from "../lib/auth";
import { upsertConfiguracion } from "../storage/catalogos";
import { CLAVE_DOMINIO_BUZON, dominioBuzon, limpiaDireccion, resumenDe } from "../lib/buzon";
import { CorreoNoConfigurado, enviarCorreo, escHtml, plantillaCorreo } from "../lib/correo";

// Plataforma → Buzón: soporte@, ventas@… se leen y se contestan aquí. Solo plataforma.
export const buzonRoutes = new Hono<AppEnv>();
buzonRoutes.use("/api/admin/buzon", requireAuth, requireAdmin);
buzonRoutes.use("/api/admin/buzon/*", requireAuth, requireAdmin);

const CARPETAS = ["entrada", "enviado", "papelera"];
const correoValido = (s: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s);

buzonRoutes.get("/api/admin/buzon", async (c) => {
  const db = getDb(c.env.DB);
  const cuentas = await db.select().from(buzonCuentas).orderBy(buzonCuentas.id);
  const sinLeer = await db.select({ cuentaId: buzonMensajes.cuentaId, n: sql<number>`count(*)` }).from(buzonMensajes)
    .where(and(eq(buzonMensajes.carpeta, "entrada"), eq(buzonMensajes.leido, false))).groupBy(buzonMensajes.cuentaId);
  const mapa = new Map(sinLeer.map((s) => [s.cuentaId, Number(s.n)]));
  return c.json({ dominio: await dominioBuzon(db), cuentas: cuentas.map((x) => ({ ...x, sinLeer: mapa.get(x.id) ?? 0 })) });
});

buzonRoutes.put("/api/admin/buzon/dominio", async (c) => {
  const b = await c.req.json().catch(() => ({}));
  const d = String(b?.dominio ?? "").trim().toLowerCase();
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(d)) return c.json({ error: "Escribe un dominio válido, por ejemplo delywa.com" }, 400);
  c.set("bitacoraDetalle", `dominio=${d}`);
  await upsertConfiguracion(getDb(c.env.DB), CLAVE_DOMINIO_BUZON, d, "Dominio de las direcciones del buzón", "string");
  return c.json({ dominio: d });
});

buzonRoutes.post("/api/admin/buzon/cuentas", async (c) => {
  const b = await c.req.json().catch(() => ({}));
  const direccion = limpiaDireccion(b?.direccion);
  const nombre = String(b?.nombre ?? "").trim().slice(0, 80);
  const copia = String(b?.copia ?? "").trim().toLowerCase();
  if (!direccion) return c.json({ error: "Escribe la dirección (lo que va antes de la @)" }, 400);
  if (!nombre) return c.json({ error: "Escribe el nombre de la cuenta" }, 400);
  if (copia && !correoValido(copia)) return c.json({ error: "El correo de copia no es válido" }, 400);
  const db = getDb(c.env.DB);
  const [ya] = await db.select({ id: buzonCuentas.id }).from(buzonCuentas).where(eq(buzonCuentas.direccion, direccion));
  if (ya) return c.json({ error: "Esa dirección ya existe" }, 409);
  c.set("bitacoraDetalle", `cuenta=${direccion}`);
  const [cuenta] = await db.insert(buzonCuentas).values({ direccion, nombre, copia: copia || null }).returning();
  return c.json({ cuenta }, 201);
});

buzonRoutes.patch("/api/admin/buzon/cuentas/:id", async (c) => {
  const id = Number(c.req.param("id"));
  const b = await c.req.json().catch(() => ({}));
  const cambios: Partial<typeof buzonCuentas.$inferInsert> = {};
  if (typeof b?.activa === "boolean") cambios.activa = b.activa;
  if (typeof b?.nombre === "string" && b.nombre.trim()) cambios.nombre = b.nombre.trim().slice(0, 80);
  if (typeof b?.copia === "string") {
    const copia = b.copia.trim().toLowerCase();
    if (copia && !correoValido(copia)) return c.json({ error: "El correo de copia no es válido" }, 400);
    cambios.copia = copia || null;
  }
  if (!Object.keys(cambios).length) return c.json({ error: "No hay nada que cambiar" }, 400);
  const [cuenta] = await getDb(c.env.DB).update(buzonCuentas).set(cambios).where(eq(buzonCuentas.id, id)).returning();
  if (!cuenta) return c.json({ error: "No existe esa cuenta" }, 404);
  c.set("bitacoraDetalle", `cuenta=${cuenta.direccion}`);
  return c.json({ cuenta });
});

buzonRoutes.get("/api/admin/buzon/mensajes", async (c) => {
  const cuentaId = Number(c.req.query("cuenta"));
  const carpeta = c.req.query("carpeta") ?? "entrada";
  if (!cuentaId || !CARPETAS.includes(carpeta)) return c.json({ error: "Falta la cuenta o la carpeta" }, 400);
  const filas = await getDb(c.env.DB).select({
    id: buzonMensajes.id, hilo: buzonMensajes.hilo, de: buzonMensajes.de, deNombre: buzonMensajes.deNombre, para: buzonMensajes.para,
    asunto: buzonMensajes.asunto, resumen: buzonMensajes.resumen, leido: buzonMensajes.leido, fecha: buzonMensajes.fecha,
  }).from(buzonMensajes).where(and(eq(buzonMensajes.cuentaId, cuentaId), eq(buzonMensajes.carpeta, carpeta))).orderBy(desc(buzonMensajes.id)).limit(200);
  return c.json({ mensajes: filas });
});

buzonRoutes.get("/api/admin/buzon/mensajes/:id", async (c) => {
  const db = getDb(c.env.DB);
  const [m] = await db.select().from(buzonMensajes).where(eq(buzonMensajes.id, Number(c.req.param("id"))));
  if (!m) return c.json({ error: "No existe ese mensaje" }, 404);
  if (!m.leido) await db.update(buzonMensajes).set({ leido: true }).where(eq(buzonMensajes.id, m.id));
  const hilo = await db.select().from(buzonMensajes).where(and(eq(buzonMensajes.hilo, m.hilo), eq(buzonMensajes.cuentaId, m.cuentaId))).orderBy(buzonMensajes.id);
  return c.json({ mensaje: { ...m, leido: true }, hilo });
});

buzonRoutes.patch("/api/admin/buzon/mensajes/:id", async (c) => {
  const b = await c.req.json().catch(() => ({}));
  const cambios: Partial<typeof buzonMensajes.$inferInsert> = {};
  if (typeof b?.leido === "boolean") cambios.leido = b.leido;
  if (typeof b?.carpeta === "string") {
    if (!CARPETAS.includes(b.carpeta)) return c.json({ error: "Carpeta no válida" }, 400);
    cambios.carpeta = b.carpeta;
    cambios.papeleraAt = b.carpeta === "papelera" ? new Date() : null;
  }
  if (!Object.keys(cambios).length) return c.json({ error: "No hay nada que cambiar" }, 400);
  const [m] = await getDb(c.env.DB).update(buzonMensajes).set(cambios).where(eq(buzonMensajes.id, Number(c.req.param("id")))).returning({ id: buzonMensajes.id });
  return m ? c.json({ ok: true }) : c.json({ error: "No existe ese mensaje" }, 404);
});

// Contestar (o escribir uno nuevo). Sale por Resend; las respuestas del cliente vuelven a la cuenta por Reply-To.
buzonRoutes.post("/api/admin/buzon/enviar", async (c) => {
  const b = await c.req.json().catch(() => ({}));
  const db = getDb(c.env.DB);
  const para = String(b?.para ?? "").trim().toLowerCase();
  const asunto = String(b?.asunto ?? "").trim().slice(0, 300);
  const cuerpo = String(b?.cuerpo ?? "").trim().slice(0, 20_000);
  if (!correoValido(para)) return c.json({ error: "El correo de destino no es válido" }, 400);
  if (!asunto || !cuerpo) return c.json({ error: "Falta el asunto o el mensaje" }, 400);
  const [cta] = await db.select().from(buzonCuentas).where(eq(buzonCuentas.id, Number(b?.cuenta)));
  if (!cta) return c.json({ error: "No existe esa cuenta" }, 404);
  const dominio = await dominioBuzon(db);
  const html = plantillaCorreo(asunto, cuerpo.split(/\n{2,}/).map((p) => `<p>${escHtml(p).replace(/\n/g, "<br>")}</p>`).join(""), { resumen: resumenDe(cuerpo) });
  try {
    await enviarCorreo(c.env, { para, asunto, html, responder: `${cta.direccion}@${dominio}` });
  } catch (e) {
    if (e instanceof CorreoNoConfigurado) return c.json({ error: "El envío de correos no está activado (Plataforma → Integraciones → Correo)" }, 409);
    return c.json({ error: e instanceof Error ? e.message : "No se pudo enviar" }, 502);
  }
  let hilo = `<dw-${crypto.randomUUID()}>`;
  if (b?.respondeA) {
    const [orig] = await db.select({ hilo: buzonMensajes.hilo }).from(buzonMensajes).where(and(eq(buzonMensajes.id, Number(b.respondeA)), eq(buzonMensajes.cuentaId, cta.id)));
    if (orig) hilo = orig.hilo;
  }
  c.set("bitacoraDetalle", `cuenta=${cta.direccion} para=${para}`);
  const [m] = await db.insert(buzonMensajes).values({ cuentaId: cta.id, carpeta: "enviado", hilo, de: `${cta.direccion}@${dominio}`, deNombre: cta.nombre, para, asunto, texto: cuerpo, resumen: resumenDe(cuerpo), leido: true }).returning({ id: buzonMensajes.id });
  return c.json({ id: m.id }, 201);
});

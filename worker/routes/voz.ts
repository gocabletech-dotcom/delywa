import { Hono } from "hono";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { menuProductos, pedidos, vozAjustes, vozEstadisticas, vozFrases } from "@shared/schema";
import { leerJerga, MAX_JERGA, nombreParecido, normalizar } from "@shared/voz";
import { cuotaVozDiaria, entenderOrden, usadasHoy } from "../lib/voz-ia";
import type { AppEnv } from "../env";
import { getDb } from "../db";
import { requireAuth } from "../lib/auth";
import { puedeOperar } from "../lib/permisos";
import { permitirEvento } from "../lib/rate-limit";
import { tieneFuncion } from "../lib/plan";
import { getColmado, getColmadoTimezone } from "../storage/colmados";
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

// ---------- Afinar: cuánto entiende y qué frases no ----------
const MAX_FRASES = 50;
async function ajustesDe(db: ReturnType<typeof getDb>, id: number) {
  const fila = await db.select().from(vozAjustes).where(eq(vozAjustes.colmadoId, id)).get();
  return { aprender: fila ? fila.aprender : true, jerga: leerJerga(fila?.jerga) };
}

vozRoutes.get("/api/colmados/:id/voz/ajustes", requireAuth, async (c) => {
  c.header("Cache-Control", "no-store");
  const db = getDb(c.env.DB);
  const id = Number(c.req.param("id"));
  if (!(await puedeOperar(db, c.var.user, id))) return c.json({ error: "No autorizado" }, 403);
  return c.json(await ajustesDe(db, id));
});

/** Guarda lo que venga: «aprender» y/o la lista de jerga completa. */
vozRoutes.put("/api/colmados/:id/voz/ajustes", requireAuth, async (c) => {
  const db = getDb(c.env.DB);
  const id = Number(c.req.param("id"));
  if (!(await puedeOperar(db, c.var.user, id))) return c.json({ error: "No autorizado" }, 403);
  const body = await c.req.json().catch(() => ({}));
  const actual = await ajustesDe(db, id);
  let aprender = actual.aprender, jerga = actual.jerga;
  if (body.aprender !== undefined) aprender = body.aprender === true;
  if (body.jerga !== undefined) {
    const lista = Array.isArray(body.jerga) ? body.jerga : null;
    if (!lista || lista.length > MAX_JERGA) return c.json({ error: `La jerga debe ser una lista de hasta ${MAX_JERGA} frases` }, 400);
    jerga = leerJerga(lista);
    if (jerga.length !== lista.length) return c.json({ error: "Cada frase necesita lo que dices y lo que significa" }, 400);
  }
  await db.insert(vozAjustes).values({ colmadoId: id, aprender, jerga: JSON.stringify(jerga) })
    .onConflictDoUpdate({ target: vozAjustes.colmadoId, set: { aprender, jerga: JSON.stringify(jerga) } });
  c.set("bitacoraDetalle", `Ajustes de voz: ${jerga.length} frases de jerga, aprender ${aprender ? "sí" : "no"}`);
  return c.json({ aprender, jerga });
});
const hoy = (tz?: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz || "America/Santo_Domingo" }).format(new Date());

/** El cliente avisa si una orden se entendió. Solo cuenta; la frase se guarda únicamente si no se entendió y el negocio dejó aprender. */
vozRoutes.post("/api/colmados/:id/voz/resultado", requireAuth, async (c) => {
  const db = getDb(c.env.DB);
  const id = Number(c.req.param("id"));
  if (!(await puedeOperar(db, c.var.user, id))) return c.json({ error: "No autorizado" }, 403);
  const colmado = await getColmado(db, id);
  if (!colmado) return c.json({ error: "No existe ese negocio" }, 404);
  const body = await c.req.json().catch(() => ({}));
  if (typeof body.entendida !== "boolean") return c.json({ error: "Falta saber si se entendió" }, 400);
  if (!(await permitirEvento(db, `voz-res:${id}`, 120, 10 * 60_000))) return c.json({ ok: true, limitado: true });
  const dia = hoy(await getColmadoTimezone(db, colmado));
  await db.insert(vozEstadisticas).values({ colmadoId: id, dia, entendidas: body.entendida ? 1 : 0, noEntendidas: body.entendida ? 0 : 1 })
    .onConflictDoUpdate({
      target: [vozEstadisticas.colmadoId, vozEstadisticas.dia],
      set: body.entendida ? { entendidas: sql`${vozEstadisticas.entendidas} + 1` } : { noEntendidas: sql`${vozEstadisticas.noEntendidas} + 1` },
    });
  if (!body.entendida && (await ajustesDe(db, id)).aprender && typeof body.frase === "string") {
    const frase = normalizar(body.frase).slice(0, 80);
    if (frase.length >= 3) {
      const ya = await db.select({ id: vozFrases.id }).from(vozFrases).where(and(eq(vozFrases.colmadoId, id), eq(vozFrases.frase, frase))).get();
      if (ya) await db.update(vozFrases).set({ veces: sql`${vozFrases.veces} + 1`, ultimaVez: new Date() }).where(eq(vozFrases.id, ya.id));
      else {
        const todas = await db.select({ id: vozFrases.id }).from(vozFrases).where(eq(vozFrases.colmadoId, id)).orderBy(vozFrases.ultimaVez);
        if (todas.length >= MAX_FRASES) await db.delete(vozFrases).where(eq(vozFrases.id, todas[0].id)); // se va la más vieja
        await db.insert(vozFrases).values({ colmadoId: id, frase });
      }
    }
  }
  return c.json({ ok: true });
});

vozRoutes.get("/api/colmados/:id/voz/resumen", requireAuth, async (c) => {
  c.header("Cache-Control", "no-store");
  const db = getDb(c.env.DB);
  const id = Number(c.req.param("id"));
  if (!(await puedeOperar(db, c.var.user, id))) return c.json({ error: "No autorizado" }, 403);
  const desde = new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10);
  const filas = await db.select().from(vozEstadisticas).where(and(eq(vozEstadisticas.colmadoId, id), gte(vozEstadisticas.dia, desde)));
  const entendidas = filas.reduce((t, f) => t + f.entendidas, 0);
  const noEntendidas = filas.reduce((t, f) => t + f.noEntendidas, 0);
  const total = entendidas + noEntendidas;
  const frases = await db.select({ id: vozFrases.id, frase: vozFrases.frase, veces: vozFrases.veces }).from(vozFrases)
    .where(eq(vozFrases.colmadoId, id)).orderBy(desc(vozFrases.veces), desc(vozFrases.ultimaVez)).limit(MAX_FRASES);
  return c.json({ dias: 7, entendidas, noEntendidas, porcentaje: total ? Math.round((entendidas / total) * 100) : null, frases });
});

/** Descarta una frase de la lista (ya la enseñaste o no importa). */
vozRoutes.delete("/api/colmados/:id/voz/frases/:fid", requireAuth, async (c) => {
  const db = getDb(c.env.DB);
  const id = Number(c.req.param("id"));
  if (!(await puedeOperar(db, c.var.user, id))) return c.json({ error: "No autorizado" }, 403);
  await db.delete(vozFrases).where(and(eq(vozFrases.id, Number(c.req.param("fid"))), eq(vozFrases.colmadoId, id)));
  return c.json({ ok: true });
});

// ---------- Buscar en todos los pedidos (no solo los activos) ----------

/** «el último de Wally», «el pedido 9»: los más recientes primero, hasta 5. Solo los de este negocio. */
vozRoutes.get("/api/colmados/:id/voz/buscar", requireAuth, async (c) => {
  c.header("Cache-Control", "no-store");
  const db = getDb(c.env.DB);
  const id = Number(c.req.param("id"));
  if (!(await puedeOperar(db, c.var.user, id))) return c.json({ error: "No autorizado" }, 403);
  const numero = Number(c.req.query("numero"));
  const nombre = String(c.req.query("nombre") ?? "").slice(0, 60);
  const campos = { id: pedidos.id, clienteNombre: pedidos.clienteNombre, productos: pedidos.productos, total: pedidos.total, totalConfirmado: pedidos.totalConfirmado, tipoEntrega: pedidos.tipoEntrega, estado: pedidos.estado, fecha: pedidos.fechaCreacion };
  let hallados: any[] = [];
  if (Number.isInteger(numero) && numero > 0) {
    hallados = await db.select(campos).from(pedidos).where(and(eq(pedidos.colmadoId, id), eq(pedidos.id, numero))).limit(1);
  } else if (normalizar(nombre)) {
    const recientes = await db.select(campos).from(pedidos).where(eq(pedidos.colmadoId, id)).orderBy(desc(pedidos.id)).limit(300);
    const exactos = recientes.filter((p) => normalizar(p.clienteNombre ?? "").includes(normalizar(nombre)));
    hallados = (exactos.length ? exactos : recientes.filter((p) => nombreParecido(nombre, p.clienteNombre ?? ""))).slice(0, 5);
  } else return c.json({ error: "Dime el número o el nombre" }, 400);
  const colmado = await getColmado(db, id);
  return c.json({
    pedidos: hallados.map((p) => ({ ...p, fecha: p.fecha instanceof Date ? p.fecha.getTime() : p.fecha })),
    zonaHoraria: colmado ? await getColmadoTimezone(db, colmado) : undefined,
  });
});

// ---------- IA de respaldo, con cuota diaria por negocio ----------

vozRoutes.get("/api/colmados/:id/voz/cuota", requireAuth, async (c) => {
  c.header("Cache-Control", "no-store");
  const db = getDb(c.env.DB);
  const id = Number(c.req.param("id"));
  if (!(await puedeOperar(db, c.var.user, id))) return c.json({ error: "No autorizado" }, 403);
  const colmado = await getColmado(db, id);
  if (!colmado) return c.json({ error: "No existe ese negocio" }, 404);
  const dia = hoy(await getColmadoTimezone(db, colmado));
  const [cuota, usadas] = await Promise.all([cuotaVozDiaria(db), usadasHoy(db, id, dia)]);
  return c.json({ cuota, usadas, restantes: Math.max(0, cuota - usadas) });
});

/** Solo para lo que las reglas no entendieron. Devuelve la orden (que el teléfono vuelve a pasar por las reglas y confirmaciones). */
vozRoutes.post("/api/colmados/:id/voz/entender", requireAuth, async (c) => {
  const db = getDb(c.env.DB);
  const id = Number(c.req.param("id"));
  if (!(await puedeOperar(db, c.var.user, id))) return c.json({ error: "No autorizado" }, 403);
  const colmado = await getColmado(db, id);
  if (!colmado) return c.json({ error: "No existe ese negocio" }, 404);
  if (colmado.vozActiva === false) return c.json({ error: "La voz está apagada en este negocio" }, 409);
  const body = await c.req.json().catch(() => ({}));
  const texto = typeof body.texto === "string" ? body.texto.trim() : "";
  if (!normalizar(texto)) return c.json({ error: "No dijiste nada" }, 400);
  if (!(await permitirEvento(db, `voz-ia:${id}`, 30, 10 * 60_000))) return c.json({ error: "Demasiadas órdenes seguidas. Espera un momento." }, 429);
  const dia = hoy(await getColmadoTimezone(db, colmado));
  try {
    const r = await entenderOrden(c.env, db, id, dia, texto);
    if ("sinIA" in r) return c.json({ sinIA: true });
    if ("agotada" in r) return c.json({ agotada: true, cuota: r.cuota });
    return c.json({ comando: r.comando, restantes: r.restantes });
  } catch (err) {
    console.error("[voz] La IA no pudo entender:", err instanceof Error ? err.message : err);
    return c.json({ sinIA: true });
  }
});

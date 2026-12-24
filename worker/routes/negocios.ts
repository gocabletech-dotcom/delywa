import { datosCortesia } from "../lib/cortesia";
import { MODOS_ITBIS, MODOS_PROPINA } from "../lib/cargos";
import { Hono } from "hono";
import { fromZodError } from "zod-validation-error";
import { insertColmadoSchema, type Colmado } from "@shared/schema";
import type { AppEnv } from "../env";
import { getDb, type Db } from "../db";
import { requireAdmin, requireAuth, requireBusinessAccess } from "../lib/auth";
import { isUniqueViolation } from "../lib/d1";
import { claveDebil } from "../lib/claves";
import { ADMINISTRADORES } from "../lib/permisos";
import { archivosDelNegocio, borrarArchivosHuerfanos } from "../lib/archivos";
import {
  aplicarPlantillaMenu, assignColmadoOwner, createColmado, createSucursal, deleteColmado, enrichColmadoWithMoneda,
  getAllColmados, getColmado, getPais, getSucursalesByOwner, isOwnerOfColmado, setColmadoEstado, toSafeColmado,
  updateColmado, updateColmadoTecnologias, updateColmadoWhatsappConfig, type InsertColmado,
} from "../storage/colmados";
import {
  canUserAccessColmado, createUser, getAccessibleColmadoIds, getUserByEmail, getUserById, olvidarAcceso, toPublicUser, updateUserRole,
} from "../storage/users";
import { createOrUpdateMetodosPago, getAllPlanes, getMetodosPago, getPlan, getPlatformStats } from "../storage/catalogos";

const TIPOS_SIN_MENU = ["colmado", "colmadon"];
const ESTADOS_NEGOCIO = ["activo", "inactivo", "suspendido", "pendiente_revision", "rechazado"];
import { revisarPlanes } from "../lib/estado-plan";
const ESTADOS_SUSCRIPCION = ["activa", "en_gracia", "suspendida"];
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

export const negocioRoutes = new Hono<AppEnv>();

async function crearNegocio(db: Db, data: InsertColmado): Promise<Colmado> {
  const colmado = await createColmado(db, data);
  if (!TIPOS_SIN_MENU.includes(colmado.tipoNegocio)) {
    try {
      await aplicarPlantillaMenu(db, colmado.id, colmado.tipoNegocio);
    } catch (err) {
      // El negocio ya existe; la plantilla se puede aplicar luego desde el panel.
      console.error("[negocios] No se pudo aplicar la plantilla de menú:", err);
    }
  }
  return colmado;
}

// ---------- Sucursales del negocio en sesión ----------

negocioRoutes.get("/api/negocio/sucursales", requireAuth, async (c) => {
  const user = c.var.user;
  if (!user.colmadoId) return c.json({ error: "No tienes sucursales asignadas" }, 403);
  const db = getDb(c.env.DB);
  const registros = user.role === "colmado_owner"
    ? await getSucursalesByOwner(db, user.id)
    : (await Promise.all((await getAccessibleColmadoIds(db, user)).map((id) => getColmado(db, id)))).filter(
        (s): s is Colmado => Boolean(s),
      );
  const sucursales = await Promise.all(registros.map(async (sucursal) => {
    const pais = sucursal.paisId ? await getPais(db, sucursal.paisId) : undefined;
    return { ...toSafeColmado(sucursal, user.role === "colmado_owner"), paisCodigo: pais?.codigo || null };
  }));
  return c.json({ sucursales, sucursalActivaId: c.var.session.data.colmadoId || user.colmadoId });
});

negocioRoutes.post("/api/negocio/sucursales", requireAuth, async (c) => {
  const user = c.var.user;
  if (user.role !== "colmado_owner" || !user.colmadoId) return c.json({ error: "Solo el dueño puede crear sucursales" }, 403);
  const body = (await c.req.json().catch(() => null)) || {};
  const { nombre, whatsappNumero, direccion, ciudad, provincia, codigoPostal, latitud, longitud } = body;
  if (typeof nombre !== "string" || !nombre.trim() || typeof whatsappNumero !== "string" || !whatsappNumero.trim() ||
      typeof direccion !== "string" || !direccion.trim()) {
    return c.json({ error: "Nombre, WhatsApp y dirección son obligatorios" }, 400);
  }
  const db = getDb(c.env.DB);
  try {
    const sucursal = await createSucursal(db, user.colmadoId, {
      nombre: nombre.trim(),
      whatsappNumero: whatsappNumero.trim(),
      direccion: direccion.trim(),
      ciudad: ciudad || null,
      provincia: provincia || null,
      codigoPostal: codigoPostal || null,
      latitud: latitud != null && latitud !== "" ? String(latitud) : null,
      longitud: longitud != null && longitud !== "" ? String(longitud) : null,
    });
    olvidarAcceso(user);
    return c.json(await enrichColmadoWithMoneda(db, toSafeColmado(sucursal, true)), 201);
  } catch (error) {
    if (isUniqueViolation(error)) return c.json({ error: "Ese número de WhatsApp ya está registrado" }, 409);
    throw error;
  }
});

negocioRoutes.post("/api/negocio/sucursales/:id/seleccionar", requireAuth, async (c) => {
  const id = Number(c.req.param("id"));
  const user = c.var.user;
  if (!user.colmadoId || !Number.isInteger(id) || !(await canUserAccessColmado(getDb(c.env.DB), user, id))) {
    return c.json({ error: "No tienes permiso para seleccionar esta sucursal" }, 403);
  }
  c.var.session.set("colmadoId", id);
  return c.json({ success: true, sucursalId: id });
});

// Un usuario recién creado (rol "pending") registra su propio negocio.
negocioRoutes.post("/api/user/register-colmado", requireAuth, async (c) => {
  const user = c.var.user;
  if (user.role !== "pending") return c.json({ error: "Tu cuenta ya tiene un rol asignado" }, 403);
  const body = (await c.req.json().catch(() => null)) || {};
  const { nombre, whatsappNumero, direccion } = body;
  if (typeof nombre !== "string" || !nombre.trim() || typeof whatsappNumero !== "string" || !whatsappNumero.trim() ||
      typeof direccion !== "string" || !direccion.trim()) {
    return c.json({ error: "Nombre, WhatsApp y dirección son obligatorios" }, 400);
  }
  const db = getDb(c.env.DB);
  // El plan siempre es el de prueba; solo la plataforma asigna planes pagos.
  const trial = (await getAllPlanes(db)).find((p) => p.esTrial && p.activo) ?? (await getAllPlanes(db))[0];
  if (!trial) return c.json({ error: "No hay planes configurados" }, 500);
  try {
    const colmado = await crearNegocio(db, {
      nombre: nombre.trim(), whatsappNumero: whatsappNumero.trim(), direccion: direccion.trim(),
      // Igual que el registro de la página: nace en revisión hasta que la plataforma lo aprueba.
      planId: trial.id, estado: "pendiente_revision", ownerUserId: user.id,
    });
    await updateUserRole(db, user.id, "colmado_owner", colmado.id, null);
    c.var.session.set("colmadoId", colmado.id);
    c.var.session.set("userRole", "colmado_owner");
    return c.json(toSafeColmado(colmado, true), 201);
  } catch (error) {
    if (isUniqueViolation(error)) return c.json({ error: "Este número de WhatsApp ya está registrado" }, 409);
    throw error;
  }
});

// ---------- Negocios ----------

// La plataforma ve todos los datos del negocio, pero los tokens nunca salen completos del servidor.
const paraPlataforma = async (db: ReturnType<typeof getDb>) => (await getAllColmados(db)).map(({ evolutionApiKey: _k, evolutionApiUrl: _u, evolutionInstanceName: _i, ...n }) => ({
  ...n,
  whatsappAccessToken: n.whatsappAccessToken ? `••••${n.whatsappAccessToken.slice(-4)}` : null,
}));
negocioRoutes.get("/api/colmados", requireAuth, requireAdmin, async (c) => c.json(await paraPlataforma(getDb(c.env.DB))));
negocioRoutes.get("/api/admin/colmados", requireAuth, requireAdmin, async (c) => c.json(await paraPlataforma(getDb(c.env.DB))));

// Público: lo usan las páginas de pedido y seguimiento. Nunca incluye credenciales.
negocioRoutes.get("/api/colmados/:id", async (c) => {
  const id = Number(c.req.param("id"));
  const db = getDb(c.env.DB);
  const colmado = Number.isInteger(id) ? await getColmado(db, id) : undefined;
  if (!colmado) return c.json({ error: "Colmado no encontrado" }, 404);
  let conAcceso = false, personal = false, esPlataforma = false;
  const userId = c.var.session.data.userId;
  if (userId) {
    const user = await getUserById(db, userId);
    conAcceso = Boolean(user && (user.role === "platform_admin" || (user.role === "colmado_owner" && await isOwnerOfColmado(db, user.id, id))));
    esPlataforma = user?.role === "platform_admin";
    personal = conAcceso || Boolean(user && await canUserAccessColmado(db, user, id));
  }
  // Quien no trabaja en el negocio solo ve lo que ve cualquier cliente (no plan, suscripción ni configuración).
  if (!personal) {
    const { nombre, slug, logo, colorPrimario, direccion, ciudad, provincia, whatsappNumero, tipoNegocio, costoDelivery, tiempoEstimado, horarios, estaAbiertoManual, mensajeCerrado, paisId } = colmado as Record<string, any>;
    return c.json(await enrichColmadoWithMoneda(db, { id, nombre, slug, logo, colorPrimario, direccion, ciudad, provincia, whatsappNumero, tipoNegocio, costoDelivery, tiempoEstimado, horarios, estaAbiertoManual, mensajeCerrado, paisId } as any));
  }
  return c.json(await enrichColmadoWithMoneda(db, toSafeColmado(colmado, conAcceso, esPlataforma)));
});

negocioRoutes.post("/api/colmados", requireAuth, requireAdmin, async (c) => {
  const body = await c.req.json().catch(() => null);
  const result = insertColmadoSchema.safeParse(body);
  if (!result.success) return c.json({ error: fromZodError(result.error).message }, 400);
  try {
    return c.json(await crearNegocio(getDb(c.env.DB), result.data as InsertColmado), 201);
  } catch (error) {
    if (isUniqueViolation(error)) return c.json({ error: "Este número de WhatsApp ya está registrado" }, 409);
    throw error;
  }
});

negocioRoutes.patch("/api/colmados/:id", requireAuth, async (c) => {
  const id = Number(c.req.param("id"));
  const db = getDb(c.env.DB);
  const user = c.var.user;
  const esAdmin = user.role === "platform_admin";
  const esDueno = user.role === "colmado_owner" && Number.isInteger(id) && await isOwnerOfColmado(db, user.id, id);
  // El colmadero (encargado) cambia la configuración del día a día de las sucursales que maneja.
  const esColmadero = user.role === "admin_pedidos" && Number.isInteger(id) && await canUserAccessColmado(db, user, id);
  if (!Number.isInteger(id) || !(esAdmin || esDueno || esColmadero)) {
    return c.json({ error: "No tienes permiso para modificar este colmado" }, 403);
  }
  const body = (await c.req.json().catch(() => null)) || {};
  if (esColmadero) {
    // Identidad del negocio y su número de WhatsApp: solo el dueño.
    for (const reservado of ["nombre", "tipoNegocio", "whatsappNumero", "logo", "colorPrimario", "rnc", "paisId", "codigoPais"]) delete (body as Record<string, unknown>)[reservado];
  }
  const updateData: Record<string, unknown> = {};

  const texto = [
    "nombre", "direccion", "ciudad", "provincia", "logo", "descripcion", "encargadoNombre", "telefonoAlternativo",
    "tiempoEstimado", "horaApertura", "horaCierre", "mensajeCerrado", "mensajeBienvenida", "mensajeConfirmacion",
    "tipoNegocio", "whatsappNumero",
  ] as const;
  for (const key of texto) if (body[key] !== undefined) updateData[key] = body[key];
  if (updateData.whatsappNumero !== undefined) {
    // Solo dígitos, con el código del país (ej. 18095551234). Un número mal escrito rompe los avisos y wa.me.
    const n = String(updateData.whatsappNumero ?? "").replace(/\D/g, "");
    if (n.length < 8 || n.length > 15) return c.json({ error: "El número de WhatsApp debe tener entre 8 y 15 dígitos, con el código del país" }, 400);
    updateData.whatsappNumero = n;
  }
  for (const key of ["latitud", "longitud"] as const) {
    if (body[key] !== undefined) updateData[key] = body[key] === null || body[key] === "" ? null : String(body[key]);
  }
  for (const key of ["costoDelivery", "radioEntrega", "pedidoMinimo", "impuesto"] as const) {
    if (body[key] === undefined) continue;
    if (body[key] === null || body[key] === "") { updateData[key] = null; continue; }
    const n = Number(body[key]);
    if (!Number.isFinite(n) || n < 0) return c.json({ error: `Valor inválido para ${key}` }, 400);
    updateData[key] = String(body[key]);
  }
  if (body.colorPrimario !== undefined) {
    if (typeof body.colorPrimario !== "string" || !HEX_COLOR.test(body.colorPrimario)) {
      return c.json({ error: "El color debe ser un código HEX válido, por ejemplo #25D366" }, 400);
    }
    updateData.colorPrimario = body.colorPrimario.toUpperCase();
  }
  if (body.diasServicio !== undefined) {
    if (!Array.isArray(body.diasServicio) || body.diasServicio.some((d: unknown) => typeof d !== "string")) {
      return c.json({ error: "Los días de servicio no son válidos" }, 400);
    }
    updateData.diasServicio = body.diasServicio;
  }
  // ITBIS y propina en los pedidos (los puede cambiar el dueño o la plataforma).
  if (body.vozActiva !== undefined) updateData.vozActiva = body.vozActiva === true;
  if (body.vozLeerNuevos !== undefined) updateData.vozLeerNuevos = body.vozLeerNuevos === true;
  if (body.vozConfirmar !== undefined) {
    if (!["importante", "todo"].includes(body.vozConfirmar)) return c.json({ error: "Nivel de confirmación de voz no válido" }, 400);
    updateData.vozConfirmar = body.vozConfirmar;
  }
  if (body.cobrarImpuestos !== undefined) updateData.cobrarImpuestos = body.cobrarImpuestos === true;
  if (body.itbisModo !== undefined) {
    if (!(MODOS_ITBIS as readonly string[]).includes(String(body.itbisModo))) return c.json({ error: "Tasa de ITBIS no válida (general, reducida o exento)" }, 400);
    updateData.itbisModo = String(body.itbisModo);
  }
  if (body.propinaModo !== undefined) {
    if (!(MODOS_PROPINA as readonly string[]).includes(String(body.propinaModo))) return c.json({ error: "Propina no válida (según el tipo, sí o no)" }, 400);
    updateData.propinaModo = String(body.propinaModo);
  }
  if (body.estaAbiertoManual !== undefined) updateData.estaAbiertoManual = Boolean(body.estaAbiertoManual);
  if (body.tituloCompartirPedido !== undefined) updateData.tituloCompartirPedido = body.tituloCompartirPedido || null;
  if (body.descripcionCompartirPedido !== undefined) updateData.descripcionCompartirPedido = body.descripcionCompartirPedido || null;
  if (body.codigoPostal !== undefined) updateData.codigoPostal = body.codigoPostal || null;
  if (body.botPromptCustom !== undefined) updateData.botPromptCustom = body.botPromptCustom || null;
  if (body.paisId !== undefined) {
    updateData.paisId = body.paisId === null || body.paisId === "" || body.paisId === 0 ? null : parseInt(body.paisId);
  }

  // Plan, facturación y tecnologías: solo la plataforma. Un dueño no puede
  // cambiarse el plan ni extender su propia suscripción.
  if (esAdmin) {
    if (body.planId !== undefined) updateData.planId = Number(body.planId);
    if (body.fechaInicioPlan !== undefined) updateData.fechaInicioPlan = body.fechaInicioPlan ? new Date(body.fechaInicioPlan) : null;
    if (body.fechaVencimiento !== undefined) updateData.fechaVencimiento = body.fechaVencimiento ? new Date(body.fechaVencimiento) : null;
    if (body.estadoSuscripcion !== undefined) {
      if (!ESTADOS_SUSCRIPCION.includes(body.estadoSuscripcion)) return c.json({ error: "Estado de suscripción inválido" }, 400);
      updateData.estadoSuscripcion = body.estadoSuscripcion;
    }
    if (body.diaCorte !== undefined) updateData.diaCorte = parseInt(body.diaCorte);
    if (body.diasGracia !== undefined) updateData.diasGracia = parseInt(body.diasGracia);
    if (body.tecnologiasHabilitadas !== undefined) updateData.tecnologiasHabilitadas = body.tecnologiasHabilitadas;
    // Cortesía: todo incluido, sin límites y sin vencer (no se cobra). Al quitarla vuelve a su plan y su fecha.
    if (body.cortesia !== undefined || body.cortesiaMotivo !== undefined || body.cortesiaRevision !== undefined) {
      const actual = await getColmado(db, id);
      const r = datosCortesia(body, actual, user.email ?? user.firstName ?? user.id);
      if ("error" in r) return c.json({ error: r.error }, 400);
      Object.assign(updateData, r.datos);
      if (body.cortesia !== undefined) c.set("bitacoraDetalle", `cortesia=${body.cortesia === true ? "si" : "no"}${body.cortesiaMotivo ? ` motivo=${String(body.cortesiaMotivo)}` : ""}`);
    }
  }
  // La plataforma le cambia el plan a un negocio y la fecha que queda ya pasó (o no hay): empieza hoy y
  // dura lo que dura ese plan. Si no, seguiría en modo limitado aunque se le haya dado el plan nuevo.
  // Guardar sin cambiar de plan no le alarga nada.
  if (esAdmin && typeof updateData.planId === "number" && updateData.cortesia !== true) {
    const actual = await getColmado(db, id);
    const plan = await getPlan(db, updateData.planId);
    if (!plan) return c.json({ error: "Ese plan no existe" }, 400);
    const vence = updateData.fechaVencimiento !== undefined ? updateData.fechaVencimiento as Date | null : actual?.fechaVencimiento ?? null;
    const cambio = actual && actual.planId !== updateData.planId;
    if (cambio && (!vence || new Date(vence).getTime() <= Date.now())) {
      const hoy = new Date();
      updateData.fechaInicioPlan = hoy;
      updateData.fechaVencimiento = new Date(hoy.getTime() + (plan.duracionDias || 30) * 86_400_000);
    }
  }
  for (const key of ["fechaInicioPlan", "fechaVencimiento"] as const) {
    const value = updateData[key];
    if (value instanceof Date && Number.isNaN(value.getTime())) return c.json({ error: "Fecha inválida" }, 400);
  }
  for (const key of ["planId", "diaCorte", "diasGracia", "paisId"] as const) {
    if (updateData[key] !== undefined && updateData[key] !== null && !Number.isInteger(updateData[key])) {
      return c.json({ error: `Valor inválido para ${key}` }, 400);
    }
  }
  for (const key of ["nombre", "direccion", "whatsappNumero", "tipoNegocio"] as const) {
    if (updateData[key] !== undefined && (typeof updateData[key] !== "string" || !(updateData[key] as string).trim())) {
      return c.json({ error: `El campo ${key} no puede quedar vacío` }, 400);
    }
  }

  if (Object.keys(updateData).length === 0) return c.json({ error: "Se requiere al menos un campo para actualizar" }, 400);
  try {
    let updated = await updateColmado(db, id, updateData);
    if (!updated) return c.json({ error: "Colmado no encontrado" }, 404);
    // Cambió el plan, su fecha o la cortesía: el estado (activa, gracia, limitado) se pone al día ya.
    if (esAdmin && ["planId", "fechaInicioPlan", "fechaVencimiento", "cortesia"].some((k) => k in updateData) && !("estadoSuscripcion" in body)) {
      await revisarPlanes(c.env, db);
      updated = (await getColmado(db, id)) ?? updated;
    }
    return c.json(await enrichColmadoWithMoneda(db, toSafeColmado(updated, true, esAdmin)));
  } catch (error) {
    if (isUniqueViolation(error)) return c.json({ error: "Este número de WhatsApp ya está registrado" }, 409);
    throw error;
  }
});

negocioRoutes.patch("/api/admin/colmados/:id/tecnologias", requireAuth, requireAdmin, async (c) => {
  const id = Number(c.req.param("id"));
  const body = (await c.req.json().catch(() => null)) || {};
  const tecnologias: Record<string, boolean> = {};
  for (const key of ["meta", "link_pedido"] as const) {
    if (body[key] !== undefined) tecnologias[key] = Boolean(body[key]);
  }
  if (Object.keys(tecnologias).length === 0) return c.json({ error: "Se requiere al menos una tecnología" }, 400);
  const db = getDb(c.env.DB);
  const colmado = await getColmado(db, id);
  if (!colmado) return c.json({ error: "Negocio no encontrado" }, 404);
  const merged = { ...(colmado.tecnologiasHabilitadas || {}), ...tecnologias };
  await updateColmadoTecnologias(db, id, merged);
  return c.json({ tecnologiasHabilitadas: merged });
});

negocioRoutes.post("/api/colmados/:id/assign-owner", requireAuth, async (c) => {
  if (c.var.user.role !== "platform_admin") return c.json({ error: "Solo el administrador puede asignar dueños" }, 403);
  const colmadoId = Number(c.req.param("id"));
  const body = (await c.req.json().catch(() => null)) || {};
  if (!body.ownerUserId) return c.json({ error: "Se requiere el ID del usuario dueño" }, 400);
  const db = getDb(c.env.DB);
  const [colmado, owner] = await Promise.all([getColmado(db, colmadoId), getUserById(db, String(body.ownerUserId))]);
  if (!colmado) return c.json({ error: "Negocio no encontrado" }, 404);
  if (!owner || owner.role === "platform_admin") return c.json({ error: "Usuario no válido para ser dueño" }, 400);
  await assignColmadoOwner(db, colmadoId, owner.id);
  return c.json(await getColmado(db, colmadoId));
});

negocioRoutes.post("/api/colmados/:id/owner", requireAuth, async (c) => {
  if (c.var.user.role !== "platform_admin") return c.json({ error: "Solo el administrador puede crear dueños" }, 403);
  const colmadoId = Number(c.req.param("id"));
  const body = (await c.req.json().catch(() => null)) || {};
  const { email, password, firstName } = body;
  if (typeof email !== "string" || !email.trim() || typeof password !== "string" || !password || typeof firstName !== "string" || !firstName.trim()) {
    return c.json({ error: "Se requiere email, contraseña y nombre" }, 400);
  }
  { const debil = await claveDebil(password); if (debil) return c.json({ error: debil }, 400); }
  const db = getDb(c.env.DB);
  if (!(await getColmado(db, colmadoId))) return c.json({ error: "Negocio no encontrado" }, 404);
  if (await getUserByEmail(db, email)) return c.json({ error: "Ya existe un usuario con este email" }, 409);
  const owner = await createUser(db, { idPrefix: "owner", email, password, firstName, role: "colmado_owner", colmadoId });
  await updateColmado(db, colmadoId, { ownerUserId: owner.id });
  return c.json({ user: toPublicUser(owner) }, 201);
});

negocioRoutes.delete("/api/colmados/:id", requireAuth, async (c) => {
  if (c.var.user.role !== "platform_admin") {
    return c.json({ error: "Solo el administrador de la plataforma puede eliminar colmados" }, 403);
  }
  const db = getDb(c.env.DB);
  const id = Number(c.req.param("id"));
  const archivos = Number.isInteger(id) ? await archivosDelNegocio(db, id) : [];
  await deleteColmado(db, id);
  // Sus fotos, logo y comprobantes se borran de R2 (si nadie más los usa).
  const tarea = borrarArchivosHuerfanos(c.env, archivos);
  try { c.executionCtx.waitUntil(tarea); } catch { await tarea; }
  return c.json({ success: true, message: "Colmado eliminado" });
});

negocioRoutes.patch("/api/colmados/:id/estado", requireAuth, async (c) => {
  if (c.var.user.role !== "platform_admin") {
    return c.json({ error: "Solo el administrador de la plataforma puede cambiar el estado" }, 403);
  }
  const body = (await c.req.json().catch(() => null)) || {};
  if (!ESTADOS_NEGOCIO.includes(body.estado)) return c.json({ error: "Estado inválido" }, 400);
  const updated = await setColmadoEstado(getDb(c.env.DB), Number(c.req.param("id")), body.estado);
  if (!updated) return c.json({ error: "Negocio no encontrado" }, 404);
  return c.json({ success: true, colmado: updated });
});

negocioRoutes.patch("/api/colmados/:id/whatsapp-config", requireAuth, async (c) => {
  const colmadoId = Number(c.req.param("id"));
  const db = getDb(c.env.DB);
  const user = c.var.user;
  if (!(user.role === "platform_admin" || (user.role === "colmado_owner" && await isOwnerOfColmado(db, user.id, colmadoId)))) {
    return c.json({ error: "No tienes permiso para modificar este colmado" }, 403);
  }
  const body = (await c.req.json().catch(() => null)) || {};
  const { phoneNumberId, accessToken } = body;
  if (typeof phoneNumberId !== "string" || !phoneNumberId.trim() || typeof accessToken !== "string" || !accessToken.trim()) {
    return c.json({ error: "Se requieren phoneNumberId y accessToken" }, 400);
  }
  await updateColmadoWhatsappConfig(db, colmadoId, phoneNumberId.trim(), accessToken.trim());
  return c.json({ success: true });
});

// ---------- Métodos de pago ----------

// Solo el personal del negocio: aquí van las cuentas de banco. El bot las lee directo de la base.
negocioRoutes.get("/api/colmados/:id/metodos-pago", requireAuth, requireBusinessAccess(), async (c) => {
  const colmadoId = Number(c.req.param("id"));
  const metodos = Number.isInteger(colmadoId) ? await getMetodosPago(getDb(c.env.DB), colmadoId) : undefined;
  return c.json(metodos ?? {
    id: 0, colmadoId, efectivo: true, transferencia: false, tarjeta: false, bancos: [], fechaModificacion: new Date(),
  });
});

negocioRoutes.put("/api/colmados/:id/metodos-pago", requireAuth, requireBusinessAccess(), async (c) => {
  // Las cuentas de banco donde paga el cliente: solo el dueño o el colmadero.
  if (!ADMINISTRADORES.includes(c.var.user.role ?? "")) return c.json({ error: "No tienes permiso para cambiar las formas de pago" }, 403);
  const body = (await c.req.json().catch(() => null)) || {};
  const data: Parameters<typeof createOrUpdateMetodosPago>[2] = {};
  for (const key of ["efectivo", "transferencia", "tarjeta"] as const) {
    if (body[key] !== undefined) data[key] = Boolean(body[key]);
  }
  if (body.bancos !== undefined) {
    if (!Array.isArray(body.bancos)) return c.json({ error: "La lista de bancos no es válida" }, 400);
    data.bancos = body.bancos
      .filter((b: any) => b && typeof b.nombre === "string" && typeof b.numeroCuenta === "string")
      .map((b: any) => ({
        nombre: b.nombre, numeroCuenta: b.numeroCuenta,
        ...(typeof b.tipoCuenta === "string" ? { tipoCuenta: b.tipoCuenta } : {}),
        ...(typeof b.titular === "string" ? { titular: b.titular } : {}),
      }));
  }
  return c.json(await createOrUpdateMetodosPago(getDb(c.env.DB), Number(c.req.param("id")), data));
});

// ---------- Plataforma ----------

negocioRoutes.get("/api/admin/stats", requireAuth, requireAdmin, async (c) => c.json(await getPlatformStats(getDb(c.env.DB))));

negocioRoutes.post("/api/admin/check-subscriptions", requireAuth, requireAdmin, async (c) => {
  // Mismo cálculo que el cron de cada hora: activa → 3 días de gracia → modo limitado.
  const cambios = await revisarPlanes(c.env, getDb(c.env.DB));
  return c.json({ success: true, actualizados: cambios.length, detalles: cambios });
});

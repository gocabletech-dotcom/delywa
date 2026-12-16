import { Hono } from "hono";
import { like } from "drizzle-orm";
import { configuracionSistema } from "@shared/schema";
import type { AppEnv } from "../env";
import { getDb } from "../db";
import { requireAdmin, requireAuth } from "../lib/auth";
import { upsertConfiguracion } from "../storage/catalogos";

// Plataforma → Puesta en marcha: lista de pasos manuales para dejar Delywa listo en República Dominicana.
// Cada paso se marca con «Ya lo hice». Se guarda en configuracion_sistema (clave puesta_en_marcha:<id>);
// no hay tabla nueva y nada se borra: desmarcar solo cambia el valor.
export const puestaEnMarchaRoutes = new Hono<AppEnv>();
puestaEnMarchaRoutes.use("/api/admin/puesta-en-marcha", requireAuth, requireAdmin);
puestaEnMarchaRoutes.use("/api/admin/puesta-en-marcha/*", requireAuth, requireAdmin);

export const PREFIJO = "puesta_en_marcha:";

export type Paso = { id: string; grupo: string; titulo: string; detalle: string; opcional?: boolean; seccion?: string };

export const PASOS: Paso[] = [
  { id: "meta-verificacion", grupo: "WhatsApp (Meta)", titulo: "Verificar el negocio en Meta Business", detalle: "Sin la verificación, Meta limita cuántos clientes se pueden escribir al día." },
  { id: "meta-numero", grupo: "WhatsApp (Meta)", titulo: "Conectar el número de WhatsApp Business", detalle: "Número propio de la plataforma, con su identificador y token cargados en Integraciones.", seccion: "integraciones" },
  { id: "meta-plantillas", grupo: "WhatsApp (Meta)", titulo: "Plantillas de WhatsApp aprobadas", detalle: "Alertas y avisos fuera de la ventana de 24 horas necesitan plantilla aprobada por Meta.", seccion: "zip-alert-template" },
  { id: "stripe-real", grupo: "Cobros", titulo: "Stripe en modo real con el webhook configurado", detalle: "Claves reales, webhook apuntando a la plataforma y un cobro de prueba hecho de punta a punta.", seccion: "integraciones" },
  { id: "dgii-ecf", grupo: "Impuestos", titulo: "Alta y certificado de factura electrónica con la DGII", detalle: "Solo si la plataforma o sus negocios van a emitir e-CF. Mira la sección Factura electrónica.", opcional: true, seccion: "facturacion" },
  { id: "itbis-propina", grupo: "Impuestos", titulo: "Tasas de ITBIS y propina confirmadas por un contador", detalle: "Las tasas por defecto son un punto de partida; confírmalas antes de usarlas en facturas reales." },
  { id: "dominio-correo", grupo: "Dominio y correo", titulo: "Dominio y correo de soporte con SPF y DKIM", detalle: "Para que los correos de la plataforma lleguen a la bandeja y no a correo no deseado." },
  { id: "turnstile", grupo: "Seguridad", titulo: "Turnstile activo en los formularios públicos", detalle: "Protege el registro y la solicitud de derechos contra robots.", seccion: "integraciones" },
  { id: "dos-pasos", grupo: "Seguridad", titulo: "Verificación en dos pasos en las cuentas de plataforma", detalle: "Actívala en Seguridad para cada persona administradora.", seccion: "seguridad" },
  { id: "respaldo-externo", grupo: "Seguridad", titulo: "Copia de respaldo fuera de Cloudflare", detalle: "Los respaldos diarios ya existen dentro de Cloudflare. Una copia externa puede tener costo.", opcional: true, seccion: "seguridad" },
  { id: "legal-abogado", grupo: "Legal", titulo: "Textos legales revisados por un abogado", detalle: "Términos, privacidad y cookies frente a la Ley 172-13 y la ley de protección al consumidor.", seccion: "privacidad" },
  { id: "pedido-prueba", grupo: "Pruebas", titulo: "Pedido de prueba de punta a punta", detalle: "Un pedido por el chat web y otro por WhatsApp, hasta que el negocio lo recibe y el delivery lo entrega." },
];

type Marca = { hecho: boolean; fecha: string | null; por: string | null };

function leer(valor: string | null | undefined): Marca {
  try {
    const v = JSON.parse(valor ?? "{}");
    return { hecho: v.hecho === true, fecha: typeof v.fecha === "string" ? v.fecha : null, por: typeof v.por === "string" ? v.por : null };
  } catch {
    return { hecho: false, fecha: null, por: null };
  }
}

puestaEnMarchaRoutes.get("/api/admin/puesta-en-marcha", async (c) => {
  const db = getDb(c.env.DB);
  const filas = await db.select().from(configuracionSistema).where(like(configuracionSistema.clave, `${PREFIJO}%`));
  const porClave = new Map(filas.map((f) => [f.clave, f.valor]));
  const pasos = PASOS.map((p) => ({ ...p, ...leer(porClave.get(PREFIJO + p.id)) }));
  const obligatorios = pasos.filter((p) => !p.opcional);
  return c.json({ pasos, hechos: obligatorios.filter((p) => p.hecho).length, total: obligatorios.length });
});

puestaEnMarchaRoutes.put("/api/admin/puesta-en-marcha/:id", async (c) => {
  const paso = PASOS.find((p) => p.id === c.req.param("id"));
  if (!paso) return c.json({ error: "Paso no encontrado" }, 404);
  const cuerpo = await c.req.json().catch(() => ({})) as { hecho?: unknown };
  if (typeof cuerpo.hecho !== "boolean") return c.json({ error: "Indica si el paso está hecho (true o false)" }, 400);
  const u = c.var.user;
  const marca: Marca = cuerpo.hecho
    ? { hecho: true, fecha: new Date().toISOString(), por: u.email ?? u.firstName ?? u.id }
    : { hecho: false, fecha: null, por: null };
  c.set("bitacoraDetalle", `${paso.id}: ${cuerpo.hecho ? "hecho" : "pendiente"}`);
  await upsertConfiguracion(getDb(c.env.DB), PREFIJO + paso.id, JSON.stringify(marca), `Puesta en marcha: ${paso.titulo}`, "json");
  return c.json({ id: paso.id, ...marca });
});

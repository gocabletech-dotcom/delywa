import { Hono, type Context } from "hono";
import { eq } from "drizzle-orm";
import { colmados, configuracionSistema } from "@shared/schema";
import type { AppEnv, Env } from "../env";
import { getDb, type Db } from "../db";
import { requireAdmin, requireAuth } from "../lib/auth";
import {
  CAMPOS, PREFIJO, SinClaveMaestra, cifrar, claveOpenAINegocio, enmascarar, envEfectivo, esCampo, leerIntegraciones,
  olvidarCache, type NombreCampo,
} from "../lib/integraciones";
import { graphUrl, http, versionGraphValida } from "../lib/whatsapp";
import { verificarTurnstile } from "../lib/turnstile";
import { correoListo, enviarCorreo, plantillaCorreo } from "../lib/correo";
import { cfgStripe, sincronizarPlanEnStripe, stripeApi } from "../lib/stripe";
import { planes } from "@shared/schema";

// Panel de plataforma → Integraciones: llaves de OpenAI, Meta y Turnstile.
// Solo platform_admin. Los secretos nunca se devuelven completos.
export const integracionRoutes = new Hono<AppEnv>();
integracionRoutes.use("/api/admin/integraciones", requireAuth, requireAdmin);
integracionRoutes.use("/api/admin/integraciones/*", requireAuth, requireAdmin);
integracionRoutes.use("/api/admin/colmados/:id/ia", requireAuth, requireAdmin);
integracionRoutes.use("/api/admin/colmados/:id/ia/*", requireAuth, requireAdmin);

/** El entorno de Cloudflare sin las llaves del panel (las rutas lo leen de nuevo después de guardar). */
const crudo = (c: Context<AppEnv>): Env => c.env.__base ?? c.env;

const TIEMPO_MAXIMO_MS = 15_000;

async function cuerpo(c: Context<AppEnv>): Promise<Record<string, any>> {
  return ((await c.req.json().catch(() => null)) || {}) as Record<string, any>;
}

/** Revisa un valor antes de guardarlo; devuelve el mensaje de error o null si sirve. */
function validar(campo: NombreCampo, valor: string): string | null {
  if (valor.length > 2000 || (campo !== "correo_desde" && /\s/.test(valor))) return "no puede tener espacios ni ser tan largo";
  switch (campo) {
    case "meta_app_id":
    case "meta_config_id":
      return /^\d{5,30}$/.test(valor) ? null : "debe ser solo números";
    case "meta_graph_version":
      return versionGraphValida(valor) ? null : "debe tener la forma v24.0";
    case "ai_gateway_url":
      return /^https:\/\/gateway\.ai\.cloudflare\.com\/v1\/[\w-]+\/[\w-]+\/openai\/?$/.test(valor)
        ? null : "debe ser la dirección de OpenAI de tu AI Gateway (https://gateway.ai.cloudflare.com/v1/…/…/openai)";
    case "whatsapp_verify_token":
      return valor.length >= 16 ? null : "debe tener al menos 16 caracteres";
    case "correo_desde":
      return /^(?:[^<>\r\n]{1,60}<[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+>|[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+)$/.test(valor)
        ? null : "debe ser un correo, por ejemplo: DelyWa <no-responder@delywa.com>";
    case "turnstile_activo":
      return "se activa con el botón «Probar y activar»";
    case "stripe_key":
      return /^(sk|rk)_test_[\w]{10,}$/.test(valor) ? null : "debe ser la llave secreta de prueba (empieza con sk_test_)";
    case "stripe_key_real":
      return /^(sk|rk)_live_[\w]{10,}$/.test(valor) ? null : "debe ser la llave secreta real (empieza con sk_live_)";
    case "stripe_webhook":
    case "stripe_webhook_real":
      return /^whsec_[\w]{10,}$/.test(valor) ? null : "debe empezar con whsec_";
    case "stripe_sumar_comision":
      return valor === "true" || valor === "false" ? null : "debe ser true o false";
    case "stripe_ambiente":
      return valor === "prueba" || valor === "real" ? null : "debe ser prueba o real";
    default:
      return valor.length >= 8 ? null : "es demasiado corto";
  }
}

async function guardar(db: Db, env: Env, clave: string, secreto: boolean, valor: string | null, etiqueta: string): Promise<void> {
  if (valor === null) {
    await db.delete(configuracionSistema).where(eq(configuracionSistema.clave, clave));
    return;
  }
  const guardado = secreto ? await cifrar(valor, env.DELYWA_CLAVE_MAESTRA) : valor;
  await db.insert(configuracionSistema)
    .values({ clave, valor: guardado, descripcion: etiqueta, tipo: secreto ? "secreto" : "texto" })
    .onConflictDoUpdate({ target: configuracionSistema.clave, set: { valor: guardado, fechaModificacion: new Date() } });
}

/** Estado de todas las llaves para el panel. */
async function estado(c: Context<AppEnv>) {
  const base = crudo(c);
  const datos = await leerIntegraciones(base);
  const efectivo = await envEfectivo(base);
  const campos = (Object.keys(CAMPOS) as NombreCampo[]).filter((campo) => campo !== "turnstile_activo").map((campo) => {
    const def = CAMPOS[campo];
    const panel = datos.valores[campo];
    const nube = "env" in def && def.env ? (base as any)[def.env] as string | undefined : undefined;
    const valor = panel || nube;
    return {
      campo,
      etiqueta: def.etiqueta,
      secreto: def.secreto,
      configurado: Boolean(valor),
      origen: panel ? "panel" : nube ? "cloudflare" : null,
      vista: def.secreto ? enmascarar(valor) : valor ?? null,
      ilegible: datos.ilegibles.includes(campo),
    };
  });
  const urlPublica = (base.PUBLIC_URL || new URL(c.req.url).origin).replace(/\/+$/, "");
  return {
    claveMaestra: Boolean(base.DELYWA_CLAVE_MAESTRA),
    campos,
    meta: {
      webhookUrl: `${urlPublica}/api/webhook/whatsapp`,
      // El administrador tiene que copiarlo a Meta, así que se muestra completo.
      verifyToken: efectivo.WHATSAPP_VERIFY_TOKEN ?? null,
      eliminacionDatosUrl: `${urlPublica}/api/webhook/data-deletion`,
    },
    stripe: {
      webhookUrl: `${urlPublica}/api/stripe/webhook`,
      eventos: EVENTOS_STRIPE,
      sumarComision: datos.valores.stripe_sumar_comision === "true",
      ambiente: datos.valores.stripe_ambiente === "real" ? "real" : "prueba",
    },
    turnstile: { activo: datos.valores.turnstile_activo === "true", siteKey: efectivo.__integraciones?.valores.turnstile_site_key ?? null },
    negociosConLlavePropia: Object.keys(datos.openaiPorNegocio).length,
  };
}

integracionRoutes.get("/api/admin/integraciones", async (c) => {
  const db = getDb(c.env.DB);
  // Primer uso: se crea un token de verificación del webhook al azar para que no haya que inventarlo.
  const datos = await leerIntegraciones(crudo(c), db);
  if (!datos.valores.whatsapp_verify_token && !crudo(c).WHATSAPP_VERIFY_TOKEN && crudo(c).DELYWA_CLAVE_MAESTRA) {
    const token = [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, "0")).join("");
    await guardar(db, crudo(c), `${PREFIJO}whatsapp_verify_token`, true, token, CAMPOS.whatsapp_verify_token.etiqueta);
    olvidarCache(c.env);
  }
  return c.json(await estado(c));
});

integracionRoutes.put("/api/admin/integraciones", async (c) => {
  const body = await cuerpo(c);
  const valores = body.valores;
  if (!valores || typeof valores !== "object" || Array.isArray(valores)) return c.json({ error: "Faltan los valores" }, 400);
  const cambios: Array<[NombreCampo, string | null]> = [];
  for (const [campo, crudo] of Object.entries(valores)) {
    if (!esCampo(campo)) return c.json({ error: `Campo desconocido: ${campo}` }, 400);
    if (crudo !== null && typeof crudo !== "string") return c.json({ error: `${CAMPOS[campo].etiqueta}: valor no válido` }, 400);
    const valor = typeof crudo === "string" ? crudo.trim() : null;
    if (valor) {
      const error = validar(campo, valor);
      if (error) return c.json({ error: `${CAMPOS[campo].etiqueta}: ${error}` }, 400);
    }
    cambios.push([campo, valor || null]);
  }
  // Cobrar en real solo con la llave real guardada (o guardándola en el mismo cambio).
  const pasaAReal = cambios.find(([campo, v]) => campo === "stripe_ambiente" && v === "real");
  if (pasaAReal) {
    const llaveReal = cambios.find(([campo]) => campo === "stripe_key_real")?.[1] ?? (await leerIntegraciones(crudo(c))).valores.stripe_key_real;
    if (!llaveReal) return c.json({ error: "Para cobrar de verdad primero guarda la llave secreta real de Stripe (sk_live_…)." }, 400);
  }
  const hayTurnstile = cambios.some(([campo]) => campo === "turnstile_site_key" || campo === "turnstile_secret_key");
  const db = getDb(c.env.DB);
  try {
    for (const [campo, valor] of cambios) {
      await guardar(db, crudo(c), `${PREFIJO}${campo}`, CAMPOS[campo].secreto, valor, CAMPOS[campo].etiqueta);
    }
  } catch (err) {
    if (err instanceof SinClaveMaestra) return c.json({ error: err.message }, 503);
    throw err;
  }
  // Llaves de Turnstile nuevas: se apaga hasta probarlas, para que nadie quede fuera del login.
  c.set("bitacoraDetalle", `Cambió: ${cambios.map(([campo, v]) => `${CAMPOS[campo].etiqueta}${v === null ? " (quitada)" : ""}`).join(", ")}`);
  if (hayTurnstile) await guardar(db, crudo(c), `${PREFIJO}turnstile_activo`, false, null, CAMPOS.turnstile_activo.etiqueta);
  olvidarCache(c.env);
  // Se prendió o apagó «sumar la comisión»: los precios de Stripe de cada plan se ponen al día (los pagos nuevos usan el nuevo).
  if (cambios.some(([campo]) => campo === "stripe_sumar_comision")) {
    const env = await envEfectivo(crudo(c));
    const db = getDb(env.DB);
    for (const p of await db.select({ id: planes.id }).from(planes)) await sincronizarPlanEnStripe(env, db, p.id);
  }
  return c.json(await estado(c));
});

// ---------- Pruebas (no gastan saldo) ----------

/** Avisos que hay que marcar al crear el destino del webhook en Stripe. */
export const EVENTOS_STRIPE = [
  "checkout.session.completed", "customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted",
  "invoice.paid", "invoice.payment_failed", "invoice.finalized", "charge.refunded",
];

integracionRoutes.post("/api/admin/integraciones/probar-stripe", async (c) => {
  const env = await envEfectivo(crudo(c));
  const resultados: string[] = [];
  let ok = false;
  for (const modo of ["prueba", "real"] as const) {
    const C = cfgStripe(env, modo);
    if (!C.key) continue;
    try {
      // Leer el saldo no cobra nada.
      const saldo = await stripeApi<any>(C.key, "GET", "/balance");
      const usd = (saldo.available ?? []).find((b: any) => b.currency === "usd");
      resultados.push(`${modo === "real" ? "Real" : "Prueba"}: la llave funciona${usd ? ` (disponible US$${(usd.amount / 100).toFixed(2)})` : ""}${C.webhook ? "" : ", pero falta la firma del webhook"}.`);
      ok = true;
    } catch (e) {
      resultados.push(`${modo === "real" ? "Real" : "Prueba"}: Stripe rechazó la llave (${e instanceof Error ? e.message : e}).`);
    }
  }
  if (!resultados.length) return c.json({ ok: false, mensaje: "No hay llaves de Stripe guardadas." });
  const env2 = env;
  return c.json({ ok, mensaje: `${resultados.join(" ")} Cobra el ambiente de ${cfgStripe(env2).ambiente === "real" ? "dinero real" : "prueba"}.` });
});

async function probarOpenAI(apiKey: string | undefined, gateway: string | undefined) {
  if (!apiKey) return { ok: false, mensaje: "No hay llave de OpenAI configurada." };
  try {
    // Listar modelos no consume saldo.
    const res = await http.fetch(`${(gateway || "https://api.openai.com/v1").replace(/\/+$/, "")}/models`, {
      headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(TIEMPO_MAXIMO_MS),
    });
    if (res.ok) return { ok: true, mensaje: "OpenAI respondió bien: la llave funciona." };
    if (res.status === 401) return { ok: false, mensaje: "OpenAI rechazó la llave (401). Revisa que la copiaste completa." };
    if (res.status === 429) return { ok: false, mensaje: "OpenAI dice que la cuenta no tiene saldo o llegó a su límite (429)." };
    return { ok: false, mensaje: `OpenAI respondió con el código ${res.status}.` };
  } catch {
    return { ok: false, mensaje: "No se pudo contactar a OpenAI." };
  }
}

integracionRoutes.post("/api/admin/integraciones/probar-openai", async (c) => {
  const env = await envEfectivo(crudo(c));
  return c.json(await probarOpenAI(env.OPENAI_API_KEY, env.AI_GATEWAY_URL));
});

integracionRoutes.post("/api/admin/integraciones/probar-meta", async (c) => {
  const env = await envEfectivo(crudo(c));
  const appId = env.META_APP_ID?.trim();
  const secreto = env.META_APP_SECRET?.trim();
  if (!appId || !secreto) return c.json({ ok: false, mensaje: "Faltan el ID o la clave secreta de la app de Meta." });
  try {
    // Token de la app (id|secreto) en el encabezado, nunca en la dirección.
    const res = await http.fetch(graphUrl(`${appId}?fields=name`), {
      headers: { Authorization: `Bearer ${appId}|${secreto}` }, signal: AbortSignal.timeout(TIEMPO_MAXIMO_MS),
    });
    const data = (await res.json().catch(() => ({}))) as { name?: string; error?: { message?: string; code?: number; error_subcode?: number } };
    if (res.ok) return c.json({ ok: true, mensaje: `Meta reconoce la app${data.name ? ` «${String(data.name).slice(0, 80)}»` : ""}.` });
    // El motivo de Meta ayuda a saber si falla el ID, la clave o la app (nunca trae la clave). Se quita
    // cualquier cosa que parezca el token por si acaso.
    const motivo = String(data.error?.message ?? "").split(secreto).join("•••").split(appId).join(appId).slice(0, 200);
    const codigo = data.error?.code ? ` · código Meta ${data.error.code}${data.error.error_subcode ? `/${data.error.error_subcode}` : ""}` : "";
    return c.json({ ok: false, mensaje: `Meta rechazó el ID o la clave secreta (HTTP ${res.status}${codigo})${motivo ? `: ${motivo}` : "."}` });
  } catch {
    return c.json({ ok: false, mensaje: "No se pudo contactar a Meta." });
  }
});

integracionRoutes.post("/api/admin/integraciones/probar-correo", async (c) => {
  const env = await envEfectivo(crudo(c));
  if (!correoListo(env)) return c.json({ ok: false, mensaje: "Faltan la clave de Resend y el remitente." });
  try {
    await enviarCorreo(env, { para: c.var.user.email!, asunto: "Prueba de correo de DelyWa", html: plantillaCorreo("¡El correo funciona!", "<p>Si te llegó este mensaje, DelyWa ya puede mandar correos: recuperar contraseña, código de registro y avisos.</p>") });
    return c.json({ ok: true, mensaje: `Correo de prueba enviado a ${c.var.user.email}. Revisa tu bandeja (y la carpeta de spam).` });
  } catch (err) {
    return c.json({ ok: false, mensaje: err instanceof Error ? err.message : "No se pudo enviar." });
  }
});

integracionRoutes.post("/api/admin/integraciones/probar-turnstile", async (c) => {
  const body = await cuerpo(c);
  const env = await envEfectivo(crudo(c));
  const valores = env.__integraciones?.valores ?? {};
  if (!valores.turnstile_site_key || !valores.turnstile_secret_key) return c.json({ ok: false, mensaje: "Faltan las dos claves de Turnstile." });
  const ok = await verificarTurnstile(valores.turnstile_secret_key, body.token, c.req.header("cf-connecting-ip"));
  if (!ok) return c.json({ ok: false, mensaje: "Cloudflare no aceptó la prueba. Revisa que las claves sean del mismo widget y que delywa.com esté en su lista de dominios." });
  await guardar(getDb(c.env.DB), crudo(c), `${PREFIJO}turnstile_activo`, false, "true", CAMPOS.turnstile_activo.etiqueta);
  olvidarCache(c.env);
  return c.json({ ok: true, mensaje: "Turnstile funciona y quedó activo en el login." });
});

integracionRoutes.post("/api/admin/integraciones/desactivar-turnstile", async (c) => {
  await guardar(getDb(c.env.DB), crudo(c), `${PREFIJO}turnstile_activo`, false, null, CAMPOS.turnstile_activo.etiqueta);
  olvidarCache(c.env);
  return c.json({ ok: true });
});

// ---------- Llave de OpenAI propia de un negocio ----------

async function negocio(c: Context<AppEnv>) {
  const id = Number(c.req.param("id"));
  if (!Number.isInteger(id) || id <= 0) return null;
  const [fila] = await getDb(c.env.DB).select({ id: colmados.id }).from(colmados).where(eq(colmados.id, id));
  return fila?.id ?? null;
}

async function estadoNegocio(env: Env, id: number) {
  const datos = await leerIntegraciones(env);
  const propia = datos.openaiPorNegocio[id];
  const plataforma = (await envEfectivo(env)).OPENAI_API_KEY;
  return {
    llavePropia: Boolean(propia),
    vista: enmascarar(propia),
    ilegible: datos.ilegibles.includes(`openai_api_key@${id}`),
    usaLlaveDePlataforma: !propia && Boolean(plataforma),
  };
}

integracionRoutes.get("/api/admin/colmados/:id/ia", async (c) => {
  const id = await negocio(c);
  if (!id) return c.json({ error: "Negocio no encontrado" }, 404);
  return c.json(await estadoNegocio(crudo(c), id));
});

integracionRoutes.put("/api/admin/colmados/:id/ia", async (c) => {
  const id = await negocio(c);
  if (!id) return c.json({ error: "Negocio no encontrado" }, 404);
  const body = await cuerpo(c);
  const valor = typeof body.openaiApiKey === "string" ? body.openaiApiKey.trim() : null;
  if (body.openaiApiKey !== null && typeof body.openaiApiKey !== "string") return c.json({ error: "Valor no válido" }, 400);
  if (valor) {
    const error = validar("openai_api_key", valor);
    if (error) return c.json({ error: `Llave de OpenAI: ${error}` }, 400);
  }
  try {
    await guardar(getDb(c.env.DB), crudo(c), claveOpenAINegocio(id), true, valor || null, "Llave de OpenAI propia del negocio");
  } catch (err) {
    if (err instanceof SinClaveMaestra) return c.json({ error: err.message }, 503);
    throw err;
  }
  olvidarCache(c.env);
  return c.json(await estadoNegocio(crudo(c), id));
});

integracionRoutes.post("/api/admin/colmados/:id/ia/probar", async (c) => {
  const id = await negocio(c);
  if (!id) return c.json({ error: "Negocio no encontrado" }, 404);
  const env = await envEfectivo(crudo(c));
  const llave = env.__integraciones?.openaiPorNegocio[id] ?? env.OPENAI_API_KEY;
  return c.json(await probarOpenAI(llave, env.AI_GATEWAY_URL));
});

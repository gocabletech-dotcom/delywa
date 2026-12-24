import { buzonRoutes } from "./routes/buzon";
import { vozRoutes } from "./routes/voz";
import { limpiarPapelera, recibirCorreo } from "./lib/buzon";
import { Hono } from "hono";
import { erroresWebRoutes } from "./routes/errores-web";
import { primerDiaRoutes } from "./routes/primer-dia";
import { cifrarSecretosPendientes } from "./lib/secretos";
import { sql } from "drizzle-orm";
import type { AppEnv, Env } from "./env";
import { getDb } from "./db";
import { deleteExpiredSessions, sessionMiddleware } from "./lib/session";
import { borrarAudiosViejos, borrarComprobantesHuerfanos, enviarRecordatoriosComprobante } from "./lib/cron";
import { authRoutes } from "./routes/auth";
import { userRoutes } from "./routes/users";
import { negocioRoutes } from "./routes/negocios";
import { catalogoRoutes } from "./routes/catalogos";
import { menuRoutes } from "./routes/menu";
import { pedidoRoutes } from "./routes/pedidos";
import { clienteRoutes } from "./routes/clientes";
import { menuGraficoRoutes } from "./routes/menu-grafico";
import { deliveryRoutes } from "./routes/deliveries";
import { portalRepartidorRoutes } from "./routes/portal-repartidor";
import { empleadoRoutes } from "./routes/empleados";
import { conversacionRoutes } from "./routes/conversaciones";
import { plataformaRoutes } from "./routes/plataforma";
import { limpiarSubidasPendientes, uploadRoutes } from "./routes/uploads";
import { whatsappRoutes } from "./routes/whatsapp";
import { chatWebRoutes } from "./routes/chat-web";
import { generadorRoutes } from "./routes/generadores";
import { integracionRoutes } from "./routes/integraciones";
import { registroRoutes } from "./routes/registro";
import { privacidadRoutes } from "./routes/privacidad";
import { jergaAprendidaRoutes } from "./routes/jerga-aprendida";
import { chatColmadoRoutes } from "./routes/chat-colmado";
import { seguridadRoutes } from "./routes/seguridad";
import { facturacionElectronicaRoutes } from "./routes/facturacion-electronica";
import { conocimientoRoutes } from "./routes/conocimiento";
import { saludRoutes } from "./routes/salud";
import { puestaEnMarchaRoutes } from "./routes/puesta-en-marcha";
import { fiscalRoutes } from "./routes/fiscal";
import { mostradorRoutes } from "./routes/mostrador";
import { fiadoRoutes } from "./routes/fiado";
import { pushRoutes } from "./routes/push";
import { comprasRoutes } from "./routes/compras";
import { planPagoRoutes } from "./routes/plan-pago";
import { ingresosRoutes } from "./routes/ingresos";
import { avisarAlRepartidor, repartirOfertas } from "./lib/push";
import { cerrarPeriodosVencidos } from "./lib/ganancias-delivery";
import { avisarPorVencerSinTarjeta, revisarPlanes } from "./lib/estado-plan";
import { getColmado, getColmadoTimezone } from "./storage/colmados";
import { enlaceChat } from "@shared/subdominio";
import { urlPublica } from "./lib/mensajeria";
import { asistenteRoutes } from "./routes/asistente";
import { borrarRespaldosViejos, iniciarRespaldo, pasoRespaldo } from "./lib/respaldo";
import { avisosFinDePrueba } from "./lib/avisos";
import { olvidarEquiposViejos } from "./lib/cuenta";
import { avisarCambios, tiempoRealRoutes } from "./routes/tiempo-real";
import { envEfectivo } from "./lib/integraciones";
import { redireccionCanonica, servirPagina } from "./lib/paginas";
import { bitacoraCambios, cabecerasSeguridad, limpiarSeguridad, mismoOrigen, registrarError } from "./lib/seguridad";
import { procesarAviso, webhookRoutes, type AvisoWebhook } from "./routes/webhooks";

export { SalaNegocio } from "./sala-negocio";

export const app = new Hono<AppEnv>();

app.onError((err, c) => {
  // Solo método, ruta y error: nunca el cuerpo de la respuesta ni datos de clientes.
  const ref = crypto.randomUUID().slice(0, 8);
  const ruta = new URL(c.req.url).pathname;
  console.error(`[error] ref ${ref} ${c.req.method} ${ruta}:`, err);
  const tarea = registrarError(c.env, { ref, metodo: c.req.method, ruta, error: err });
  try { c.executionCtx.waitUntil(tarea); } catch { /* pruebas */ }
  return c.json({ message: "Error interno del servidor", ref }, 500);
});

app.use("*", cabecerasSeguridad);

// No dice nada de la base: solo que el servicio responde.
app.get("/api/health", (c) => c.json({ ok: true, servicio: "delywa" }));

// Llaves configuradas en el panel de plataforma: se aplican encima de los secretos de Cloudflare.
app.use("/api/*", async (c, next) => {
  c.env = await envEfectivo(c.env);
  await next();
});
app.use("/api/*", mismoOrigen);
app.use("/api/*", sessionMiddleware);
app.use("/api/*", avisarCambios);
app.use("/api/*", bitacoraCambios);
app.route("/", erroresWebRoutes);
app.route("/", primerDiaRoutes);
app.route("/", authRoutes);
app.route("/", userRoutes);
app.route("/", negocioRoutes);
app.route("/", catalogoRoutes);
app.route("/", menuRoutes);
app.route("/", pedidoRoutes);
app.route("/", clienteRoutes);
app.route("/", menuGraficoRoutes);
app.route("/", deliveryRoutes);
app.route("/", portalRepartidorRoutes);
app.route("/", empleadoRoutes);
app.route("/", conversacionRoutes);
app.route("/", plataformaRoutes);
app.route("/", uploadRoutes);
app.route("/", whatsappRoutes);
app.route("/", chatWebRoutes);
app.route("/", webhookRoutes);
app.route("/", generadorRoutes);
app.route("/", integracionRoutes);
app.route("/", registroRoutes);
app.route("/", privacidadRoutes);
app.route("/", jergaAprendidaRoutes);
app.route("/", chatColmadoRoutes);
app.route("/", seguridadRoutes);
app.route("/", facturacionElectronicaRoutes);
app.route("/", conocimientoRoutes);
app.route("/", saludRoutes);
app.route("/", puestaEnMarchaRoutes);
app.route("/", fiscalRoutes);
app.route("/", buzonRoutes);
app.route("/", vozRoutes);
app.route("/", mostradorRoutes);
app.route("/", fiadoRoutes);
app.route("/", pushRoutes);
app.route("/", comprasRoutes);
app.route("/", planPagoRoutes);
app.route("/", ingresosRoutes);
app.route("/", asistenteRoutes);
app.route("/", tiempoRealRoutes);

// Cualquier otra dirección de la API no existe.
app.all("/api/*", (c) => c.json({ message: "No existe esa dirección de la API" }, 501));

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext) {
    // Una sola dirección: https://delywa.com (301 desde http y desde www).
    const redir = redireccionCanonica(req);
    if (redir) return redir;
    const { pathname } = new URL(req.url);
    if (/^\/(api|uploads|compartir)(\/|$)/.test(pathname)) return app.fetch(req, env, ctx);
    // Páginas y archivos públicos: con su título, descripción y canónica; lo que no existe, 404.
    return servirPagina(req, env);
  },
  async scheduled(_event: ScheduledController, envBase: Env, ctx: ExecutionContext) {
    const env = await envEfectivo(envBase);
    ctx.waitUntil(deleteExpiredSessions(env.DB));
    ctx.waitUntil(enviarRecordatoriosComprobante(env));
    ctx.waitUntil(limpiarSubidasPendientes(env));
    // Tokens de WhatsApp guardados antes de v2.41.0: se cifran solos en la primera vuelta.
    ctx.waitUntil(cifrarSecretosPendientes(env).catch((err) => console.error("[cron] No se pudieron cifrar los tokens:", err instanceof Error ? err.message : err)));
    // Tareas diarias (hora UTC; el cron corre cada 5 minutos).
    const ahora = new Date(_event.scheduledTime || Date.now());
    const hora = ahora.getUTCHours(), primeraVuelta = ahora.getUTCMinutes() < 5;
    ctx.waitUntil((async () => {
      // 09:00 UTC (5:00 a.m. en RD): empieza el respaldo del día; cada vuelta copia una parte.
      if (hora === 9 && primeraVuelta) await iniciarRespaldo(env);
      await pasoRespaldo(env);
      // Avisos de ofertas a los clientes, de a 40 por vuelta.
      await repartirOfertas(env, getDb(env.DB), (c) => enlaceChat(c.slug, urlPublica(env)));
      if (hora === 3 && primeraVuelta) { await limpiarPapelera(env).catch((e) => console.error("[buzon] papelera", e instanceof Error ? e.message : e)); await borrarComprobantesHuerfanos(env); await borrarAudiosViejos(env); await limpiarSeguridad(env); await borrarRespaldosViejos(env); await olvidarEquiposViejos(getDb(env.DB)); }
      // Cada hora: deja pendiente el pago del período que terminó de cada repartidor (una sola vez).
      if (primeraVuelta) {
        const db = getDb(env.DB);
        const zonas = new Map<number, string>();
        await cerrarPeriodosVencidos(db, async (id) => {
          if (!zonas.has(id)) { const col = await getColmado(db, id); zonas.set(id, col ? await getColmadoTimezone(db, col) : "America/Santo_Domingo"); }
          return zonas.get(id)!;
        }, new Date(), async (d, monto, pagoId) => {
          const col = await getColmado(db, d.colmadoId);
          return avisarAlRepartidor(env, db, d.id, { titulo: "🧾 Tu pago está listo", texto: `Cerró tu período: RD$${monto.toLocaleString("es-DO")}. El colmado te lo paga pronto.`, url: `/repartidor/${col?.slug ?? ""}`, etiqueta: `pago-${pagoId}` });
        });
      }
      // Cada hora: estado del plan de cada negocio (gracia de 3 días y modo limitado).
      if (primeraVuelta) {
        await revisarPlanes(env, getDb(env.DB));
        await avisarPorVencerSinTarjeta(env, getDb(env.DB)).catch((e) => console.error("[planes] por vencer", e instanceof Error ? e.message : e));
      }
      // 14:00 UTC (10:00 a.m. en RD): aviso de fin de prueba gratis.
      if (hora === 14 && primeraVuelta) await avisosFinDePrueba(env);
    })().catch((err) => console.error("[cron] Tarea diaria falló:", err instanceof Error ? err.message : err)));
  },
  /** Correos que llegan por Cloudflare Email Routing («Send to a Worker») al buzón de la plataforma. */
  async email(message: ForwardableEmailMessage, envBase: Env) {
    const env = await envEfectivo(envBase);
    await recibirCorreo(env, { to: message.to, from: message.from, raw: message.raw, setReject: (m) => message.setReject(m), forward: (a) => message.forward(a) });
  },
  /** Cola de avisos de WhatsApp: cada mensaje del cliente lo atiende el bot aquí, sin hacer esperar a Meta. */
  async queue(batch: MessageBatch<unknown>, envBase: Env) {
    const env = await envEfectivo(envBase);
    for (const mensaje of batch.messages) {
      try {
        await procesarAviso(env, mensaje.body as AvisoWebhook);
      } catch (err) {
        console.error("[cola] Error al atender un aviso de WhatsApp:", err instanceof Error ? err.message : err);
      }
      // Siempre se confirma: cada mensaje ya quedó marcado como recibido y reintentarlo lo duplicaría.
      mensaje.ack();
    }
  },
} satisfies ExportedHandler<Env>;

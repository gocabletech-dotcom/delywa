// @vitest-environment node
// Fase 2: el bot por pasos del chat web atiende WhatsApp. D1 local en memoria, WhatsApp simulado,
// sin OpenAI: si el bot llamara a OpenAI la prueba falla. Nunca se toca la base real.
import { flowJsonPedido, VERSION_FORMULARIO } from "../bot/formulario";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { colmados, metodosPago, pedidos, whatsappBotSesiones, whatsappConversaciones, whatsappMensajes } from "@shared/schema";
import { createTestApp } from "./helpers";
import { ia } from "../chat/adaptador";
import { http } from "../lib/whatsapp";
import { pausas } from "../routes/webhooks";

let t: Awaited<ReturnType<typeof createTestApp>>;
let negocio: any;
let salientes: Array<{ url: string; body: any }> = [];
/** Respuesta de Meta para el próximo envío (para simular rechazos). */
let respuestasMeta: Array<{ status: number; body: unknown }> = [];
let idsMeta = 0;
const fetchOriginal = http.fetch;
const crearOriginal = ia.crear;
const pausaOriginal = { ...pausas };

async function firmar(cuerpo: string) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode("secreto-app"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return "sha256=" + [...new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(cuerpo)))].map((b) => b.toString(16).padStart(2, "0")).join("");
}
let n = 0;
function aviso(mensaje: Record<string, unknown>, from: string) {
  return JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: {
    metadata: { phone_number_id: "PN-PASOS" }, contacts: [{ profile: { name: "Ana" } }], messages: [{ id: `wamid.p${++n}`, from, ...mensaje }],
  } }] }] });
}
const texto = (body: string) => ({ type: "text", text: { body } });
const boton = (title: string) => ({ type: "interactive", interactive: { type: "button_reply", button_reply: { id: "op_0", title } } });
async function recibir(mensaje: Record<string, unknown>, from: string) {
  const cuerpo = aviso(mensaje, from);
  const r = await t.client().raw("POST", "/api/webhook/whatsapp", cuerpo, { "Content-Type": "application/json", "x-hub-signature-256": await firmar(cuerpo) });
  expect(r.status).toBe(200);
}
/** Lo que se le envió al cliente: texto, cuerpo de botones o de «pedir ubicación». */
const enviados = () => salientes.map((s) => s.body?.text?.body ?? s.body?.interactive?.body?.text ?? "");
const todo = () => enviados().join("\n---\n");

beforeAll(async () => {
  t = await createTestApp();
  delete t.env.COLA_WEBHOOKS;
  delete (t.env as any).OPENAI_API_KEY;
  t.env.META_APP_SECRET = "secreto-app";
  pausas.sinCola = [0, 0];
  pausas.enCola = [0, 0];
  [negocio] = await t.db.insert(colmados).values({
    nombre: "Colmado Pasos", slug: "colmado-pasos", whatsappNumero: "18093330009", direccion: "Calle 1", horaApertura: "00:00", horaCierre: "23:59",
    planId: 1, costoDelivery: "50", whatsappPhoneNumberId: "PN-PASOS", whatsappAccessToken: "token-pasos", tecnologiasHabilitadas: { meta: true },
  }).returning();
  await t.db.insert(metodosPago).values({ colmadoId: negocio.id, efectivo: true, transferencia: true, tarjeta: false,
    bancos: [{ nombre: "Banreservas", numeroCuenta: "9600123456", tipoCuenta: "Ahorros" }] });
  // Si el bot por pasos llamara a OpenAI, la prueba lo nota.
  ia.crear = () => { throw new Error("No debe usar OpenAI"); };
  http.fetch = async (url, init) => {
    salientes.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null });
    const r = String(url).includes("/flows")
      ? { status: 200, body: { id: "FLOW-PRUEBA", success: true, validation_errors: [] } }
      : respuestasMeta.shift() ?? { status: 200, body: { messages: [{ id: `wamid.out${++idsMeta}` }] } };
    return new Response(JSON.stringify(r.body), { status: r.status, headers: { "Content-Type": "application/json" } });
  };
}, 60_000);
afterAll(async () => { http.fetch = fetchOriginal; ia.crear = crearOriginal; Object.assign(pausas, pausaOriginal); await t?.dispose(); });
beforeEach(() => { salientes = []; });

describe("WhatsApp con el bot por pasos (sin OpenAI)", () => {
  it("toma el pedido completo: anota, pide ubicación con el botón nativo, cobro con botones y crea el pedido", async () => {
    const tel = "18095550301";
    await recibir(texto("hola, mándame 2 libras de arroz y un aceite"), tel);
    expect(todo()).toMatch(/arroz/i);
    expect(todo()).toMatch(/aceite/i);

    salientes = [];
    await recibir(texto("eso es todo"), tel);
    const pideUbicacion = salientes.find((s) => s.body?.interactive?.type === "location_request_message");
    expect(pideUbicacion, todo()).toBeTruthy();

    salientes = [];
    await recibir({ type: "location", location: { latitude: 18.47, longitude: -69.9 } }, tel);
    const pago = salientes.find((s) => s.body?.interactive?.type === "button");
    expect(pago, todo()).toBeTruthy();
    // «Recibí tu ubicación» y «¿Cómo vas a pagar?» van en un solo mensaje (cada mensaje lo cobra Meta).
    expect(salientes).toHaveLength(1);
    expect(pago!.body.interactive.body.text).toMatch(/ubicación[\s\S]*pagar/i);
    expect(pago!.body.interactive.action.buttons.map((b: any) => b.reply.title).join(" ")).toMatch(/Transferencia/);

    salientes = [];
    await recibir(boton("🏦 Transferencia"), tel);
    const [pedido] = await t.db.select().from(pedidos).where(eq(pedidos.clienteWhatsapp, tel));
    expect(pedido, todo()).toBeTruthy();
    expect(pedido).toMatchObject({ colmadoId: negocio.id, metodoPago: "transferencia", estado: "pendiente_confirmacion" });
    expect(pedido.notas).toContain("WhatsApp");
    // Política de Meta: el banco sí, el número de cuenta no.
    expect(todo()).toContain("Banreservas");
    expect(todo()).not.toContain("9600123456");

    // En el panel queda lo que escribió y lo que se le envió.
    const [conv] = await t.db.select().from(whatsappConversaciones).where(eq(whatsappConversaciones.clienteWhatsapp, tel));
    const mensajes = await t.db.select().from(whatsappMensajes).where(eq(whatsappMensajes.conversacionId, conv.id));
    expect(mensajes.filter((m) => m.rol === "user").map((m) => m.contenido)).toContain("eso es todo");
    expect(mensajes.some((m) => m.rol === "assistant" && m.contenido.includes("9600123456"))).toBe(false);
  });

  it("alcohol: no se anota y manda al chat web, igual que antes", async () => {
    await recibir(texto("dame 2 cervezas"), "18095550302");
    expect(todo()).toContain("/pedir/colmado-pasos");
    const [conv] = await t.db.select().from(whatsappConversaciones).where(eq(whatsappConversaciones.clienteWhatsapp, "18095550302"));
    const [s] = await t.db.select().from(whatsappBotSesiones).where(eq(whatsappBotSesiones.conversacionId, conv.id));
    expect(((s?.datos as any)?.productosCapturados ?? []).length).toBe(0);
  });

  it("si la jerga se lee como alcohol («una fría»), no se anota ni se nombra", async () => {
    await recibir(texto("dame una fria bien fria y un pan"), "18095550304");
    expect(todo()).not.toMatch(/cerveza|presidente/i);
  });

  it("los avisos del pedido siguen saliendo por WhatsApp (no se crea una sesión del chat web)", async () => {
    const filas = await t.db.select().from(whatsappBotSesiones);
    expect(filas.length).toBeGreaterThan(0);
    const { chatWebSesiones } = await import("@shared/schema");
    expect(await t.db.select().from(chatWebSesiones)).toHaveLength(0);
  });

  it("por WhatsApp el bot no dice el precio del delivery", async () => {
    await recibir(texto("ustedes hacen delivery?"), "18095550305");
    expect(todo()).toMatch(/domicilio/i);
    expect(todo()).not.toMatch(/RD\$|\$\s?\d/);
  });

  it("«STOP»: se respeta, el panel no deja escribirle y se quita cuando vuelve a escribir", async () => {
    const tel = "18095550306";
    await recibir(texto("hola"), tel);
    salientes = [];
    await recibir(texto("STOP"), tel);
    expect(enviados()).toEqual(["✅ Listo, no te enviaremos más mensajes. Si quieres pedir otra vez, solo escríbenos aquí."]);
    let [conv] = await t.db.select().from(whatsappConversaciones).where(eq(whatsappConversaciones.clienteWhatsapp, tel));
    expect(conv.noContactar).toBe(true);

    const { createUser } = await import("../storage/users");
    const d = await createUser(t.db, { idPrefix: "owner", email: "stop@delywa.test", password: "dueno1234", firstName: "Sara", role: "colmado_owner", colmadoId: negocio.id });
    const antes = negocio.ownerUserId;
    await t.db.update(colmados).set({ ownerUserId: d.id }).where(eq(colmados.id, negocio.id));
    const panel = t.client();
    expect((await panel.request("POST", "/api/auth/login", { username: "stop@delywa.test", password: "dueno1234" })).status).toBe(200);
    const r = await panel.request("POST", `/api/conversaciones/${conv.id}/send`, { message: "Hola, ¿todo bien?" });
    expect(r.status).toBe(400);
    expect(r.json.policyViolation).toBe("opt_out");
    await t.db.update(colmados).set({ ownerUserId: antes ?? null }).where(eq(colmados.id, negocio.id));

    await recibir(texto("buenas, quiero un pan"), tel);
    [conv] = await t.db.select().from(whatsappConversaciones).where(eq(whatsappConversaciones.clienteWhatsapp, tel));
    expect(conv.noContactar).toBe(false);
  });

  it("si Meta rechaza el envío, en Chats queda «no le llegó» con el motivo; si falla de su lado, se reintenta", async () => {
    const tel = "18095550307";
    respuestasMeta = [{ status: 400, body: { error: { message: "(#131030) Recipient phone number not in allowed list", code: 131030 } } }];
    await recibir(texto("hola"), tel);
    const [conv] = await t.db.select().from(whatsappConversaciones).where(eq(whatsappConversaciones.clienteWhatsapp, tel));
    let [m] = (await t.db.select().from(whatsappMensajes).where(eq(whatsappMensajes.conversacionId, conv.id))).filter((x) => x.rol === "assistant");
    expect(m).toMatchObject({ estadoEnvio: "fallido" });
    expect(m.errorEnvio).toContain("131030");

    salientes = [];
    respuestasMeta = [{ status: 500, body: { error: { message: "Service temporarily unavailable", code: 2 } } }];
    await recibir(texto("2 panes"), tel);
    expect(salientes.length).toBeGreaterThanOrEqual(2); // el primero falló y se reintentó
    const ultimos = (await t.db.select().from(whatsappMensajes).where(eq(whatsappMensajes.conversacionId, conv.id))).filter((x) => x.rol === "assistant");
    m = ultimos[ultimos.length - 1];
    expect(m).toMatchObject({ estadoEnvio: "enviado" });
    expect(m.metaId).toMatch(/^wamid\.out/);

    // Meta avisa después que no lo pudo entregar: queda en el mensaje.
    const aviso = JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ field: "messages", value: {
      metadata: { phone_number_id: "PN-PASOS" }, statuses: [{ id: m.metaId, status: "failed", errors: [{ code: 131049, title: "Not delivered" }] }],
    } }] }] });
    const r = await t.client().raw("POST", "/api/webhook/whatsapp", aviso, { "Content-Type": "application/json", "x-hub-signature-256": await firmar(aviso) });
    expect(r.status).toBe(200);
    const [despues] = await t.db.select().from(whatsappMensajes).where(eq(whatsappMensajes.id, m.id));
    expect(despues).toMatchObject({ estadoEnvio: "fallido" });
    expect(despues.errorEnvio).toContain("131049");
  });

  it("una conversación quieta por días: el primer mensaje nuevo sí se contesta", async () => {
    const tel = "18095550308";
    await recibir(texto("hola"), tel);
    const [conv] = await t.db.select().from(whatsappConversaciones).where(eq(whatsappConversaciones.clienteWhatsapp, tel));
    await t.db.update(whatsappConversaciones).set({ ultimoMensaje: new Date(Date.now() - 5 * 86_400_000) }).where(eq(whatsappConversaciones.id, conv.id));
    await t.db.update(whatsappBotSesiones).set({ fechaUltimaActividad: new Date(Date.now() - 5 * 86_400_000) }).where(eq(whatsappBotSesiones.conversacionId, conv.id));
    salientes = [];
    await recibir(texto("Hola"), tel);
    expect(salientes.length, "el bot no contestó").toBeGreaterThan(0);
    expect(todo()).toMatch(/👋/);
  });

  it("«Hello» a mitad de la conversación es un saludo, no un «no te entendí»", async () => {
    const tel = "18095550309";
    await recibir(texto("hola"), tel);
    salientes = [];
    await recibir(texto("Hello"), tel);
    expect(todo()).toMatch(/Hola de nuevo/);
    expect(todo()).not.toMatch(/no te entendí/);
  });

  it("el panel muestra los mensajes de WhatsApp del mes, su costo, y el aviso «en camino» se puede apagar", async () => {
    const { createUser } = await import("../storage/users");
    const d = await createUser(t.db, { idPrefix: "owner", email: "uso@delywa.test", password: "dueno1234", firstName: "Uma", role: "colmado_owner", colmadoId: negocio.id });
    await t.db.update(colmados).set({ ownerUserId: d.id }).where(eq(colmados.id, negocio.id));
    const panel = t.client();
    expect((await panel.request("POST", "/api/auth/login", { username: "uso@delywa.test", password: "dueno1234" })).status).toBe(200);
    const uso = (await panel.request("GET", `/api/colmados/${negocio.id}/whatsapp-uso`)).json;
    expect(uso.enviados).toBeGreaterThan(5);
    expect(uso.costoUsd).toBe(0); // dentro de las 1,000 gratis del mes
    expect(uso.gratisRestantes).toBe(1000 - uso.enviados);
    expect(uso.avisoEnCamino).toBe(true);
    expect((await panel.request("PUT", `/api/colmados/${negocio.id}/whatsapp-avisos`, { enCamino: false })).json).toEqual({ avisoEnCamino: false });
    const { avisoPorWhatsApp } = await import("../lib/pedido-servicio");
    const [actual] = await t.db.select().from(colmados).where(eq(colmados.id, negocio.id));
    expect(avisoPorWhatsApp(actual, "en_camino")).toBe(false);
    expect(avisoPorWhatsApp(actual, "entregado")).toBe(false);
    expect(avisoPorWhatsApp(actual, "cancelado")).toBe(true);
  });

  describe("formulario de pedido (WhatsApp Flows)", () => {
    const nfm = (datos: Record<string, unknown>) => ({ type: "interactive", interactive: { type: "nfm_reply", nfm_reply: { name: "flow", body: "Sent", response_json: JSON.stringify({ flow_token: "ped-x", ...datos }) } } });
    const pedidosDe = (tel: string) => t.db.select().from(pedidos).where(eq(pedidos.clienteWhatsapp, tel));

    it("el dueño crea el formulario y queda encendido", async () => {
      const { createUser } = await import("../storage/users");
      const d = await createUser(t.db, { idPrefix: "owner", email: "form@delywa.test", password: "dueno1234", firstName: "Fela", role: "colmado_owner", colmadoId: negocio.id });
      await t.db.update(colmados).set({ ownerUserId: d.id, tecnologiasHabilitadas: { meta: true, wabaId: "WABA-PRUEBA" } }).where(eq(colmados.id, negocio.id));
      const panel = t.client();
      expect((await panel.request("POST", "/api/auth/login", { username: "form@delywa.test", password: "dueno1234" })).status).toBe(200);
      salientes = [];
      const r = await panel.request("POST", `/api/colmados/${negocio.id}/formulario-whatsapp`, {});
      expect(r.json).toMatchObject({ flowId: "FLOW-PRUEBA", activo: true });
      expect(salientes[0].url).toContain("WABA-PRUEBA/flows");
      expect(JSON.parse(salientes[0].body.flow_json).screens[0].id).toBe("PEDIDO");
      salientes = [];
    });

    it("«hola» se contesta con el formulario (1 mensaje); si escribe enseguida, sigue el bot por pasos", async () => {
      const tel = "18095550401";
      await recibir(texto("hola"), tel);
      expect(salientes).toHaveLength(1);
      const f = salientes[0].body.interactive;
      expect(f.type).toBe("flow");
      expect(f.action.parameters).toMatchObject({ flow_id: "FLOW-PRUEBA", flow_cta: "Hacer pedido" });
      expect(f.action.parameters.flow_action_payload.data.productos_inicial).toBe("");
      salientes = [];
      await recibir(texto("tienen delivery?"), tel);
      expect(salientes.some((x) => x.body?.interactive?.type === "flow")).toBe(false);
    });

    it("si ya escribe el pedido, el formulario llega con eso puesto", async () => {
      await recibir(texto("2 libras de arroz y un aceite"), "18095550402");
      expect(salientes[0].body.interactive.action.parameters.flow_action_payload.data.productos_inicial).toBe("2 libras de arroz y un aceite");
    });

    it("al enviar el formulario se crea el pedido sin mandarle más mensajes", async () => {
      const tel = "18095550403";
      await recibir(texto("hola"), tel);
      salientes = [];
      await recibir(nfm({ productos: "2 libras de arroz, 1 aceite", entrega: "otra", direccion: "Calle 5 #10, Los Mina, frente al parque", pago: "efectivo", monto: "1000" }), tel);
      expect(salientes, todo()).toHaveLength(0);
      const [pedido] = await pedidosDe(tel);
      expect(pedido).toMatchObject({ metodoPago: "efectivo", estado: "pendiente_confirmacion" });
      expect(pedido.clienteUbicacion).toContain("Los Mina");
      expect(Number(pedido.montoPago)).toBe(1000);
      expect(pedido.notas).toContain("formulario");
      expect(JSON.parse(pedido.productos).map((p: any) => p.nombre).join(" ")).toMatch(/Arroz/i);
    });

    it("alcohol en el formulario: se quita, se le manda al chat web y el resto sigue", async () => {
      const tel = "18095550404";
      await recibir(nfm({ productos: "1 pan\n2 cervezas", entrega: "otra", direccion: "Calle 8, Villa Duarte", pago: "tarjeta" }), tel);
      expect(todo()).toContain("/pedir/colmado-pasos");
      const [pedido] = await pedidosDe(tel);
      expect(pedido.productos).not.toMatch(/cerveza/i);
    });

    it("«a mi casa» sin casa guardada: pide la ubicación y con ella crea el pedido", async () => {
      const tel = "18095550405";
      await recibir(nfm({ productos: "1 funda de pan", entrega: "casa", direccion: "", pago: "efectivo" }), tel);
      expect(salientes.find((x) => x.body?.interactive?.type === "location_request_message"), todo()).toBeTruthy();
      expect(await pedidosDe(tel)).toHaveLength(0);
      salientes = [];
      await recibir({ type: "location", location: { latitude: 18.48, longitude: -69.88 } }, tel);
      const [pedido] = await pedidosDe(tel);
      expect(pedido, todo()).toMatchObject({ metodoPago: "efectivo" });
    });

    it("un formulario de versión vieja se vuelve a crear solo en Meta y se manda el nuevo", async () => {
      const tel = "18095550408";
      await t.db.update(colmados).set({ tecnologiasHabilitadas: { meta: true, wabaId: "WABA-PRUEBA", flowPedidoId: "FLOW-VIEJO", formularioPedido: true } }).where(eq(colmados.id, negocio.id));
      salientes = [];
      await recibir(texto("hola"), tel);
      const flow = salientes.find((x) => x.body?.interactive?.type === "flow");
      expect(flow?.body.interactive.action.parameters.flow_id).toBe("FLOW-PRUEBA");
      const [n] = await t.db.select().from(colmados).where(eq(colmados.id, negocio.id));
      expect((n.tecnologiasHabilitadas as any).flowPedidoVersion).toBe(VERSION_FORMULARIO);
    });

    it("el formulario: etiquetas cortas (Meta corta a 20 letras), dirección y devuelta solo cuando hacen falta", () => {
      const txt = JSON.stringify(flowJsonPedido());
      expect(txt).toContain("${form.pago} == 'efectivo'");
      expect(txt).toContain("${form.entrega} == 'otra'");
      const etiquetas = [...txt.matchAll(/"type":"Text(?:Input|Area)","name":"\w+","label":"([^"]+)"/g)].map((m) => m[1]);
      expect(etiquetas.length).toBe(3);
      for (const e of etiquetas) expect(e.length).toBeLessThanOrEqual(20);
    });

    it("después de un pedido entregado, «Buenas noches» manda el formulario", async () => {
      const tel = "18095550407";
      await t.db.update(colmados).set({ tecnologiasHabilitadas: { meta: true, wabaId: "WABA-PRUEBA", flowPedidoId: "FLOW-PRUEBA", formularioPedido: true, avisoEnCamino: false } }).where(eq(colmados.id, negocio.id));
      await recibir(nfm({ productos: "1 pan", entrega: "otra", direccion: "Calle 1, Ensanche Ozama", pago: "efectivo" }), tel);
      const [pedido] = await pedidosDe(tel);
      await t.db.update(pedidos).set({ estado: "entregado" }).where(eq(pedidos.id, pedido.id));
      salientes = [];
      await recibir(texto("Buenas noches"), tel);
      expect(salientes.some((x) => x.body?.interactive?.type === "flow")).toBe(true);
    });

    it("se puede apagar: entonces contesta el bot por pasos", async () => {
      await t.db.update(colmados).set({ tecnologiasHabilitadas: { meta: true, wabaId: "WABA-PRUEBA", flowPedidoId: "FLOW-PRUEBA", formularioPedido: false } }).where(eq(colmados.id, negocio.id));
      await recibir(texto("hola"), "18095550406");
      expect(salientes.some((x) => x.body?.interactive?.type === "flow")).toBe(false);
      await t.db.update(colmados).set({ tecnologiasHabilitadas: { meta: true } }).where(eq(colmados.id, negocio.id));
    });
  });

  it("el dueño elige el bot; «Con OpenAI» pide la llave primero", async () => {
    const { createUser } = await import("../storage/users");
    const dueno = await createUser(t.db, { idPrefix: "owner", email: "dueno-pasos@delywa.test", password: "dueno1234", firstName: "Dora", role: "colmado_owner", colmadoId: negocio.id });
    await t.db.update(colmados).set({ ownerUserId: dueno.id }).where(eq(colmados.id, negocio.id));
    const admin = t.client();
    expect((await admin.request("POST", "/api/auth/login", { username: "dueno-pasos@delywa.test", password: "dueno1234" })).status).toBe(200);
    const lectura = await admin.request("GET", `/api/colmados/${negocio.id}/bot-whatsapp`);
    expect(lectura.json).toMatchObject({ modo: "pasos", hayOpenAI: false });
    expect((await admin.request("PUT", `/api/colmados/${negocio.id}/bot-whatsapp`, { modo: "openai" })).status).toBe(400);
    expect((await admin.request("PUT", `/api/colmados/${negocio.id}/bot-whatsapp`, { modo: "pasos" })).json).toMatchObject({ modo: "pasos", elegido: "pasos" });
  });
});

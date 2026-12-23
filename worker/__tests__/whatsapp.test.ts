// @vitest-environment node
// Pruebas con D1 local en memoria, datos inventados y servicios simulados:
// ninguna petición sale a Meta, y nunca se toca la base real.
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { colmados, solicitudesEliminacion, whatsappConversaciones, whatsappMensajes } from "@shared/schema";
import { createTestApp } from "./helpers";
import { createUser, setUserSucursalIds } from "../storage/users";
import { addMensaje } from "../storage/conversaciones";
import { getColmado } from "../storage/colmados";
import { enviarWhatsApp, whatsappDisponible } from "../lib/mensajeria";
import { graphUrl, http } from "../lib/whatsapp";

let t: Awaited<ReturnType<typeof createTestApp>>;
type Client = ReturnType<Awaited<ReturnType<typeof createTestApp>>["client"]>;
let dueno: Client, operador: Client, ajeno: Client, anon: Client;
let negocio: any, otro: any;

const original = http.fetch;
type Llamada = { url: string; init?: RequestInit };
let llamadas: Llamada[] = [];
/** Simula los servicios externos: cada respuesta se elige por un trozo de la dirección. */
function simular(respuestas: Record<string, { status?: number; body?: unknown }>) {
  llamadas = [];
  http.fetch = async (url, init) => {
    llamadas.push({ url, init });
    const clave = Object.keys(respuestas).find((k) => url.includes(k));
    const r = clave ? respuestas[clave] : { status: 404, body: {} };
    return new Response(JSON.stringify(r.body ?? {}), { status: r.status ?? 200, headers: { "Content-Type": "application/json" } });
  };
}
afterEach(() => { http.fetch = original; });

async function login(email: string, password: string) {
  const c = t.client();
  expect((await c.request("POST", "/api/auth/login", { username: email, password })).status).toBe(200);
  return c;
}
const negocioActual = async () => (await getColmado(t.db, negocio.id))!;

beforeAll(async () => {
  t = await createTestApp();
  t.env.META_APP_ID = "app-prueba";
  t.env.META_APP_SECRET = "secreto-de-prueba";
  t.env.META_CONFIG_ID = "config-prueba";
  t.env.WHATSAPP_VERIFY_TOKEN = "token-verificacion-prueba";
  [negocio] = await t.db.insert(colmados).values({ nombre: "Negocio", slug: "negocio-wa", whatsappNumero: "18092220001", direccion: "A", planId: 1 }).returning();
  [otro] = await t.db.insert(colmados).values({ nombre: "Otro", slug: "otro-wa", whatsappNumero: "18092220002", direccion: "B", planId: 1 }).returning();
  const d = await createUser(t.db, { idPrefix: "owner", email: "dueno@delywa.test", password: "dueno1234", firstName: "Dora", role: "colmado_owner", colmadoId: negocio.id });
  await t.db.update(colmados).set({ ownerUserId: d.id }).where(eq(colmados.id, negocio.id));
  const op = await createUser(t.db, { idPrefix: "staff", email: "op@delywa.test", password: "op123456", firstName: "Omar", role: "operador_sucursal", colmadoId: negocio.id });
  await setUserSucursalIds(t.db, op.id, [negocio.id]);
  const aj = await createUser(t.db, { idPrefix: "owner", email: "ajeno@delywa.test", password: "ajeno123", firstName: "Abel", role: "colmado_owner", colmadoId: otro.id });
  await t.db.update(colmados).set({ ownerUserId: aj.id }).where(eq(colmados.id, otro.id));
  dueno = await login("dueno@delywa.test", "dueno1234");
  operador = await login("op@delywa.test", "op123456");
  ajeno = await login("ajeno@delywa.test", "ajeno123");
  anon = t.client();
}, 60_000);
afterAll(async () => { await t?.dispose(); });

describe("Evolution ya no se usa", () => {
  it("las direcciones de Evolution ya no existen", async () => {
    for (const ruta of ["evolution-config", "evolution-test", "evolution-qr", "evolution-logout", "evolution-webhook"]) {
      expect((await dueno.request("POST", `/api/colmados/${negocio.id}/${ruta}`, {})).status, ruta).toBeGreaterThanOrEqual(400);
      expect((await dueno.request("POST", `/api/colmados/${negocio.id}/${ruta}`, {})).status, ruta).not.toBe(200);
    }
  });

  it("un negocio que aún tiene datos de Evolution no envía por ahí: sin Meta habilitada no hay canal", async () => {
    simular({ "message/sendText": { body: { key: {} } } });
    await t.db.update(colmados).set({
      whatsappProvider: "evolution", evolutionApiUrl: "https://evo.ejemplo.test", evolutionApiKey: "llave-evo", evolutionInstanceName: "tienda_1",
      tecnologiasHabilitadas: {},
    }).where(eq(colmados.id, negocio.id));
    expect(whatsappDisponible(t.env, await negocioActual())).toBe(false);
    expect(await enviarWhatsApp(t.env, await negocioActual(), "+1 (809) 555-0001", "Hola")).toBe(false);
    expect(llamadas).toHaveLength(0);
    // Se deja el negocio como estaba para las pruebas de Meta.
    await t.db.update(colmados).set({ whatsappProvider: "meta", evolutionApiUrl: null, evolutionApiKey: null, evolutionInstanceName: null }).where(eq(colmados.id, negocio.id));
  });
});

describe("Meta Cloud API", () => {
  it("entrega la configuración pública y verifica el webhook con el token", async () => {
    expect((await anon.request("GET", "/api/meta/config")).json).toEqual({ configured: true, appId: "app-prueba", configId: "config-prueba", version: graphUrl("").split("/")[3] });
    const ok = await anon.raw("GET", "/api/webhook/whatsapp?hub.mode=subscribe&hub.verify_token=token-verificacion-prueba&hub.challenge=12345");
    expect(ok.status).toBe(200);
    expect(await ok.text()).toBe("12345");
    expect((await anon.raw("GET", "/api/webhook/whatsapp?hub.mode=subscribe&hub.verify_token=delywa-demo_verify_token&hub.challenge=1")).status).toBe(403);
  });

  it("conecta el número con el registro integrado de Meta", async () => {
    simular({ "oauth/access_token": { body: { access_token: "token-del-negocio" } }, "/phone_numbers": { body: { data: [{ id: "555000111" }] } }, "me?fields=id": { body: { id: "10203040506070" } }, "/subscribed_apps": { body: { success: true } }, "/flows": { body: { id: "FLOW-1", success: true } } });
    const datos = { code: "codigo", colmadoId: negocio.id, wabaId: "999000" };
    expect((await ajeno.request("POST", "/api/whatsapp/oauth/callback", datos)).status).toBe(403);
    expect((await operador.request("POST", "/api/whatsapp/oauth/callback", datos)).status).toBe(403);
    expect((await dueno.request("POST", "/api/whatsapp/oauth/callback", { colmadoId: negocio.id })).status).toBe(400);
    const res = await dueno.request("POST", "/api/whatsapp/oauth/callback", datos);
    expect(res.json).toMatchObject({ success: true, phoneNumberId: "555000111" });
    // El secreto de la app viaja en el cuerpo, no en la dirección.
    expect(llamadas[0].url).toBe(graphUrl("oauth/access_token"));
    expect(llamadas[0].url).not.toContain("secreto");
    expect(String(llamadas[0].init!.body)).toContain("client_secret=secreto-de-prueba");
    expect(await negocioActual()).toMatchObject({ whatsappPhoneNumberId: "555000111", whatsappAccessToken: "token-del-negocio", whatsappProvider: "meta" });

    // Sin PIN: queda conectado, avisa que falta registrar; la app sí se suscribe a la cuenta de WhatsApp.
    expect(res.json.avisos).toEqual(expect.arrayContaining([expect.stringContaining("PIN")]));
    expect(llamadas.some((l) => l.url === graphUrl("999000/subscribed_apps") && l.init?.method === "POST")).toBe(true);

    // Con PIN: registra el número en la Cloud API.
    simular({ "oauth/access_token": { body: { access_token: "token-del-negocio" } }, "/phone_numbers": { body: { data: [{ id: "555000111" }] } }, "me?fields=id": { body: { id: "10203040506070" } }, "/subscribed_apps": { body: { success: true } }, "/register": { body: { success: true } }, "/flows": { body: { id: "FLOW-1", success: true } }, "555000111?fields=display_phone_number": { body: { display_phone_number: "+1 878-867-7087" } } });
    const conPin = await dueno.request("POST", "/api/whatsapp/oauth/callback", { ...datos, pin: "123456" });
    expect(conPin.json).toMatchObject({ success: true, avisos: [] });
    const registro = llamadas.find((l) => l.url === graphUrl("555000111/register"))!;
    expect(JSON.parse(String(registro.init!.body))).toEqual({ messaging_product: "whatsapp", pin: "123456" });
    // El número del negocio pasa a ser el que se conectó.
    expect((await negocioActual()).whatsappNumero).toBe("18788677087");

    // Meta rechaza el registro: queda conectado y explica qué pasó.
    simular({ "oauth/access_token": { body: { access_token: "token-del-negocio" } }, "/phone_numbers": { body: { data: [{ id: "555000111" }] } }, "me?fields=id": { body: { id: "1" } }, "/subscribed_apps": { body: { success: true } }, "/register": { status: 400, body: { error: { message: "Two step verification PIN mismatch" } } } });
    const malPin = await dueno.request("POST", "/api/whatsapp/oauth/callback", { ...datos, pin: "000000" });
    expect(malPin.json.success).toBe(true);
    expect(malPin.json.avisos[0]).toContain("PIN mismatch");

    simular({ "oauth/access_token": { status: 400, body: { error: { message: "Código vencido" } } } });
    expect((await dueno.request("POST", "/api/whatsapp/oauth/callback", datos)).json.error).toBe("Código vencido");
  });

  it("respeta la ventana de 24 horas al enviar texto libre", async () => {
    simular({ "/messages": { body: { messages: [{ id: "wamid" }] } } });
    const colmado = await negocioActual();
    expect(whatsappDisponible(t.env, colmado)).toBe(true);
    // El cliente nunca ha escrito: Meta no permite iniciar con texto libre.
    expect(await enviarWhatsApp(t.env, colmado, "18095550009", "Hola")).toBe(false);
    expect(llamadas).toHaveLength(0);

    const [conv] = await t.db.insert(whatsappConversaciones).values({ colmadoId: negocio.id, clienteWhatsapp: "18095550009" }).returning();
    await addMensaje(t.db, conv.id, "user", "Buenas");
    expect(await enviarWhatsApp(t.env, colmado, "+1 809-555-0009", "Su pedido va en camino")).toBe(true);
    expect(llamadas[0].url).toBe(graphUrl("555000111/messages"));
    expect((llamadas[0].init!.headers as any).Authorization).toBe("Bearer token-del-negocio");
    expect(JSON.parse(String(llamadas[0].init!.body))).toEqual({ messaging_product: "whatsapp", to: "18095550009", type: "text", text: { body: "Su pedido va en camino" } });

    await t.db.update(whatsappConversaciones).set({ ultimoMensajeCliente: new Date(Date.now() - 25 * 3_600_000) }).where(eq(whatsappConversaciones.id, conv.id));
    expect(await enviarWhatsApp(t.env, colmado, "18095550009", "Tarde")).toBe(false);
    expect(await enviarWhatsApp(t.env, colmado, "18095550009", "Tarde", { omitirVentana: true })).toBe(true);
  });

  it("el panel envía de verdad cuando hay canal, y lo guarda en la conversación", async () => {
    simular({ "/messages": { body: {} } });
    const [conv] = await t.db.select().from(whatsappConversaciones).where(eq(whatsappConversaciones.clienteWhatsapp, "18095550009"));
    await t.db.update(whatsappMensajes).set({ fechaEnvio: new Date(Date.now() - 25 * 3_600_000) }).where(eq(whatsappMensajes.conversacionId, conv.id));
    const fuera = await operador.request("POST", `/api/conversaciones/${conv.id}/send`, { message: "Hola" });
    expect(fuera.json.policyViolation).toBe("24h_window");
    await addMensaje(t.db, conv.id, "user", "Sigo aquí");
    const ok = await operador.request("POST", `/api/conversaciones/${conv.id}/send`, { message: "Con gusto" });
    expect(ok.json).toMatchObject({ success: true, whatsappEnviado: true, chatWeb: false });
    const mensajes = await t.db.select().from(whatsappMensajes).where(eq(whatsappMensajes.conversacionId, conv.id));
    expect(mensajes.at(-1)).toMatchObject({ rol: "negocio", contenido: "Con gusto" });
  });
});

describe("eliminación de datos de Meta", () => {
  async function firmar(payload: unknown, secreto = "secreto-de-prueba") {
    const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const datos = b64(new TextEncoder().encode(JSON.stringify(payload)));
    const clave = await crypto.subtle.importKey("raw", new TextEncoder().encode(secreto), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    return `${b64(new Uint8Array(await crypto.subtle.sign("HMAC", clave, new TextEncoder().encode(datos))))}.${datos}`;
  }

  it("rechaza peticiones sin firma válida", async () => {
    expect((await anon.request("POST", "/api/webhook/data-deletion", {})).status).toBe(400);
    expect((await anon.request("POST", "/api/webhook/data-deletion", { signed_request: "abc.def" })).status).toBe(400);
    expect((await anon.request("POST", "/api/webhook/data-deletion", { signed_request: await firmar({ user_id: "18095550009" }, "otro-secreto") })).status).toBe(400);
    expect(await t.db.select().from(solicitudesEliminacion)).toHaveLength(0);
  });

  it("borra los datos del número una sola vez y deja el estado consultable", async () => {
    const signed_request = await firmar({ user_id: "18095550009" });
    const form = await anon.raw("POST", "/api/webhook/data-deletion", new URLSearchParams({ signed_request }).toString(), { "Content-Type": "application/x-www-form-urlencoded" });
    expect(form.status).toBe(200);
    const res = await form.json() as any;
    expect(res.confirmation_code).toMatch(/^del_[0-9a-f]{32}$/);
    expect(res.url).toBe(`https://delywa.com/deletion-status/${res.confirmation_code}`);
    expect(await t.db.select().from(whatsappConversaciones).where(eq(whatsappConversaciones.clienteWhatsapp, "18095550009"))).toHaveLength(0);

    expect((await anon.request("POST", "/api/webhook/data-deletion", { signed_request })).json).toEqual({ success: true, duplicate: true });
    const estado = await anon.request("GET", `/api/deletion-status/${res.confirmation_code}`);
    expect(estado.json).toMatchObject({ status: "completed", data_deleted: { conversaciones: 1, mensajes: 3 } });
    expect((await anon.request("GET", "/api/deletion-status/no-existe")).status).toBe(404);
  });

  it("borra la conexión de WhatsApp del usuario de Facebook que la hizo", async () => {
    await t.db.update(colmados).set({ metaUsuarioId: "10203040506070", whatsappAccessToken: "token-x", whatsappPhoneNumberId: "555000111" }).where(eq(colmados.id, negocio.id));
    const res = await anon.request("POST", "/api/webhook/data-deletion", { signed_request: await firmar({ user_id: "10203040506070" }) });
    const estado = await anon.request("GET", `/api/deletion-status/${res.json.confirmation_code}`);
    expect(estado.json.data_deleted).toMatchObject({ conexiones: 1 });
    expect(await negocioActual()).toMatchObject({ whatsappAccessToken: null, whatsappPhoneNumberId: null, metaUsuarioId: null });
  });
});

describe("utilidades", () => {
  it("usa una versión vigente de la Graph API", () => {
    expect(graphUrl("/123/messages")).toBe("https://graph.facebook.com/v24.0/123/messages");
  });
});

// @vitest-environment node
// Buzón de la plataforma: cuentas, recepción de correos, hilos, papelera y envío. D1 local y datos inventados.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { buzonMensajes } from "@shared/schema";
import { createTestApp } from "./helpers";
import { createUser } from "../storage/users";
import { limpiarPapelera, recibirCorreo } from "../lib/buzon";
import { correosEnviados } from "./helpers";

let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: ReturnType<Awaited<ReturnType<typeof createTestApp>>["client"]>;
let cuentaId = 0;
const env = () => t.env as any;

const mime = (de: string, para: string, asunto: string, texto: string, id: string, extra = "") =>
  `From: Ana <${de}>\r\nTo: ${para}\r\nSubject: ${asunto}\r\nMessage-ID: <${id}>\r\n${extra}Content-Type: text/plain; charset=utf-8\r\n\r\n${texto}`;
const rechazos: string[] = [];
const llega = (para: string, raw: string) => recibirCorreo(env(), { to: para, from: "ana@cliente.test", raw: new TextEncoder().encode(raw), setReject: (m) => rechazos.push(m) });

beforeAll(async () => {
  t = await createTestApp();
  (t.env as any).DELYWA_CLAVE_MAESTRA = "clave-maestra-de-prueba";
  await createUser(t.db, { idPrefix: "adm", email: "adm@delywa.test", password: "admin-clave-123", firstName: "Admin", role: "platform_admin" } as any);
  admin = t.client();
  await admin.request("POST", "/api/auth/login", { username: "adm@delywa.test", password: "admin-clave-123" });
}, 60_000);
afterAll(async () => { await t?.dispose(); });

describe("buzón", () => {
  it("crea cuentas y no deja repetir", async () => {
    const r = await admin.request("POST", "/api/admin/buzon/cuentas", { direccion: "Soporte@delywa.com", nombre: "Soporte" });
    expect(r.status).toBe(201);
    cuentaId = r.json.cuenta.id;
    expect(r.json.cuenta.direccion).toBe("soporte");
    expect((await admin.request("POST", "/api/admin/buzon/cuentas", { direccion: "soporte", nombre: "Otra" })).status).toBe(409);
    expect((await admin.request("POST", "/api/admin/buzon/cuentas", { direccion: "", nombre: "x" })).status).toBe(400);
    expect((await admin.request("POST", "/api/admin/buzon/cuentas", { direccion: "ventas", nombre: "Ventas", copia: "mal" })).status).toBe(400);
  });

  it("rechaza una dirección que no existe o de otro dominio", async () => {
    expect((await llega("nadie@delywa.com", mime("ana@cliente.test", "nadie@delywa.com", "Hola", "x", "a1@x"))).rechazado).toBe(true);
    expect((await llega("soporte@otro.com", mime("ana@cliente.test", "soporte@otro.com", "Hola", "x", "a2@x"))).rechazado).toBe(true);
    expect(rechazos.length).toBe(2);
  });

  it("guarda el correo, lo cuenta sin leer y lo marca leído al abrirlo", async () => {
    const r = await llega("soporte@delywa.com", mime("ana@cliente.test", "soporte@delywa.com", "Problema con mi pedido", "No me llegó el pedido", "m1@cliente.test"));
    expect(r.id).toBeGreaterThan(0);
    expect((await llega("soporte@delywa.com", mime("ana@cliente.test", "soporte@delywa.com", "Problema con mi pedido", "No me llegó el pedido", "m1@cliente.test"))).repetido).toBe(true);
    const lista = await admin.request("GET", "/api/admin/buzon");
    expect(lista.json.cuentas[0].sinLeer).toBe(1);
    const m = await admin.request("GET", `/api/admin/buzon/mensajes/${r.id}`);
    expect(m.json.mensaje.texto).toContain("No me llegó");
    expect((await admin.request("GET", "/api/admin/buzon")).json.cuentas[0].sinLeer).toBe(0);
  });

  it("agrupa en el mismo hilo las respuestas", async () => {
    const a = await llega("soporte@delywa.com", mime("ana@cliente.test", "soporte@delywa.com", "Re: Problema con mi pedido", "Sigo esperando", "m2@cliente.test", "In-Reply-To: <m1@cliente.test>\r\n"));
    const [x] = await t.db.select().from(buzonMensajes).where(eq(buzonMensajes.id, a.id!));
    const hilo = await admin.request("GET", `/api/admin/buzon/mensajes/${a.id}`);
    expect(hilo.json.hilo.length).toBe(2);
    expect(x.hilo).toBe("<m1@cliente.test>");
  });

  it("pausar una cuenta rechaza sus correos", async () => {
    await admin.request("PATCH", `/api/admin/buzon/cuentas/${cuentaId}`, { activa: false });
    expect((await llega("soporte@delywa.com", mime("ana@cliente.test", "soporte@delywa.com", "Otro", "x", "m3@x"))).rechazado).toBe(true);
    await admin.request("PATCH", `/api/admin/buzon/cuentas/${cuentaId}`, { activa: true });
  });

  it("el dominio es configurable", async () => {
    expect((await admin.request("PUT", "/api/admin/buzon/dominio", { dominio: "no es dominio" })).status).toBe(400);
    expect((await admin.request("PUT", "/api/admin/buzon/dominio", { dominio: "delywa.do" })).status).toBe(200);
    expect((await llega("soporte@delywa.do", mime("ana@cliente.test", "soporte@delywa.do", "Nuevo dominio", "hola", "m4@x"))).id).toBeGreaterThan(0);
    await admin.request("PUT", "/api/admin/buzon/dominio", { dominio: "delywa.com" });
  });

  it("papelera: mover, listar y vaciarse a los 30 días", async () => {
    const [m] = await t.db.select().from(buzonMensajes).where(eq(buzonMensajes.messageId, "<m1@cliente.test>"));
    expect((await admin.request("PATCH", `/api/admin/buzon/mensajes/${m.id}`, { carpeta: "papelera" })).status).toBe(200);
    expect((await admin.request("GET", `/api/admin/buzon/mensajes?cuenta=${cuentaId}&carpeta=papelera`)).json.mensajes.length).toBe(1);
    await limpiarPapelera(env());
    expect((await admin.request("GET", `/api/admin/buzon/mensajes?cuenta=${cuentaId}&carpeta=papelera`)).json.mensajes.length).toBe(1);
    await limpiarPapelera(env(), Date.now() + 31 * 86400_000);
    expect((await admin.request("GET", `/api/admin/buzon/mensajes?cuenta=${cuentaId}&carpeta=papelera`)).json.mensajes.length).toBe(0);
  });

  it("enviar: sin Resend avisa; con Resend de prueba sale con Reply-To de la cuenta", async () => {
    const sin = await admin.request("POST", "/api/admin/buzon/enviar", { cuenta: cuentaId, para: "ana@cliente.test", asunto: "Re: pedido", cuerpo: "Ya lo revisamos" });
    expect(sin.status).toBe(409);
    const put = await admin.request("PUT", "/api/admin/integraciones", { valores: { resend_clave: "re_prueba_123456", correo_desde: "DelyWa <no-responder@delywa.com>" } });
    expect(put.status, JSON.stringify(put.json)).toBe(200);
    const ok = await admin.request("POST", "/api/admin/buzon/enviar", { cuenta: cuentaId, para: "ana@cliente.test", asunto: "Re: pedido", cuerpo: "Ya lo revisamos\n\nGracias" });
    expect(ok.status).toBe(201);
    const salida = correosEnviados[correosEnviados.length - 1] as any;
    expect(salida.reply_to).toBe("soporte@delywa.com");
    expect(salida.to).toEqual(["ana@cliente.test"]);
    expect((await admin.request("GET", `/api/admin/buzon/mensajes?cuenta=${cuentaId}&carpeta=enviado`)).json.mensajes.length).toBe(1);
    expect((await admin.request("POST", "/api/admin/buzon/enviar", { cuenta: cuentaId, para: "mal", asunto: "a", cuerpo: "b" })).status).toBe(400);
  });

  it("solo la plataforma entra", async () => {
    const anonimo = t.client();
    expect((await anonimo.request("GET", "/api/admin/buzon")).status).toBe(401);
  });
});

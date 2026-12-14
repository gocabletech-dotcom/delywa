// @vitest-environment node
// Pruebas con D1 local en memoria y datos inventados: nunca se toca la base real.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { clientes, colmados, planes, solicitudesPrivacidad, whatsappConversaciones, whatsappMensajes } from "@shared/schema";
import { createTestApp } from "./helpers";
import { createUser } from "../storage/users";
import { sumarDiasHabiles } from "../lib/fechas";

let t: Awaited<ReturnType<typeof createTestApp>>;
let n = 0;
const ip = () => ({ "CF-Connecting-IP": `10.20.0.${++n}` });
const valida = () => ({ tipo: "eliminacion", nombre: "Ana Prueba", correo: "ana@prueba.test", telefono: "809-555-0101", negocio: "Colmado La Esquina", detalle: "Quiero que borren mis datos", declaro: true });

beforeAll(async () => {
  t = await createTestApp();
  await createUser(t.db, { idPrefix: "admin", email: "admin@delywa.test", password: "admin1234", firstName: "Ada", role: "platform_admin" });
}, 60_000);
afterAll(async () => { await t?.dispose(); });

describe("días hábiles", () => {
  it("salta sábados y domingos", () => {
    // viernes 2026-12-11 + 1 día hábil = lunes 2026-12-14; + 10 = viernes 2026-12-25
    expect(sumarDiasHabiles(new Date("2026-12-11T12:00:00Z"), 1).toISOString().slice(0, 10)).toBe("2026-12-14");
    expect(sumarDiasHabiles(new Date("2026-12-11T12:00:00Z"), 10).toISOString().slice(0, 10)).toBe("2026-12-25");
  });
});

describe("solicitud de derechos (pública)", () => {
  it("rechaza lo incompleto", async () => {
    const c = t.client();
    expect((await c.request("POST", "/api/privacidad/solicitud", { ...valida(), tipo: "nada" }, ip())).status).toBe(400);
    expect((await c.request("POST", "/api/privacidad/solicitud", { ...valida(), nombre: "" }, ip())).status).toBe(400);
    expect((await c.request("POST", "/api/privacidad/solicitud", { ...valida(), correo: "no-es-correo" }, ip())).status).toBe(400);
    expect((await c.request("POST", "/api/privacidad/solicitud", { ...valida(), declaro: false }, ip())).status).toBe(400);
  });

  it("crea el caso con su número y fecha límite, y queda guardado", async () => {
    const r = await t.client().request("POST", "/api/privacidad/solicitud", valida(), ip());
    expect(r.status).toBe(201);
    expect(r.json.caso).toMatch(/^P\d{6}-[A-Z2-9]{5}$/);
    expect(r.json.responderAntes).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const [fila] = await t.db.select().from(solicitudesPrivacidad).where(eq(solicitudesPrivacidad.caso, r.json.caso));
    expect(fila).toMatchObject({ tipo: "eliminacion", estado: "nueva", correo: "ana@prueba.test", negocio: "Colmado La Esquina" });
  });

  it("limita las solicitudes por conexión", async () => {
    const h = { "CF-Connecting-IP": "10.99.0.1" };
    let ultimo = 0;
    for (let i = 0; i < 6; i++) ultimo = (await t.client().request("POST", "/api/privacidad/solicitud", valida(), h)).status;
    expect(ultimo).toBe(429);
  });
});

describe("seguimiento por la plataforma", () => {
  it("solo el administrador ve y actualiza los casos", async () => {
    const creado = await t.client().request("POST", "/api/privacidad/solicitud", valida(), ip());
    const anonimo = t.client();
    expect((await anonimo.request("GET", "/api/admin/privacidad")).status).toBe(401);

    const admin = t.client();
    await admin.request("POST", "/api/auth/login", { username: "admin@delywa.test", password: "admin1234" });
    const lista = await admin.request("GET", "/api/admin/privacidad");
    expect(lista.status).toBe(200);
    const caso = lista.json.casos.find((x: any) => x.caso === creado.json.caso);
    expect(caso).toMatchObject({ estado: "nueva" });
    expect(caso.diasRestantes).toBeGreaterThanOrEqual(13);
    expect(lista.json.abiertos).toBeGreaterThanOrEqual(1);

    expect((await anonimo.request("PATCH", `/api/admin/privacidad/${caso.id}`, { estado: "resuelta" })).status).toBe(401);
    expect((await admin.request("PATCH", `/api/admin/privacidad/${caso.id}`, { estado: "inventado" })).status).toBe(400);
    expect((await admin.request("PATCH", "/api/admin/privacidad/99999", { estado: "resuelta" })).status).toBe(404);

    expect((await admin.request("PATCH", `/api/admin/privacidad/${caso.id}`, { estado: "en_proceso", nota: "Pedí verificar identidad" })).status).toBe(200);
    let [fila] = await t.db.select().from(solicitudesPrivacidad).where(eq(solicitudesPrivacidad.id, caso.id));
    expect(fila).toMatchObject({ estado: "en_proceso", nota: "Pedí verificar identidad", atendidaAt: null });

    expect((await admin.request("PATCH", `/api/admin/privacidad/${caso.id}`, { estado: "resuelta" })).status).toBe(200);
    [fila] = await t.db.select().from(solicitudesPrivacidad).where(eq(solicitudesPrivacidad.id, caso.id));
    expect(fila.estado).toBe("resuelta");
    expect(fila.nota).toBe("Pedí verificar identidad");
    expect(fila.atendidaAt).toBeTruthy();
  });
});

describe("exportación de datos por teléfono (derecho de acceso)", () => {
  it("solo el administrador la pide y devuelve únicamente ese teléfono", async () => {
    const [plan] = await t.db.select().from(planes).limit(1);
    const [negocio] = await t.db.insert(colmados).values({ planId: plan.id, nombre: "Colmado Datos", slug: "colmado-datos", whatsappNumero: "18095550001", direccion: "Calle 3" }).returning();
    await t.db.insert(clientes).values([
      { colmadoId: negocio.id, whatsappNumero: "+1 (809) 555-0199", nombre: "Cliente Uno" },
      { colmadoId: negocio.id, whatsappNumero: "18095550200", nombre: "Otra Persona" },
    ]);
    const [conv] = await t.db.insert(whatsappConversaciones).values({ colmadoId: negocio.id, clienteWhatsapp: "18095550199", clienteNombre: "Cliente Uno" }).returning();
    await t.db.insert(whatsappMensajes).values({ conversacionId: conv.id, rol: "user", contenido: "Hola, quiero arroz" });

    expect((await t.client().request("GET", "/api/admin/privacidad/datos?telefono=18095550199")).status).toBe(401);
    const admin = t.client();
    await admin.request("POST", "/api/auth/login", { username: "admin@delywa.test", password: "admin1234" });
    expect((await admin.request("GET", "/api/admin/privacidad/datos?telefono=123")).status).toBe(400);

    const r = await admin.request("GET", "/api/admin/privacidad/datos?telefono=809-555-0199");
    expect(r.status).toBe(200);
    expect(r.json.clientes.map((x: any) => x.nombre)).toEqual(["Cliente Uno"]);
    expect(r.json.conversaciones).toHaveLength(1);
    expect(r.json.mensajesWhatsapp[0].contenido).toBe("Hola, quiero arroz");
  });
});

// @vitest-environment node
// Delywa por voz · Fase 1: entender frases del colmadero, hablar los pedidos y pasar la voz a texto en el servidor.
// Frases y datos inventados; nunca audio real ni datos de producción.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { colmados, planes } from "@shared/schema";
import { AYUDA, dineroHablado, ejecutar, interpretar, numeroDePalabras, pedidoHablado, productosHablados, type PedidoVoz } from "@shared/voz";
import { createTestApp } from "./helpers";
import { createUser } from "../storage/users";
import { workersAI } from "../bot/ia";

describe("interpretar: frases dominicanas", () => {
  const casos: Array<[string, object]> = [
    ["Lee los pendientes", { intencion: "leer_pendientes" }],
    ["¿Qué tengo?", { intencion: "leer_pendientes" }],
    ["qué hay de nuevo", { intencion: "leer_pendientes" }],
    ["¿Cuántos pedidos tengo?", { intencion: "contar" }],
    ["cuántos hay", { intencion: "contar" }],
    ["el siguiente", { intencion: "siguiente" }],
    ["pasa al otro", { intencion: "siguiente" }],
    ["el anterior", { intencion: "anterior" }],
    ["léeme el pedido 214", { intencion: "leer_pedido", numero: 214 }],
    ["el pedido doscientos catorce", { intencion: "leer_pedido", numero: 214 }],
    ["el 7", { intencion: "leer_pedido", numero: 7 }],
    ["dime el pedido veinte", { intencion: "leer_pedido", numero: 20 }],
    ["el de Ana", { intencion: "leer_pedido", nombre: "ana" }],
    ["léeme el de doña Rosa", { intencion: "leer_pedido", nombre: "rosa" }],
    ["repite", { intencion: "repetir" }],
    ["otra vez", { intencion: "repetir" }],
    ["cállate", { intencion: "callar" }],
    ["silencio", { intencion: "callar" }],
    ["ayuda", { intencion: "ayuda" }],
    ["¿qué puedo decir?", { intencion: "ayuda" }],
    ["sí", { intencion: "si" }],
    ["dale", { intencion: "si" }],
    ["no", { intencion: "no" }],
  ];
  for (const [frase, esperado] of casos) it(`«${frase}»`, () => expect(interpretar(frase)).toMatchObject(esperado));
  it("lo que no entiende no se adivina", () => {
    for (const f of ["", "hola buenas", "cuánto cuesta el arroz", "cancela el pedido 5", "asdf"]) expect(interpretar(f).intencion).toBe("desconocido");
  });
  it("números en palabras y dígitos", () => {
    expect(numeroDePalabras("treinta y cinco")).toBe(35);
    expect(numeroDePalabras("mil doscientos")).toBe(1200);
    expect(numeroDePalabras("ciento dos")).toBe(102);
    expect(numeroDePalabras("214")).toBe(214);
    expect(numeroDePalabras("hola")).toBeNull();
  });
});

const p = (id: number, nombre: string, extra: Partial<PedidoVoz> = {}): PedidoVoz => ({
  id, clienteNombre: nombre, productos: JSON.stringify([{ nombre: "pollo", cantidad: 2 }, { nombre: "arroz", cantidad: 1 }, { nombre: "Presidente", cantidad: 3 }]),
  total: "0", totalConfirmado: null, tipoEntrega: "delivery", estado: "pendiente", ...extra,
});

describe("hablar y navegar los pedidos", () => {
  const lista = [p(10, "Ana"), p(11, "Pedro Pérez", { tipoEntrega: "pickup", totalConfirmado: "450.00", estado: "en_preparacion" }), p(12, "Ana María")];
  const base = { pedidos: lista, enfocadoId: null as number | null, ultima: "" };

  it("dice el pedido completo", () => {
    expect(pedidoHablado(lista[0])).toBe("Pedido 10 de Ana. Es delivery. dos pollo, un arroz y tres Presidente. El total está por confirmar. Está por preparar.");
    expect(pedidoHablado(lista[1])).toContain("Lo recogen en el negocio.");
    expect(pedidoHablado(lista[1])).toContain("Total, 450 pesos.");
    expect(pedidoHablado(lista[1])).toContain("en preparación");
  });
  it("dinero y productos en palabras", () => {
    expect(dineroHablado("450.00")).toBe("450 pesos");
    expect(dineroHablado("450.5")).toBe("450 con 50 pesos");
    expect(dineroHablado("0")).toBe("");
    expect(productosHablados("texto suelto")).toBe("texto suelto");
    expect(productosHablados("[]")).toBe("sin productos");
  });
  it("cuenta, lee el primero y recorre con siguiente y anterior", () => {
    expect(ejecutar({ intencion: "contar" }, base).respuesta).toBe("Tienes 3 pedidos activos.");
    const a = ejecutar({ intencion: "leer_pendientes" }, base);
    expect(a.enfocadoId).toBe(10);
    const b = ejecutar({ intencion: "siguiente" }, { ...base, enfocadoId: a.enfocadoId });
    expect(b.enfocadoId).toBe(11);
    const c = ejecutar({ intencion: "siguiente" }, { ...base, enfocadoId: 12 });
    expect(c.respuesta).toBe("Ese es el último pedido.");
    expect(c.enfocadoId).toBe(12);
    expect(ejecutar({ intencion: "anterior" }, { ...base, enfocadoId: 11 }).enfocadoId).toBe(10);
    expect(ejecutar({ intencion: "anterior" }, { ...base, enfocadoId: 10 }).respuesta).toBe("Ese es el primer pedido.");
  });
  it("busca por número y por nombre; si hay dos Ana, pregunta cuál", () => {
    expect(ejecutar({ intencion: "leer_pedido", numero: 11 }, base).enfocadoId).toBe(11);
    expect(ejecutar({ intencion: "leer_pedido", numero: 99 }, base).respuesta).toContain("No encuentro el pedido 99");
    expect(ejecutar({ intencion: "leer_pedido", nombre: "pedro" }, base).enfocadoId).toBe(11);
    const dos = ejecutar({ intencion: "leer_pedido", nombre: "ana" }, base);
    expect(dos.respuesta).toBe("Hay 2 pedidos de ana: el 10, el 12. Dime el número.");
    expect(dos.enfocadoId).toBeNull();
    expect(ejecutar({ intencion: "leer_pedido", nombre: "luis" }, base).respuesta).toContain("No encuentro un pedido de luis");
  });
  it("sin pedidos, repetir, ayuda, callar y lo no entendido", () => {
    const vacio = { pedidos: [], enfocadoId: null, ultima: "" };
    expect(ejecutar({ intencion: "leer_pendientes" }, vacio).respuesta).toBe("No tienes pedidos activos ahora mismo.");
    expect(ejecutar({ intencion: "repetir" }, { ...base, ultima: "Hola" }).respuesta).toBe("Hola");
    expect(ejecutar({ intencion: "ayuda" }, base).respuesta).toBe(AYUDA);
    expect(ejecutar({ intencion: "callar" }, base).callar).toBe(true);
    expect(ejecutar({ intencion: "desconocido" }, base).respuesta).toContain("No te entendí");
  });
  it("Fase 1 no cambia nada: «sí» sin nada pendiente no hace nada", () => {
    expect(ejecutar({ intencion: "si" }, base).respuesta).toBe("No tengo nada pendiente que confirmar.");
  });
});

describe("transcribir la voz en el servidor", () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;
  let colmado: typeof colmados.$inferSelect, otro: typeof colmados.$inferSelect;
  let dueno: ReturnType<Awaited<ReturnType<typeof createTestApp>>["client"]>;
  const runOriginal = workersAI.run;
  const audio = `data:audio/webm;base64,${btoa("audio de prueba")}`;
  beforeAll(async () => {
    t = await createTestApp();
    const idPlan = (await t.db.select().from(planes))[0].id;
    [colmado] = await t.db.insert(colmados).values({ nombre: "Colmado Voz", slug: "colmado-voz", whatsappNumero: "18094660020", direccion: "Calle 1", planId: idPlan } as any).returning();
    [otro] = await t.db.insert(colmados).values({ nombre: "Colmado Ajeno", slug: "colmado-ajeno", whatsappNumero: "18094660021", direccion: "Calle 2", planId: idPlan } as any).returning();
    const d = await createUser(t.db, { idPrefix: "owner", email: "voz@delywa.test", password: "voz-clave-12345", firstName: "Rosa", role: "colmado_owner", colmadoId: colmado.id } as any);
    await t.db.update(colmados).set({ ownerUserId: d.id }).where(eq(colmados.id, colmado.id));
    dueno = t.client();
    await dueno.request("POST", "/api/auth/login", { username: "voz@delywa.test", password: "voz-clave-12345" });
    workersAI.simulada = true;
    workersAI.run = async (_env, modelo) => (modelo.includes("whisper") ? { text: "lee los pendientes" } : { response: "" });
  }, 60_000);
  afterAll(async () => { workersAI.run = runOriginal; workersAI.simulada = false; await t?.dispose(); });

  it("devuelve el texto de lo que dijo", async () => {
    const r = await dueno.request("POST", `/api/colmados/${colmado.id}/voz/transcribir`, { audioData: audio });
    expect(r.status).toBe(200);
    expect(r.json.texto).toBe("lee los pendientes");
  });
  it("pide sesión y no deja usar la voz de otro negocio", async () => {
    expect((await t.client().request("POST", `/api/colmados/${colmado.id}/voz/transcribir`, { audioData: audio })).status).toBe(401);
    expect((await dueno.request("POST", `/api/colmados/${otro.id}/voz/transcribir`, { audioData: audio })).status).toBe(403);
  });
  it("rechaza audio mal formado o demasiado largo", async () => {
    expect((await dueno.request("POST", `/api/colmados/${colmado.id}/voz/transcribir`, { audioData: "hola" })).status).toBe(400);
    expect((await dueno.request("POST", `/api/colmados/${colmado.id}/voz/transcribir`, { audioData: `data:audio/webm;base64,${"A".repeat(2_100_000)}` })).status).toBe(413);
  });
  it("el interruptor del negocio la apaga y se cambia desde Configuración", async () => {
    const off = await dueno.request("PATCH", `/api/colmados/${colmado.id}`, { vozActiva: false });
    expect(off.status).toBe(200);
    expect((await dueno.request("POST", `/api/colmados/${colmado.id}/voz/transcribir`, { audioData: audio })).status).toBe(409);
    expect((await dueno.request("GET", `/api/colmados/${colmado.id}`)).json.vozActiva).toBe(false);
    await dueno.request("PATCH", `/api/colmados/${colmado.id}`, { vozActiva: true });
    expect((await dueno.request("POST", `/api/colmados/${colmado.id}/voz/transcribir`, { audioData: audio })).status).toBe(200);
  });
  it("sin voz de IA conectada avisa con claridad", async () => {
    workersAI.simulada = false;
    const r = await dueno.request("POST", `/api/colmados/${colmado.id}/voz/transcribir`, { audioData: audio });
    workersAI.simulada = true;
    expect(r.status).toBe(503);
  });
});

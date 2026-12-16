// @vitest-environment node
// ITBIS y propina en los pedidos: apagado por defecto, configurable por negocio e idempotente.
// D1 local en memoria y datos inventados: nunca se toca la base real.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { colmados, pedidos, planes } from "@shared/schema";
import { createTestApp } from "./helpers";
import { createUser } from "../storage/users";
import { aplicarCargosAlPedido } from "../lib/cargos";
import { upsertConfiguracion } from "../storage/catalogos";
import { updateProductosYTotalConfirmado } from "../storage/pedidos";

let t: Awaited<ReturnType<typeof createTestApp>>;
let restaurante: typeof colmados.$inferSelect, colmado: typeof colmados.$inferSelect;
let dueno: ReturnType<Awaited<ReturnType<typeof createTestApp>>["client"]>;

async function pedido(colmadoId: number, total: string, delivery = "50", extra: object = {}) {
  const [p] = await t.db.insert(pedidos).values({ colmadoId, clienteNombre: "Ana", clienteWhatsapp: "8095550000", clienteUbicacion: "Calle 1",
    productos: "[]", total, totalConfirmado: total, costoDeliveryAplicado: delivery, costoDeliveryAplicadoFijado: true, montoPago: "0", estado: "pendiente", ...extra } as any).returning();
  return p;
}
const leer = async (id: number) => (await t.db.select().from(pedidos).where(eq(pedidos.id, id)))[0];

beforeAll(async () => {
  t = await createTestApp();
  const idPlan = (await t.db.select().from(planes))[0].id;
  [restaurante] = await t.db.insert(colmados).values({ nombre: "Restaurante Sol", slug: "rest-sol", whatsappNumero: "18094660010", direccion: "Calle 1", planId: idPlan, tipoNegocio: "restaurante" }).returning();
  [colmado] = await t.db.insert(colmados).values({ nombre: "Colmado Luz", slug: "colmado-luz", whatsappNumero: "18094660011", direccion: "Calle 2", planId: idPlan, tipoNegocio: "colmado" }).returning();
  const d = await createUser(t.db, { idPrefix: "owner", email: "dueno@delywa.test", password: "dueno-clave-123", firstName: "Rosa", role: "colmado_owner", colmadoId: restaurante.id });
  await t.db.update(colmados).set({ ownerUserId: d.id }).where(eq(colmados.id, restaurante.id));
  dueno = t.client();
  await dueno.request("POST", "/api/auth/login", { username: "dueno@delywa.test", password: "dueno-clave-123" });
}, 60_000);
afterAll(async () => { await t?.dispose(); });

describe("aplicarCargosAlPedido", () => {
  it("apagado por defecto: no toca nada", async () => {
    const p = await pedido(restaurante.id, "168");
    expect(await aplicarCargosAlPedido(t.db, p.id)).toBeNull();
    const f = await leer(p.id);
    expect(Number(f.totalConfirmado)).toBe(168);
    expect(Number(f.propinaMonto)).toBe(0);
  });

  it("encendido en un restaurante: desglosa el ITBIS incluido y suma la propina sobre la base", async () => {
    await t.db.update(colmados).set({ cobrarImpuestos: true }).where(eq(colmados.id, restaurante.id));
    const p = await pedido(restaurante.id, "168"); // 118 de productos + 50 de delivery
    const r = await aplicarCargosAlPedido(t.db, p.id);
    expect(r).toEqual({ itbis: 18, propina: 10, total: 178 });
    const f = await leer(p.id);
    expect(f.itbisMonto).toBe("18.00");
    expect(f.propinaMonto).toBe("10.00");
    expect(f.totalConfirmado).toBe("178.00");
    expect(f.total).toBe("178.00");
  });

  it("es idempotente: llamarla otra vez no acumula la propina", async () => {
    const p = await pedido(restaurante.id, "168");
    await aplicarCargosAlPedido(t.db, p.id);
    await aplicarCargosAlPedido(t.db, p.id);
    await aplicarCargosAlPedido(t.db, p.id);
    expect((await leer(p.id)).totalConfirmado).toBe("178.00");
  });

  it("si el negocio cambia el total, se recalcula sobre los productos nuevos", async () => {
    const p = await pedido(restaurante.id, "168");
    await aplicarCargosAlPedido(t.db, p.id);
    await updateProductosYTotalConfirmado(t.db, p.id, [], "250"); // 200 de productos + 50 de delivery
    const f = await leer(p.id);
    expect(f.itbisMonto).toBe("30.51");
    expect(f.propinaMonto).toBe("16.95");
    expect(f.totalConfirmado).toBe("266.95");
  });

  it("un colmado no cobra propina según su tipo, pero sí desglosa el ITBIS", async () => {
    await t.db.update(colmados).set({ cobrarImpuestos: true }).where(eq(colmados.id, colmado.id));
    const p = await pedido(colmado.id, "168");
    const r = await aplicarCargosAlPedido(t.db, p.id);
    expect(r).toEqual({ itbis: 18, propina: 0, total: 168 });
  });

  it("propina «sí» fuerza el cobro y «no» lo quita", async () => {
    await t.db.update(colmados).set({ propinaModo: "si" }).where(eq(colmados.id, colmado.id));
    expect((await aplicarCargosAlPedido(t.db, (await pedido(colmado.id, "168")).id))?.propina).toBe(10);
    await t.db.update(colmados).set({ propinaModo: "no" }).where(eq(colmados.id, restaurante.id));
    expect((await aplicarCargosAlPedido(t.db, (await pedido(restaurante.id, "168")).id))?.propina).toBe(0);
    await t.db.update(colmados).set({ propinaModo: "segun_tipo" }).where(eq(colmados.id, restaurante.id));
  });

  it("exento no desglosa ITBIS", async () => {
    await t.db.update(colmados).set({ itbisModo: "exento", propinaModo: "no" }).where(eq(colmados.id, colmado.id));
    const r = await aplicarCargosAlPedido(t.db, (await pedido(colmado.id, "168")).id);
    expect(r).toEqual({ itbis: 0, propina: 0, total: 168 });
  });

  it("un pedido sin total confirmado todavía no se toca", async () => {
    const p = await pedido(restaurante.id, "0", "0");
    expect(await aplicarCargosAlPedido(t.db, p.id)).toBeNull();
  });

  it("recoger en el local no lleva delivery en la base", async () => {
    const p = await pedido(restaurante.id, "118", "0", { tipoEntrega: "pickup" });
    expect(await aplicarCargosAlPedido(t.db, p.id)).toEqual({ itbis: 18, propina: 10, total: 128 });
  });

  it("usa las tasas que la plataforma configuró y, con precios sin ITBIS, lo suma", async () => {
    await upsertConfiguracion(t.db, "fiscal:config", JSON.stringify({ itbis: { general: 20, reducida: 10, exento: 0 }, preciosIncluyenItbis: false, propina: { porcentaje: 15, tipos: ["restaurante"] } }), "x", "json");
    const p = await pedido(restaurante.id, "150"); // 100 de productos + 50 de delivery
    const r = await aplicarCargosAlPedido(t.db, p.id);
    expect(r).toEqual({ itbis: 20, propina: 15, total: 185 });
    await aplicarCargosAlPedido(t.db, p.id);
    expect((await leer(p.id)).totalConfirmado).toBe("185.00"); // idempotente también sin ITBIS incluido
  });
});

describe("cambiar la configuración del negocio", () => {
  it("el dueño la enciende y la cambia; valores inválidos dan 400", async () => {
    let r = await dueno.request("PATCH", `/api/colmados/${restaurante.id}`, { cobrarImpuestos: false, itbisModo: "reducida", propinaModo: "si" });
    expect(r.status).toBe(200);
    expect(r.json.cobrarImpuestos).toBe(false);
    expect(r.json.itbisModo).toBe("reducida");
    expect(r.json.propinaModo).toBe("si");
    expect((await dueno.request("PATCH", `/api/colmados/${restaurante.id}`, { itbisModo: "inventado" })).status).toBe(400);
    expect((await dueno.request("PATCH", `/api/colmados/${restaurante.id}`, { propinaModo: "tal vez" })).status).toBe(400);
    r = await dueno.request("PATCH", `/api/colmados/${restaurante.id}`, { cobrarImpuestos: true });
    expect(r.json.cobrarImpuestos).toBe(true);
  });
});

// @vitest-environment node
// v2.69 · Lista «Primer día» de Inicio. D1 local en memoria; nunca toca producción.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { colmados, deliveries, menuProductos, metodosPago, pedidos } from "@shared/schema";
import { createTestApp } from "./helpers";
import { createUser } from "../storage/users";

let t: Awaited<ReturnType<typeof createTestApp>>;
let negocio: typeof colmados.$inferSelect;

beforeAll(async () => {
  t = await createTestApp();
  [negocio] = await t.db.insert(colmados).values({ nombre: "Colmado Nuevo", slug: "colmado-nuevo", whatsappNumero: "18094990001", direccion: "Calle 1", planId: 1 }).returning();
  const d = await createUser(t.db, { idPrefix: "owner", email: "nuevo@delywa.test", password: "nuevo-clave-123", firstName: "Nora", role: "colmado_owner", colmadoId: negocio.id });
  await t.db.update(colmados).set({ ownerUserId: d.id }).where(eq(colmados.id, negocio.id));
  await createUser(t.db, { idPrefix: "desp", email: "desp-nuevo@delywa.test", password: "despacha-clave-12", firstName: "Dani", role: "operador_sucursal", colmadoId: negocio.id });
}, 60_000);
afterAll(async () => { await t?.dispose(); });

async function login(email: string, password: string) {
  const c = t.client();
  expect((await c.request("POST", "/api/auth/login", { username: email, password })).status).toBe(200);
  return c;
}

describe("Primer día", () => {
  it("cada paso se marca solo cuando está hecho; el despachador no la ve", async () => {
    const dueno = await login("nuevo@delywa.test", "nuevo-clave-123");
    const ver = async () => (await dueno.request("GET", `/api/colmados/${negocio.id}/primer-dia`)).json;
    let r = await ver();
    expect(r.total).toBe(6);
    expect(r.hechos).toBe(0);
    await t.db.update(colmados).set({ logo: "/uploads/logos/1/x.png", latitud: "18.48", longitud: "-69.9" }).where(eq(colmados.id, negocio.id));
    await t.db.insert(metodosPago).values({ colmadoId: negocio.id, efectivo: true });
    await t.db.insert(menuProductos).values({ colmadoId: negocio.id, nombre: "Arroz", precio: "45" } as any);
    r = await ver();
    expect(r.pasos.filter((p: any) => p.hecho).map((p: any) => p.clave)).toEqual(["logo", "ubicacion", "pagos", "producto"]);
    // Una venta de mostrador no cuenta como «te llegó el primer pedido».
    const base = { colmadoId: negocio.id, clienteNombre: "A", clienteWhatsapp: "1", clienteUbicacion: "x", productos: "[]", total: "0", montoPago: "0" };
    await t.db.insert(pedidos).values({ ...base, estado: "entregado", origen: "mostrador" });
    expect((await ver()).pasos.find((p: any) => p.clave === "pedido").hecho).toBe(false);
    await t.db.insert(pedidos).values({ ...base, estado: "pendiente_confirmacion" });
    await t.db.insert(deliveries).values({ colmadoId: negocio.id, nombre: "Juan", whatsappNumero: "18094990009" } as any);
    r = await ver();
    expect(r.hechos).toBe(6);
    const desp = await login("desp-nuevo@delywa.test", "despacha-clave-12");
    expect((await desp.request("GET", `/api/colmados/${negocio.id}/primer-dia`)).status).toBe(403);
  });
});

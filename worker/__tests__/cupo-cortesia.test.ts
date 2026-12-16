// @vitest-environment node
// Tope diario de IA para negocios en Cortesía. D1 local en memoria y datos inventados; la IA nunca se llama.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { colmados, planes } from "@shared/schema";
import { createTestApp } from "./helpers";
import { createUser } from "../storage/users";
import { upsertConfiguracion } from "../storage/catalogos";
import { consumoDeNegocio, gastar, hayCupo, hayCupoFactura, gastarFactura, CUPO_CORTESIA_POR_DEFECTO } from "../lib/cupo-ia";

let t: Awaited<ReturnType<typeof createTestApp>>;
let regalo: typeof colmados.$inferSelect, normal: typeof colmados.$inferSelect;

beforeAll(async () => {
  t = await createTestApp();
  const idPlan = (await t.db.select().from(planes))[0].id;
  [regalo] = await t.db.insert(colmados).values({ nombre: "Colmado Regalo", slug: "c-regalo", whatsappNumero: "18094660020", direccion: "Calle 1", planId: idPlan, cortesia: true }).returning();
  [normal] = await t.db.insert(colmados).values({ nombre: "Colmado Normal", slug: "c-normal", whatsappNumero: "18094660021", direccion: "Calle 2", planId: idPlan }).returning();
  await createUser(t.db, { idPrefix: "admin", email: "admin@delywa.test", password: "admin1234", firstName: "Ada", role: "platform_admin" });
}, 60_000);
afterAll(async () => { await t?.dispose(); });

describe("tope de IA por negocio en Cortesía", () => {
  it("por defecto el tope es 1,500 neuronas", () => { expect(CUPO_CORTESIA_POR_DEFECTO).toBe(1500); });

  it("cuenta lo que gasta cada negocio", async () => {
    await gastar(t.db, "texto", 100, regalo.id);
    await gastar(t.db, "voz", 50, regalo.id);
    await gastar(t.db, "texto", 30, normal.id);
    expect(await consumoDeNegocio(t.db, regalo.id)).toBe(150);
    expect(await consumoDeNegocio(t.db, normal.id)).toBe(30);
  });

  it("Cortesía: deja pasar mientras cabe y corta cuando se pasaría del tope", async () => {
    expect(await hayCupo(t.db, "voz", 1_000, regalo.id)).toBe(true);   // 150 + 1000 <= 1500
    expect(await hayCupo(t.db, "voz", 1_400, regalo.id)).toBe(false);  // 150 + 1400 > 1500
  });

  it("un negocio que paga NO tiene ese tope", async () => {
    await gastar(t.db, "voz", 5_000, normal.id);
    expect(await hayCupo(t.db, "voz", 1_400, normal.id)).toBe(true);
  });

  it("sin negocio (o sin colmadoId) se comporta como antes", async () => {
    expect(await hayCupo(t.db, "voz", 10)).toBe(true);
  });

  it("las facturas también respetan el tope de Cortesía", async () => {
    await gastarFactura(t.db, 1_300, regalo.id);
    expect(await hayCupoFactura(t.db, 200, regalo.id)).toBe(false);
  });

  it("cambiar el tope lo aplica; 0 lo quita", async () => {
    await upsertConfiguracion(t.db, "ia_cortesia_neuronas_diarias", "100000", "x", "numero");
    // Con un tope alto, ya cabe lo que antes no cabía (el cupo de toda la plataforma sigue mandando aparte).
    expect(await hayCupo(t.db, "voz", 1_000, regalo.id)).toBe(true);
    await upsertConfiguracion(t.db, "ia_cortesia_neuronas_diarias", "0", "x", "numero");
    expect(await hayCupo(t.db, "voz", 1_400, regalo.id)).toBe(true);
  });

  it("quitar la Cortesía quita el tope", async () => {
    await upsertConfiguracion(t.db, "ia_cortesia_neuronas_diarias", "10", "x", "numero");
    expect(await hayCupo(t.db, "voz", 500, regalo.id)).toBe(false);
    await t.db.update(colmados).set({ cortesia: false }).where(eq(colmados.id, regalo.id));
    expect(await hayCupo(t.db, "voz", 500, regalo.id)).toBe(true);
    await t.db.update(colmados).set({ cortesia: true }).where(eq(colmados.id, regalo.id));
  });
});

describe("Plataforma: tope de Cortesía por la API", () => {
  it("solo la plataforma lo ve o lo cambia", async () => {
    expect((await t.client().request("PUT", "/api/admin/bot-chat/cupo-cortesia", { cupo: 500 })).status).toBe(401);
  });

  it("se cambia, se ve con el uso de cada negocio en Cortesía, y rechaza valores malos", async () => {
    const admin = t.client();
    await admin.request("POST", "/api/auth/login", { username: "admin@delywa.test", password: "admin1234" });
    expect((await admin.request("PUT", "/api/admin/bot-chat/cupo-cortesia", { cupo: 2500 })).status).toBe(200);
    expect((await admin.request("PUT", "/api/admin/bot-chat/cupo-cortesia", { cupo: 99999 })).status).toBe(400);
    expect((await admin.request("PUT", "/api/admin/bot-chat/cupo-cortesia", { cupo: -1 })).status).toBe(400);
    const r = await admin.request("GET", "/api/admin/bot-chat");
    expect(r.status).toBe(200);
    expect(r.json.cortesia.tope).toBe(2500);
    expect(r.json.cortesia.negocios).toEqual([{ id: regalo.id, nombre: "Colmado Regalo", usado: expect.any(Number) }]);
    expect(r.json.cortesia.negocios[0].usado).toBeGreaterThan(0);
  });
});

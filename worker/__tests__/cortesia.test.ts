// @vitest-environment node
// Plan Cortesía: motivo obligatorio, quién y cuándo, y datos internos solo para la plataforma.
// D1 local en memoria y datos inventados: nunca se toca la base real.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { colmados, planes } from "@shared/schema";
import { createTestApp } from "./helpers";
import { createUser } from "../storage/users";
import { datosCortesia } from "../lib/cortesia";
import { planDe } from "../lib/plan";

let t: Awaited<ReturnType<typeof createTestApp>>;
type Client = ReturnType<Awaited<ReturnType<typeof createTestApp>>["client"]>;
let dueno: Client, admin: Client;
let negocio: typeof colmados.$inferSelect;

async function login(email: string, password: string) {
  const c = t.client();
  expect((await c.request("POST", "/api/auth/login", { username: email, password })).status).toBe(200);
  return c;
}

beforeAll(async () => {
  t = await createTestApp();
  const idPlan = (await t.db.select().from(planes))[0].id;
  [negocio] = await t.db.insert(colmados).values({ nombre: "Colmado Regalo", slug: "colmado-regalo", whatsappNumero: "18094660001", direccion: "Calle 1", planId: idPlan }).returning();
  const d = await createUser(t.db, { idPrefix: "owner", email: "regalo@delywa.test", password: "regalo-clave-123", firstName: "Rosa", role: "colmado_owner", colmadoId: negocio.id });
  await t.db.update(colmados).set({ ownerUserId: d.id }).where(eq(colmados.id, negocio.id));
  await createUser(t.db, { idPrefix: "admin", email: "plataforma@delywa.test", password: "plataforma-clave-1", firstName: "Ana", role: "platform_admin" });
  dueno = await login("regalo@delywa.test", "regalo-clave-123");
  admin = await login("plataforma@delywa.test", "plataforma-clave-1");
}, 60_000);
afterAll(async () => { await t?.dispose(); });

describe("datosCortesia (regla pura)", () => {
  const ahora = new Date("2026-12-15T12:00:00Z");
  it("dar Cortesía exige motivo", () => {
    expect(datosCortesia({ cortesia: true }, { cortesia: false }, "ana", ahora)).toEqual({ error: expect.stringContaining("motivo") });
  });
  it("rechaza un motivo inventado", () => {
    expect(datosCortesia({ cortesia: true, cortesiaMotivo: "porque sí" }, { cortesia: false }, "ana", ahora)).toEqual({ error: expect.stringContaining("no válido") });
  });
  it("con motivo anota quién y cuándo y la deja activa", () => {
    const r = datosCortesia({ cortesia: true, cortesiaMotivo: "piloto" }, { cortesia: false }, "ana", ahora) as any;
    expect(r.datos).toMatchObject({ cortesia: true, cortesiaMotivo: "piloto", cortesiaPor: "ana", cortesiaDesde: ahora, estadoSuscripcion: "activa" });
  });
  it("quien ya la tenía no necesita motivo y no pierde quién ni cuándo", () => {
    const r = datosCortesia({ cortesia: true }, { cortesia: true }, "otro", ahora) as any;
    expect(r.datos.cortesia).toBe(true);
    expect("cortesiaPor" in r.datos).toBe(false);
    expect("cortesiaDesde" in r.datos).toBe(false);
  });
  it("quitarla limpia motivo, revisión, quién y cuándo", () => {
    const r = datosCortesia({ cortesia: false }, { cortesia: true }, "ana", ahora) as any;
    expect(r.datos).toEqual({ cortesia: false, cortesiaMotivo: null, cortesiaRevision: null, cortesiaPor: null, cortesiaDesde: null });
  });
  it("una fecha de revisión inválida da error", () => {
    expect(datosCortesia({ cortesia: true, cortesiaMotivo: "demo", cortesiaRevision: "no-es-fecha" }, { cortesia: false }, "ana", ahora)).toEqual({ error: expect.stringContaining("fecha") });
  });
});

describe("Cortesía por la API", () => {
  it("el dueño no puede dársela a sí mismo", async () => {
    await dueno.request("PATCH", `/api/colmados/${negocio.id}`, { cortesia: true, cortesiaMotivo: "regalo" });
    const [fila] = await t.db.select().from(colmados).where(eq(colmados.id, negocio.id));
    expect(fila.cortesia).toBe(false);
  });

  it("la plataforma sin motivo recibe 400 y nada cambia", async () => {
    const r = await admin.request("PATCH", `/api/colmados/${negocio.id}`, { cortesia: true });
    expect(r.status).toBe(400);
    expect((await t.db.select().from(colmados).where(eq(colmados.id, negocio.id)))[0].cortesia).toBe(false);
  });

  it("con motivo la activa, anota quién y cuándo, y da todas las funciones", async () => {
    const r = await admin.request("PATCH", `/api/colmados/${negocio.id}`, { cortesia: true, cortesiaMotivo: "demo", cortesiaRevision: "2026-12-20" });
    expect(r.status).toBe(200);
    expect(r.json.cortesia).toBe(true);
    expect(r.json.cortesiaMotivo).toBe("demo");
    expect(r.json.cortesiaPor).toBe("plataforma@delywa.test");
    expect(r.json.cortesiaDesde).toBeTruthy();
    const plan = await planDe(t.db, negocio.id);
    expect(plan.cortesia).toBe(true);
    expect(plan.todo).toBe(true);
  });

  it("el dueño ve que tiene Cortesía pero no el motivo ni quién la dio", async () => {
    const r = await dueno.request("GET", `/api/colmados/${negocio.id}`);
    expect(r.status).toBe(200);
    expect(r.json.cortesia).toBe(true);
    expect("cortesiaMotivo" in r.json).toBe(false);
    expect("cortesiaPor" in r.json).toBe(false);
    expect("cortesiaDesde" in r.json).toBe(false);
    expect("cortesiaRevision" in r.json).toBe(false);
  });

  it("Salud la cuenta y avisa cuando llega su fecha de revisión", async () => {
    await t.db.update(colmados).set({ cortesiaRevision: new Date(Date.now() - 86_400_000) }).where(eq(colmados.id, negocio.id));
    const r = await admin.request("GET", "/api/admin/salud");
    expect(r.json.cortesia).toEqual({ total: 1, porRevisar: 1 });
    expect(r.json.avisos.some((a: string) => a.includes("Cortesía"))).toBe(true);
  });

  it("quitarla devuelve el negocio a su plan y limpia los datos", async () => {
    const r = await admin.request("PATCH", `/api/colmados/${negocio.id}`, { cortesia: false });
    expect(r.status).toBe(200);
    const [fila] = await t.db.select().from(colmados).where(eq(colmados.id, negocio.id));
    expect(fila.cortesia).toBe(false);
    expect(fila.cortesiaMotivo).toBeNull();
    expect(fila.cortesiaPor).toBeNull();
    expect((await planDe(t.db, negocio.id)).cortesia).toBe(false);
  });
});

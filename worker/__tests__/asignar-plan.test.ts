// @vitest-environment node
// La plataforma le da un plan a un negocio con el plan vencido: empieza hoy y sale del modo limitado.
// D1 local en memoria y datos inventados: nunca se toca la base real.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { colmados, planes } from "@shared/schema";
import { createTestApp } from "./helpers";
import { createUser } from "../storage/users";

const DIA = 86_400_000;
let t: Awaited<ReturnType<typeof createTestApp>>;
let admin: ReturnType<Awaited<ReturnType<typeof createTestApp>>["client"]>;
let gratis: typeof planes.$inferSelect, full: typeof planes.$inferSelect;
let vencido: typeof colmados.$inferSelect;

beforeAll(async () => {
  t = await createTestApp();
  const todos = await t.db.select().from(planes);
  gratis = todos.find((p) => p.esTrial)!;
  full = todos.find((p) => !p.esTrial && Number(p.precioMensual) > 0)!;
  const hace20 = new Date(Date.now() - 20 * DIA);
  [vencido] = await t.db.insert(colmados).values({
    nombre: "Colmado Vencido", slug: "colmado-vencido", whatsappNumero: "18094770001", direccion: "Calle 1",
    planId: gratis.id, fechaInicioPlan: new Date(Date.now() - 34 * DIA), fechaVencimiento: hace20, estadoSuscripcion: "suspendida", estado: "activo",
  }).returning();
  await createUser(t.db, { idPrefix: "admin", email: "plan-admin@delywa.test", password: "plataforma-clave-1", firstName: "Ana", role: "platform_admin" });
  admin = t.client();
  expect((await admin.request("POST", "/api/auth/login", { username: "plan-admin@delywa.test", password: "plataforma-clave-1" })).status).toBe(200);
}, 60_000);
afterAll(async () => { await t?.dispose(); });

describe("asignar plan desde Plataforma", () => {
  it("guardar sin cambiar de plan no le alarga nada", async () => {
    const r = await admin.request("PATCH", `/api/colmados/${vencido.id}`, { nombre: "Colmado Vencido", planId: gratis.id, fechaVencimiento: vencido.fechaVencimiento!.toISOString() });
    expect(r.status).toBe(200);
    const [c] = await t.db.select().from(colmados).where(eq(colmados.id, vencido.id));
    expect(c.estadoSuscripcion).toBe("suspendida");
    expect(c.fechaVencimiento!.getTime()).toBe(vencido.fechaVencimiento!.getTime());
  });

  it("darle otro plan con la fecha vieja: empieza hoy, dura lo del plan y queda activo", async () => {
    const r = await admin.request("PATCH", `/api/colmados/${vencido.id}`, { planId: full.id, fechaVencimiento: vencido.fechaVencimiento!.toISOString() });
    expect(r.status).toBe(200);
    const [c] = await t.db.select().from(colmados).where(eq(colmados.id, vencido.id));
    expect(c.planId).toBe(full.id);
    expect(c.estadoSuscripcion).toBe("activa");
    const dias = Math.round((c.fechaVencimiento!.getTime() - Date.now()) / DIA);
    expect(dias).toBe(full.duracionDias);
    expect(Math.abs(c.fechaInicioPlan!.getTime() - Date.now())).toBeLessThan(60_000);
  });

  it("si la plataforma pone una fecha futura, se respeta", async () => {
    const en90 = new Date(Date.now() + 90 * DIA);
    await admin.request("PATCH", `/api/colmados/${vencido.id}`, { planId: gratis.id, fechaVencimiento: en90.toISOString() });
    const [c] = await t.db.select().from(colmados).where(eq(colmados.id, vencido.id));
    expect(c.planId).toBe(gratis.id);
    expect(c.fechaVencimiento!.getTime()).toBe(en90.getTime());
  });

  it("un plan que no existe se rechaza", async () => {
    expect((await admin.request("PATCH", `/api/colmados/${vencido.id}`, { planId: 9999 })).status).toBe(400);
  });

  it("Cortesía sobre un negocio vencido lo activa sin cambiarle el plan", async () => {
    await t.db.update(colmados).set({ fechaVencimiento: new Date(Date.now() - 20 * DIA), estadoSuscripcion: "suspendida" }).where(eq(colmados.id, vencido.id));
    const r = await admin.request("PATCH", `/api/colmados/${vencido.id}`, { planId: gratis.id, cortesia: true, cortesiaMotivo: "piloto" });
    expect(r.status).toBe(200);
    const [c] = await t.db.select().from(colmados).where(eq(colmados.id, vencido.id));
    expect(c.cortesia).toBe(true);
    expect(c.planId).toBe(gratis.id);
    expect(c.estadoSuscripcion).toBe("activa");
    // Con la fecha vieja todavía guardada, el panel no debe decir «Tu plan ha expirado».
    const sus = await admin.request("GET", `/api/colmados/${vencido.id}/suscripcion`);
    expect(sus.json).toMatchObject({ expirado: false, proximoAVencer: false, estadoSuscripcion: "activa" });
    expect(sus.json.vigente.cortesia).toBe(true);
  });

  it("el número de WhatsApp se guarda solo con dígitos y se valida", async () => {
    expect((await admin.request("PATCH", `/api/colmados/${vencido.id}`, { whatsappNumero: "+1 (878) 867-7087" })).status).toBe(200);
    const [c] = await t.db.select().from(colmados).where(eq(colmados.id, vencido.id));
    expect(c.whatsappNumero).toBe("18788677087");
    expect((await admin.request("PATCH", `/api/colmados/${vencido.id}`, { whatsappNumero: "123" })).status).toBe(400);
  });
});

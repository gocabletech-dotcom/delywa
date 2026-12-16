// @vitest-environment node
// ITBIS y propina configurables. D1 local en memoria y datos inventados: nunca se toca la base real.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FISCAL_POR_DEFECTO, calcularCargos, validarFiscal } from "@shared/fiscal";
import { createTestApp } from "./helpers";
import { createUser } from "../storage/users";

let t: Awaited<ReturnType<typeof createTestApp>>;
beforeAll(async () => {
  t = await createTestApp();
  await createUser(t.db, { idPrefix: "admin", email: "admin@delywa.test", password: "admin1234", firstName: "Ada", role: "platform_admin" });
}, 60_000);
afterAll(async () => { await t?.dispose(); });

describe("calcularCargos", () => {
  it("precio con ITBIS incluido: lo desglosa y el total no sube por él", () => {
    const r = calcularCargos(118, { tasaItbis: 18, preciosIncluyenItbis: true, propinaPorcentaje: 0 });
    expect(r).toEqual({ base: 100, itbis: 18, propina: 0, total: 118 });
  });
  it("precio sin ITBIS: lo suma al total", () => {
    const r = calcularCargos(100, { tasaItbis: 18, preciosIncluyenItbis: false, propinaPorcentaje: 0 });
    expect(r).toEqual({ base: 100, itbis: 18, propina: 0, total: 118 });
  });
  it("la propina se calcula sobre la base sin ITBIS", () => {
    const r = calcularCargos(118, { tasaItbis: 18, preciosIncluyenItbis: true, propinaPorcentaje: 10 });
    expect(r).toEqual({ base: 100, itbis: 18, propina: 10, total: 128 });
  });
  it("con tasa 0 (exento) no hay ITBIS", () => {
    expect(calcularCargos(250, { tasaItbis: 0, preciosIncluyenItbis: true, propinaPorcentaje: 0 })).toEqual({ base: 250, itbis: 0, propina: 0, total: 250 });
  });
  it("un subtotal negativo o inválido da cero", () => {
    expect(calcularCargos(-5, { tasaItbis: 18, preciosIncluyenItbis: false, propinaPorcentaje: 10 }).total).toBe(0);
    expect(calcularCargos(NaN, { tasaItbis: 18, preciosIncluyenItbis: false, propinaPorcentaje: 10 }).total).toBe(0);
  });
});

describe("validarFiscal", () => {
  it("acepta los valores por defecto", () => {
    expect("config" in validarFiscal(FISCAL_POR_DEFECTO)).toBe(true);
  });
  it("rechaza tasas fuera de 0 a 100 o que no son números", () => {
    expect(validarFiscal({ ...FISCAL_POR_DEFECTO, itbis: { general: 120, reducida: 16, exento: 0 } })).toHaveProperty("error");
    expect(validarFiscal({ ...FISCAL_POR_DEFECTO, itbis: { general: "18", reducida: 16, exento: 0 } })).toHaveProperty("error");
    expect(validarFiscal({ ...FISCAL_POR_DEFECTO, propina: { porcentaje: -1, tipos: [] } })).toHaveProperty("error");
  });
  it("quita tipos repetidos", () => {
    const r = validarFiscal({ ...FISCAL_POR_DEFECTO, propina: { porcentaje: 10, tipos: ["bar", " bar ", "restaurante"] } }) as any;
    expect(r.config.propina.tipos).toEqual(["bar", "restaurante"]);
  });
});

describe("Plataforma → Impuestos (API)", () => {
  it("solo la plataforma la ve o la cambia", async () => {
    expect((await t.client().request("GET", "/api/admin/fiscal")).status).toBe(401);
    expect((await t.client().request("PUT", "/api/admin/fiscal", FISCAL_POR_DEFECTO)).status).toBe(401);
  });

  it("empieza con los valores por defecto, se cambia, y anota quién y cuándo", async () => {
    const admin = t.client();
    await admin.request("POST", "/api/auth/login", { username: "admin@delywa.test", password: "admin1234" });
    let r = await admin.request("GET", "/api/admin/fiscal");
    expect(r.json.config.itbis.general).toBe(18);
    expect(r.json.personalizada).toBe(false);

    const nueva = { ...FISCAL_POR_DEFECTO, itbis: { general: 18, reducida: 16, exento: 0 }, propina: { porcentaje: 12, tipos: ["restaurante"] } };
    r = await admin.request("PUT", "/api/admin/fiscal", nueva);
    expect(r.status).toBe(200);
    r = await admin.request("GET", "/api/admin/fiscal");
    expect(r.json.config.propina.porcentaje).toBe(12);
    expect(r.json.config.propina.tipos).toEqual(["restaurante"]);
    expect(r.json.config.actualizadoPor).toBe("admin@delywa.test");
    expect(r.json.config.actualizadoEn).toBeTruthy();
    expect(r.json.personalizada).toBe(true);
  });

  it("rechaza valores inválidos y no cambia nada", async () => {
    const admin = t.client();
    await admin.request("POST", "/api/auth/login", { username: "admin@delywa.test", password: "admin1234" });
    const r = await admin.request("PUT", "/api/admin/fiscal", { ...FISCAL_POR_DEFECTO, itbis: { general: 500, reducida: 16, exento: 0 } });
    expect(r.status).toBe(400);
    expect((await admin.request("GET", "/api/admin/fiscal")).json.config.propina.porcentaje).toBe(12);
  });

  it("no aparece en la lista general de configuración", async () => {
    const admin = t.client();
    await admin.request("POST", "/api/auth/login", { username: "admin@delywa.test", password: "admin1234" });
    const r = await admin.request("GET", "/api/configuracion");
    expect(r.status).toBe(200);
    const claves = JSON.stringify(r.json);
    expect(claves.includes("fiscal:")).toBe(false);
  });
});

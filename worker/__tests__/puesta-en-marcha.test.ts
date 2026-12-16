// @vitest-environment node
// Pruebas con D1 local en memoria y datos inventados: nunca se toca la base real.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestApp } from "./helpers";
import { createUser } from "../storage/users";
import { PASOS } from "../routes/puesta-en-marcha";

let t: Awaited<ReturnType<typeof createTestApp>>;

beforeAll(async () => {
  t = await createTestApp();
  await createUser(t.db, { idPrefix: "admin", email: "admin@delywa.test", password: "admin1234", firstName: "Ada", role: "platform_admin" });
}, 60_000);
afterAll(async () => { await t?.dispose(); });

describe("Puesta en marcha", () => {
  it("solo la ve el administrador de plataforma", async () => {
    expect((await t.client().request("GET", "/api/admin/puesta-en-marcha")).status).toBe(401);
    expect((await t.client().request("PUT", "/api/admin/puesta-en-marcha/turnstile", { hecho: true })).status).toBe(401);
  });

  it("lista todos los pasos pendientes al principio", async () => {
    const admin = t.client();
    await admin.request("POST", "/api/auth/login", { username: "admin@delywa.test", password: "admin1234" });
    const r = await admin.request("GET", "/api/admin/puesta-en-marcha");
    expect(r.status).toBe(200);
    const d = r.json as any;
    expect(d.pasos).toHaveLength(PASOS.length);
    expect(d.pasos.every((p: any) => p.hecho === false)).toBe(true);
    expect(d.hechos).toBe(0);
    expect(d.total).toBe(PASOS.filter((p) => !p.opcional).length);
  });

  it("marca y desmarca un paso, guardando quién y cuándo", async () => {
    const admin = t.client();
    await admin.request("POST", "/api/auth/login", { username: "admin@delywa.test", password: "admin1234" });
    const marcado = await admin.request("PUT", "/api/admin/puesta-en-marcha/turnstile", { hecho: true });
    expect(marcado.status).toBe(200);
    expect((marcado.json as any).hecho).toBe(true);
    let d = (await admin.request("GET", "/api/admin/puesta-en-marcha")).json as any;
    const paso = d.pasos.find((p: any) => p.id === "turnstile");
    expect(paso.hecho).toBe(true);
    expect(paso.por).toBe("admin@delywa.test");
    expect(paso.fecha).toBeTruthy();
    expect(d.hechos).toBe(1);

    await admin.request("PUT", "/api/admin/puesta-en-marcha/turnstile", { hecho: false });
    d = (await admin.request("GET", "/api/admin/puesta-en-marcha")).json as any;
    expect(d.pasos.find((p: any) => p.id === "turnstile").hecho).toBe(false);
    expect(d.hechos).toBe(0);
  });

  it("rechaza pasos inventados y valores que no son sí o no", async () => {
    const admin = t.client();
    await admin.request("POST", "/api/auth/login", { username: "admin@delywa.test", password: "admin1234" });
    expect((await admin.request("PUT", "/api/admin/puesta-en-marcha/no-existe", { hecho: true })).status).toBe(404);
    expect((await admin.request("PUT", "/api/admin/puesta-en-marcha/turnstile", { hecho: "si" })).status).toBe(400);
  });
});

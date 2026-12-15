// @vitest-environment node
// 2FA obligatorio para la cuenta de plataforma (EXIGIR_DOS_PASOS = "1"). Base local, datos inventados.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestApp } from "./helpers";
import { createUser } from "../storage/users";
import { codigoEn, pasoActual } from "../lib/dos-pasos";
import { instalarSecretos } from "../lib/secretos";

let t: Awaited<ReturnType<typeof createTestApp>>;
const ADMIN = { email: "oblig@delywa.test", password: "plataforma-oblig-1" };

beforeAll(async () => {
  t = await createTestApp();
  (t.env as any).DELYWA_CLAVE_MAESTRA = "clave-maestra-oblig";
  instalarSecretos("clave-maestra-oblig");
  await createUser(t.db, { idPrefix: "admin", email: ADMIN.email, password: ADMIN.password, firstName: "Plata", role: "platform_admin" });
}, 60_000);
afterAll(async () => { instalarSecretos(undefined); (t.env as any).EXIGIR_DOS_PASOS = undefined; await t.dispose(); });

describe("verificación en dos pasos obligatoria para la plataforma", () => {
  it("sin la obligación, la cuenta opera como siempre", async () => {
    const a = t.client();
    await a.request("POST", "/api/auth/login", { username: ADMIN.email, password: ADMIN.password });
    expect((await a.request("GET", "/api/admin/privacidad")).status).toBe(200);
  });

  it("con la obligación, entra y puede activarla, pero no opera hasta tenerla", async () => {
    (t.env as any).EXIGIR_DOS_PASOS = "1";
    const a = t.client();
    expect((await a.request("POST", "/api/auth/login", { username: ADMIN.email, password: ADMIN.password })).status).toBe(200);
    expect((await a.request("GET", "/api/auth/dos-pasos")).json).toMatchObject({ obligatorio: true, activo: false });
    const bloqueado = await a.request("GET", "/api/admin/privacidad");
    expect(bloqueado.status).toBe(403);
    expect(bloqueado.json.requiereDosPasos).toBe(true);

    const secreto = (await a.request("POST", "/api/auth/dos-pasos/iniciar")).json.secreto as string;
    expect((await a.request("POST", "/api/auth/dos-pasos/activar", { codigo: codigoEn(secreto, pasoActual()) })).status).toBe(200);
    expect((await a.request("GET", "/api/admin/privacidad")).status).toBe(200);
  });

  it("no afecta a quien no es de plataforma", async () => {
    (t.env as any).EXIGIR_DOS_PASOS = "1";
    await createUser(t.db, { idPrefix: "owner", email: "duena-oblig@delywa.test", password: "duena-oblig-1", firstName: "Duna", role: "colmado_owner" });
    const o = t.client();
    await o.request("POST", "/api/auth/login", { username: "duena-oblig@delywa.test", password: "duena-oblig-1" });
    expect((await o.request("GET", "/api/auth/dos-pasos")).json).toMatchObject({ obligatorio: false });
  });
});

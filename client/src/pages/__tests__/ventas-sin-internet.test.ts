import { beforeEach, describe, expect, it, vi } from "vitest";
import { agregarPendiente, leerPendientes, nuevoIdLocal, quitarPendiente, reintentarPendiente, subirPendientes } from "@/lib/ventas-sin-internet";

const venta = (id: string, total = 100) => ({ idLocal: id, colmadoId: 7, vendidoEn: 1_790_000_000_000, total, cuerpo: { metodoPago: "efectivo", items: [{ nombre: "Pan", precio: total, cantidad: 1 }] } });
const resp = (status: number, cuerpo: unknown = {}) => new Response(JSON.stringify(cuerpo), { status });

describe("ventas de mostrador sin internet", () => {
  beforeEach(() => localStorage.clear());

  it("cada venta tiene su propio id", () => {
    expect(nuevoIdLocal()).not.toBe(nuevoIdLocal());
    expect(nuevoIdLocal()).toMatch(/^[A-Za-z0-9-]{8,64}$/);
  });

  it("se guardan en el aparato y se suben en orden con su id, su hora y la marca de sin internet", async () => {
    agregarPendiente(venta("venta-0001"));
    agregarPendiente(venta("venta-0002", 50));
    const fetcher = vi.fn(async () => resp(201, { pedidoId: 1 }));
    const r = await subirPendientes(fetcher as unknown as typeof fetch);
    expect(r).toEqual({ subidas: 2, rechazadas: 0, quedan: 0 });
    const cuerpos = fetcher.mock.calls.map((c: any[]) => JSON.parse(c[1].body));
    expect(cuerpos.map((c) => c.idLocal)).toEqual(["venta-0001", "venta-0002"]);
    expect(cuerpos[0]).toMatchObject({ sinConexion: true, vendidoEn: 1_790_000_000_000, metodoPago: "efectivo" });
    expect(fetcher.mock.calls[0][0]).toBe("/api/colmados/7/mostrador");
  });

  it("sin señal se detiene y no pierde nada; una ya guardada (yaEstaba) sale de la lista", async () => {
    agregarPendiente(venta("venta-0003"));
    agregarPendiente(venta("venta-0004"));
    const sinRed = vi.fn(async () => { throw new TypeError("Failed to fetch"); });
    expect((await subirPendientes(sinRed as unknown as typeof fetch)).quedan).toBe(2);
    expect(sinRed).toHaveBeenCalledTimes(1);
    const yaEstaba = vi.fn(async () => resp(200, { pedidoId: 9, yaEstaba: true }));
    expect((await subirPendientes(yaEstaba as unknown as typeof fetch)).quedan).toBe(0);
  });

  it("si el servidor la rechaza queda marcada con el motivo; un error del servidor se reintenta más tarde", async () => {
    agregarPendiente(venta("venta-0005"));
    agregarPendiente(venta("venta-0006"));
    const caido = vi.fn(async () => resp(503));
    expect((await subirPendientes(caido as unknown as typeof fetch)).quedan).toBe(2);
    expect(leerPendientes().every((v) => v.estado === "pendiente")).toBe(true);
    const rechaza = vi.fn(async () => resp(402, { error: "Tu plan terminó" }));
    const r = await subirPendientes(rechaza as unknown as typeof fetch);
    expect(r.rechazadas).toBe(2);
    expect(leerPendientes()[0]).toMatchObject({ estado: "rechazada", error: "Tu plan terminó" });
    reintentarPendiente("venta-0005");
    expect(leerPendientes().find((v) => v.idLocal === "venta-0005")!.estado).toBe("pendiente");
    quitarPendiente("venta-0006");
    expect(leerPendientes().map((v) => v.idLocal)).toEqual(["venta-0005"]);
  });

  it("nunca sube dos veces a la vez", async () => {
    agregarPendiente(venta("venta-0007"));
    let soltar: () => void = () => {};
    const lento = vi.fn(() => new Promise<Response>((ok) => { soltar = () => ok(resp(201)); }));
    const a = subirPendientes(lento as unknown as typeof fetch);
    const b = subirPendientes(lento as unknown as typeof fetch);
    await Promise.resolve();
    soltar();
    await Promise.all([a, b]);
    expect(lento).toHaveBeenCalledTimes(1);
  });
});

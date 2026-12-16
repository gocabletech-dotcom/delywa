import { describe, expect, it } from "vitest";
import { ocultarCuentas, pareceCuentaBancaria, textoTransferenciaWhatsApp } from "../lib/politica-meta";

describe("política de Meta: números de cuenta", () => {
  it("tapa el número de cuenta y deja el resto del mensaje", () => {
    const t = ocultarCuentas("Banco Popular: 812345678 (Ahorros)\nCuenta: 9600123456 BHD");
    expect(t).not.toMatch(/812345678|9600123456/);
    expect(t).toContain("Banco Popular");
  });

  it("no toca teléfonos, totales ni números de pedido", () => {
    const t = "Pedido #3 · Total: RD$1,250 · Llámanos al 809-555-1234";
    expect(ocultarCuentas(t)).toBe(t);
    expect(pareceCuentaBancaria(t)).toBe(false);
  });

  it("el texto de transferencia nombra los bancos sin números", () => {
    const t = textoTransferenciaWhatsApp([{ nombre: "Banreservas" }, { nombre: "Popular" }], "https://delywa.com/pedir/x");
    expect(t).toContain("Banreservas, Popular");
    expect(t).toContain("https://delywa.com/pedir/x");
    expect(t).not.toMatch(/\d{6,}/);
  });
});

describe("baja (STOP)", () => {
  it("reconoce el pedido de no recibir mensajes, sin confundirlo con cancelar un pedido", async () => {
    const { pideBaja } = await import("../lib/politica-meta");
    for (const t of ["STOP", "Stop.", "darme de baja", "No me escriban más"]) expect(pideBaja(t)).toBe(true);
    for (const t of ["cancela el pedido", "no quiero el queso", "para mañana", "baja el volumen del radio"]) expect(pideBaja(t)).toBe(false);
  });
});

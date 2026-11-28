import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import MiPlan from "@/components/negocio/MiPlan";

const plan = { id: 2, nombre: "Colmado", slug: "basico", precioMensual: "9.99", precioAnual: "109.89", precioCobro: 9.99, precioCobroAnual: 109.89, moneda: "USD", esTrial: false, funciones: ["ia"], limiteDeliveries: 2, limitePedidosDiarios: 100, visible: true };
const datos = {
  plan, planes: [plan], vigente: { nombre: "Colmado", funciones: ["ia"], todo: false, cortesia: false },
  diasRestantes: 20, proximoAVencer: false, expirado: false, estadoSuscripcion: "activa", fechaVencimiento: "2026-12-20T00:00:00Z", usoPedidos: null,
  pago: { activo: true, modo: "prueba", puedePagar: true, esSucursal: false, suscripcion: { planId: 2, estado: "activa", periodo: "mes", cancelaAlFinal: false, fechaFin: "2026-12-20T00:00:00Z", conTarjeta: true } },
};

describe("Mi plan", () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it("pasa de «Cargando» al plan sin romperse, y al cancelar pide el motivo y lo manda", async () => {
    const llamadas: Array<{ url: string; body?: string }> = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      llamadas.push({ url, body: init?.body as string | undefined });
      if (url.endsWith("/suscripcion")) return new Response(JSON.stringify(datos));
      return new Response(JSON.stringify({ ok: true, cancelaAlFinal: true }));
    }));
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={qc}><MiPlan colmadoId={7} /></QueryClientProvider>);
    expect(screen.getByText(/Cargando tu plan/)).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId("mi-plan")).toBeTruthy());
    fireEvent.click(screen.getByTestId("button-cancelar-plan"));
    expect(screen.getByTestId("encuesta-cancelar")).toBeTruthy();
    fireEvent.click(screen.getByTestId("motivo-unused"));
    fireEvent.change(screen.getByTestId("comentario-cancelar"), { target: { value: "Cerré por reparación" } });
    fireEvent.click(screen.getByTestId("confirmar-cancelar-plan"));
    await waitFor(() => expect(llamadas.some((l) => l.url.endsWith("/plan/cancelar"))).toBe(true));
    const cuerpo = JSON.parse(llamadas.find((l) => l.url.endsWith("/plan/cancelar"))!.body!);
    expect(cuerpo).toEqual({ motivo: "unused", comentario: "Cerré por reparación" });
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BuzonSection } from "@/components/admin/BuzonSection";

// Datos inventados; nada de producción.
let enviados: any[] = [];
const msg = { id: 5, hilo: "h1", de: "ana@cliente.test", deNombre: "Ana", para: "soporte@delywa.com", asunto: "Mi pedido", resumen: "No llegó", leido: false, fecha: "2026-12-16T12:00:00Z", texto: "No llegó mi pedido", carpeta: "entrada" };

beforeEach(() => {
  enviados = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });
    if (init?.method === "POST" && url.includes("/buzon/enviar")) { enviados.push(JSON.parse(String(init.body))); return json({ id: 9 }, 201); }
    if (url.includes("/buzon/mensajes/5")) return json({ mensaje: msg, hilo: [msg] });
    if (url.includes("/buzon/mensajes")) return json({ mensajes: [msg] });
    return json({ dominio: "delywa.com", cuentas: [{ id: 1, direccion: "soporte", nombre: "Soporte", activa: true, copia: null, sinLeer: 1 }] });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const ver = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BuzonSection /></QueryClientProvider>);

describe("Buzón de la plataforma", () => {
  it("muestra la cuenta con sus correos sin leer y el dominio configurable", async () => {
    ver();
    await waitFor(() => screen.getByTestId("cuenta-soporte"));
    expect(screen.getByTestId("cuenta-soporte").textContent).toContain("soporte@delywa.com");
    expect(screen.getByTestId("cuenta-soporte").textContent).toContain("1");
    expect(screen.getByTestId("input-buzon-dominio")).toBeTruthy();
  });

  it("abre un correo y lo contesta a quien lo mandó", async () => {
    ver();
    await waitFor(() => screen.getByTestId("mensaje-5"));
    fireEvent.click(screen.getByTestId("mensaje-5"));
    await waitFor(() => screen.getByTestId("input-respuesta"));
    expect(screen.getByTestId("detalle-mensaje").textContent).toContain("No llegó mi pedido");
    fireEvent.change(screen.getByTestId("input-respuesta"), { target: { value: "Ya lo revisamos" } });
    fireEvent.click(screen.getByTestId("btn-enviar-respuesta"));
    await waitFor(() => expect(enviados.length).toBe(1));
    expect(enviados[0]).toMatchObject({ cuenta: 1, para: "ana@cliente.test", asunto: "Re: Mi pedido", cuerpo: "Ya lo revisamos", respondeA: 5 });
  });
});

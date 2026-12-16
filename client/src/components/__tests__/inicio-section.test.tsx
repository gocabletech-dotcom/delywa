import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { InicioSection } from "@/components/admin/InicioSection";

// Datos inventados; nada de producción.
const resumen = {
  negocios: { activo: 7, pendiente_revision: 2 },
  pedidos: { ultimas24h: 5, ultimos7d: 31, vendido7d: 12500 },
  sinPedidos14d: [{ id: 1 }],
  porVencerSinTarjeta: [{ id: 2 }, { id: 3 }],
  errores: { ultimas24h: 0 },
  respaldo: { dia: "2026-12-15", estado: "ok" },
  avisos: [],
};

function ver(onIr: (s: string) => void) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><InicioSection onIr={onIr} /></QueryClientProvider>);
}

describe("Inicio de la plataforma", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(resumen), { status: 200, headers: { "Content-Type": "application/json" } })));
  });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it("muestra las cifras y el último respaldo", async () => {
    ver(() => {});
    await waitFor(() => expect(screen.getByTestId("seccion-inicio")).toBeTruthy());
    expect(screen.getByText("negocios activos")).toBeTruthy();
    expect(screen.getByText("7")).toBeTruthy();
    expect(screen.getByText("✅ Todo en orden.")).toBeTruthy();
    expect(screen.getByText(/2026-12-15 · ok/)).toBeTruthy();
  });

  it("los atajos llevan a la sección pedida", async () => {
    const ir = vi.fn();
    ver(ir);
    await waitFor(() => screen.getByTestId("atajo-planes"));
    fireEvent.click(screen.getByTestId("atajo-planes"));
    expect(ir).toHaveBeenCalledWith("planes");
  });
});

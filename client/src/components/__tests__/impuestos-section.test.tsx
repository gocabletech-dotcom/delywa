import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FISCAL_POR_DEFECTO } from "@shared/fiscal";
import { ImpuestosSection } from "@/components/admin/ImpuestosSection";

// Datos inventados; nada de producción.
let guardado: any = null;

beforeEach(() => {
  guardado = null;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const json = (o: unknown) => new Response(JSON.stringify(o), { status: 200, headers: { "Content-Type": "application/json" } });
    if (url.includes("/api/tipos-negocio")) return json([{ slug: "restaurante", nombre: "Restaurante" }, { slug: "colmado", nombre: "Colmado" }]);
    if (init?.method === "PUT") { guardado = JSON.parse(String(init.body)); return json({ config: guardado }); }
    return json({ config: { ...FISCAL_POR_DEFECTO, propina: { porcentaje: 10, tipos: ["restaurante"] } }, porDefecto: FISCAL_POR_DEFECTO, personalizada: false });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function ver() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><ImpuestosSection /></QueryClientProvider>);
}

describe("Impuestos de la plataforma", () => {
  it("avisa que todavía no se suma a los pedidos", async () => {
    ver();
    await waitFor(() => screen.getByTestId("aviso-impuestos"));
    expect(screen.getByTestId("aviso-impuestos").textContent).toContain("todavía no se suman a los pedidos");
  });

  it("la calculadora desglosa el ITBIS incluido y la propina", async () => {
    ver();
    await waitFor(() => screen.getByTestId("resultado-prueba"));
    fireEvent.change(screen.getByTestId("input-prueba-monto"), { target: { value: "118" } });
    expect(screen.getByTestId("prueba-itbis").textContent).toContain("18.00");
    expect(screen.getByTestId("prueba-propina").textContent).toContain("10.00");
    expect(screen.getByTestId("prueba-total").textContent).toContain("128.00");
  });

  it("al cambiar la tasa y guardar, manda lo nuevo", async () => {
    ver();
    await waitFor(() => screen.getByTestId("input-itbis-general"));
    fireEvent.change(screen.getByTestId("input-itbis-general"), { target: { value: "20" } });
    fireEvent.click(screen.getByTestId("tipo-propina-colmado"));
    fireEvent.click(screen.getByTestId("boton-guardar-impuestos"));
    await waitFor(() => expect(guardado).not.toBeNull());
    expect(guardado.itbis.general).toBe(20);
    expect(guardado.propina.tipos).toEqual(["restaurante", "colmado"]);
  });
});

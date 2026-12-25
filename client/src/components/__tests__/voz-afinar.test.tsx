import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { VozAfinar } from "../negocio/VozAfinar";

const resumen = { dias: 7, entendidas: 8, noEntendidas: 2, porcentaje: 80, frases: [{ id: 5, frase: "dale pa'lla", veces: 3 }] };
let ajustes: { aprender: boolean; jerga: Array<{ dicho: string; significa: string }> };
let llamadas: Array<{ url: string; method: string; body?: string }>;

function montar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><VozAfinar colmadoId={1} /></QueryClientProvider>);
}

describe("VozAfinar", () => {
  beforeEach(() => {
    ajustes = { aprender: true, jerga: [{ dicho: "la fría", significa: "presidente grande" }] };
    llamadas = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method || "GET";
      llamadas.push({ url, method, body: init?.body as string | undefined });
      if (method === "PUT") { ajustes = { ...ajustes, ...JSON.parse(init!.body as string) }; return { ok: true, json: async () => ajustes }; }
      return { ok: true, json: async () => (url.endsWith("/resumen") ? resumen : ajustes) };
    }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("muestra el porcentaje y las frases que no entendió", async () => {
    montar();
    await waitFor(() => expect(screen.getByTestId("voz-porcentaje").textContent).toBe("80%"));
    expect(screen.getByTestId("voz-frases-fallidas").textContent).toContain("dale pa'lla");
    expect(screen.getByTestId("voz-frases-fallidas").textContent).toContain("3 veces");
  });
  it("«Enseñar» pasa la frase a la jerga y se guarda al momento", async () => {
    montar();
    await waitFor(() => screen.getByTestId("btn-ensenar-5"));
    fireEvent.click(screen.getByTestId("btn-ensenar-5"));
    expect((screen.getByTestId("input-jerga-dicho") as HTMLInputElement).value).toBe("dale pa'lla");
    fireEvent.change(screen.getByTestId("input-jerga-significa"), { target: { value: "está listo" } });
    fireEvent.click(screen.getByTestId("btn-agregar-jerga"));
    await waitFor(() => expect(llamadas.some((l) => l.method === "PUT")).toBe(true));
    expect(JSON.parse(llamadas.find((l) => l.method === "PUT")!.body!).jerga).toEqual([{ dicho: "la fría", significa: "presidente grande" }, { dicho: "dale pa'lla", significa: "está listo" }]);
    await waitFor(() => expect(screen.getByTestId("jerga-1").textContent).toContain("está listo"));
  });
  it("se puede quitar una frase de la jerga", async () => {
    montar();
    await waitFor(() => screen.getByTestId("btn-quitar-jerga-0"));
    fireEvent.click(screen.getByTestId("btn-quitar-jerga-0"));
    await waitFor(() => expect(JSON.parse(llamadas.find((l) => l.method === "PUT")!.body!).jerga).toEqual([]));
  });
  it("apagar el aprendizaje se guarda al momento", async () => {
    montar();
    await waitFor(() => screen.getByTestId("check-voz-aprender"));
    fireEvent.click(screen.getByTestId("check-voz-aprender"));
    await waitFor(() => expect(JSON.parse(llamadas.find((l) => l.method === "PUT")!.body!)).toEqual({ aprender: false }));
  });
});

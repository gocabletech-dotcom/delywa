import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { BarraVoz } from "@/components/negocio/BarraVoz";
import type { PedidoVoz } from "@shared/voz";

// Pedidos y frases inventados. El navegador se simula: no se usa ningún micrófono ni voz reales.
const pedidos: PedidoVoz[] = [
  { id: 10, clienteNombre: "Ana", productos: JSON.stringify([{ nombre: "pollo", cantidad: 2 }]), total: "0", totalConfirmado: null, tipoEntrega: "delivery", estado: "pendiente" },
  { id: 11, clienteNombre: "Pedro", productos: JSON.stringify([{ nombre: "arroz", cantidad: 1 }]), total: "0", totalConfirmado: "300", tipoEntrega: "pickup", estado: "listo" },
];
let dicho: string[] = [];
let reconocedor: any;

class ReconocimientoFalso {
  lang = ""; interimResults = false; continuous = false; maxAlternatives = 1;
  onresult: any; onend: any; onerror: any;
  constructor() { reconocedor = this; }
  start() {}
  stop() { this.onend?.(); }
  abort() {}
}

beforeEach(() => {
  dicho = [];
  (window as any).SpeechRecognition = ReconocimientoFalso;
  (window as any).SpeechSynthesisUtterance = class { text: string; constructor(t: string) { this.text = t; } };
  Object.defineProperty(window, "speechSynthesis", { configurable: true, value: { speak: (u: any) => { dicho.push(u.text); u.onend?.(); }, cancel: () => {}, getVoices: () => [] } });
});
afterEach(() => { cleanup(); delete (window as any).SpeechRecognition; });

function ver(onEnfocar = vi.fn(), enfocadoId: number | null = null) {
  render(<BarraVoz colmadoId={1} pedidos={pedidos} moneda="RD$" enfocadoId={enfocadoId} onEnfocar={onEnfocar} />);
  return onEnfocar;
}

describe("Barra de voz", () => {
  it("empieza cerrada y solo muestra el micrófono", () => {
    ver();
    expect(screen.getByTestId("btn-microfono")).toBeTruthy();
    expect(screen.queryByTestId("panel-voz")).toBeNull();
  });

  it("una sugerencia equivale a decirla: lee el primer pedido, lo enfoca y lo dice en voz alta", async () => {
    const enfocar = ver();
    fireEvent.click(screen.getByTestId("btn-microfono"));
    fireEvent.click(screen.getByText("Lee los pendientes"));
    await waitFor(() => screen.getByTestId("respuesta-voz"));
    expect(screen.getByTestId("respuesta-voz").textContent).toContain("Pedido 10 de Ana");
    expect(enfocar).toHaveBeenCalledWith(10);
    expect(dicho[0]).toContain("Pedido 10 de Ana");
  });

  it("al hablar muestra lo que oyó y lo ejecuta al terminar", async () => {
    const enfocar = ver();
    fireEvent.click(screen.getByTestId("btn-microfono"));
    expect(screen.getByTestId("estado-voz").textContent).toContain("Te escucho");
    act(() => { reconocedor.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: "léeme el pedido 11" }], { isFinal: true })] }); });
    expect(screen.getByTestId("subtitulo-voz").textContent).toContain("léeme el pedido 11");
    act(() => { reconocedor.onend(); });
    await waitFor(() => expect(enfocar).toHaveBeenCalledWith(11));
    expect(screen.getByTestId("respuesta-voz").textContent).toContain("Lo recogen en el negocio");
    expect(dicho.at(-1)).toContain("Total, 300 pesos");
  });

  it("si no entiende, lo dice y no enfoca nada", async () => {
    const enfocar = ver();
    fireEvent.click(screen.getByTestId("btn-microfono"));
    act(() => { reconocedor.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: "cancela el pedido 10" }], { isFinal: true })] }); });
    act(() => { reconocedor.onend(); });
    await waitFor(() => screen.getByTestId("respuesta-voz"));
    expect(screen.getByTestId("respuesta-voz").textContent).toContain("No te entendí");
    expect(enfocar).toHaveBeenCalledWith(null);
  });

  it("avisa si no hay permiso de micrófono y se puede cerrar", async () => {
    ver();
    fireEvent.click(screen.getByTestId("btn-microfono"));
    act(() => { reconocedor.onerror({ error: "not-allowed" }); });
    expect(screen.getByTestId("error-voz").textContent).toContain("Permite el micrófono");
    fireEvent.click(screen.getByTestId("btn-cerrar-voz"));
    expect(screen.queryByTestId("panel-voz")).toBeNull();
  });
});

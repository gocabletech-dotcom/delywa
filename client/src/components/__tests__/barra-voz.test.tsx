import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { BarraVoz } from "@/components/negocio/BarraVoz";
import type { PedidoVoz } from "@shared/voz";

// Pedidos y frases inventados. El navegador se simula: no se usa ningún micrófono ni voz reales.
const pedidos: PedidoVoz[] = [
  { id: 10, clienteNombre: "Ana", productos: JSON.stringify([{ nombre: "pollo", cantidad: 2 }]), total: "0", totalConfirmado: null, tipoEntrega: "delivery", estado: "pendiente_confirmacion" },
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

function ver(onEnfocar = vi.fn(), enfocadoId: number | null = null, onAccion?: any) {
  render(<BarraVoz colmadoId={1} pedidos={pedidos} moneda="RD$" enfocadoId={enfocadoId} onEnfocar={onEnfocar} onAccion={onAccion} />);
  return onEnfocar;
}
/** Dice una frase como si se hablara al micrófono: toca, el navegador entrega el texto y termina. */
function hablar(frase: string) {
  fireEvent.click(screen.getByTestId("btn-microfono"));
  act(() => { reconocedor.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: frase }], { isFinal: true })] }); });
  act(() => { reconocedor.onend(); });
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
    act(() => { reconocedor.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: "cuánto cuesta el arroz" }], { isFinal: true })] }); });
    act(() => { reconocedor.onend(); });
    await waitFor(() => screen.getByTestId("respuesta-voz"));
    expect(screen.getByTestId("respuesta-voz").textContent).toContain("No te entendí");
    expect(enfocar).toHaveBeenCalledWith(null);
  });

  it("una orden de cancelar pregunta antes y no hace nada si no hay «sí»", async () => {
    const onAccion = vi.fn(async () => ({ ok: true }));
    ver(vi.fn(), null, onAccion);
    hablar("cancela el pedido 10");
    await waitFor(() => expect(screen.getByTestId("respuesta-voz").textContent).toBe("¿Cancelo el pedido 10 de Ana? Di sí o no."));
    expect(onAccion).not.toHaveBeenCalled();
  });

  it("una venta por voz trae el menú, lee el total y solo se registra después del «sí»", async () => {
    const onAccion = vi.fn(async () => ({ ok: true }));
    const traerDatos = vi.fn(async () => ({ menu: [{ id: 7, nombre: "Arroz", precio: "60", disponible: true, inventario: 10 }] }));
    render(<BarraVoz colmadoId={1} pedidos={pedidos} moneda="RD$" enfocadoId={null} onEnfocar={vi.fn()} onAccion={onAccion} traerDatos={traerDatos} />);
    hablar("véndele dos arroz");
    await waitFor(() => expect(screen.getByTestId("respuesta-voz").textContent).toContain("¿Registro la venta?"));
    expect(traerDatos).toHaveBeenCalledWith(["menu"]);
    expect(onAccion).not.toHaveBeenCalled();
    hablar("sí");
    await waitFor(() => expect(onAccion).toHaveBeenCalledTimes(1));
    expect(onAccion.mock.calls[0][0]).toMatchObject({ tipo: "venta", items: [{ menuProductoId: 7, cantidad: 2 }], metodo: "efectivo" });
  });

  it("si no se pueden traer los datos, lo dice y no hace nada", async () => {
    const onAccion = vi.fn(async () => ({ ok: true }));
    const traerDatos = vi.fn(async () => { throw new Error("sin red"); });
    render(<BarraVoz colmadoId={1} pedidos={pedidos} moneda="RD$" enfocadoId={null} onEnfocar={vi.fn()} onAccion={onAccion} traerDatos={traerDatos} />);
    hablar("véndele dos arroz");
    await waitFor(() => expect(screen.getByTestId("respuesta-voz").textContent).toContain("No pude leer el menú"));
    expect(onAccion).not.toHaveBeenCalled();
  });

  it("la jerga del negocio se entiende y el medidor recibe el resultado", async () => {
    const onResultado = vi.fn();
    render(<BarraVoz colmadoId={1} pedidos={pedidos} moneda="RD$" enfocadoId={null} onEnfocar={vi.fn()} jerga={[{ dicho: "dime to", significa: "lee los pendientes" }]} onResultado={onResultado} />);
    hablar("dime to");
    await waitFor(() => expect(screen.getByTestId("respuesta-voz").textContent).not.toMatch(/No te entendí/));
    expect(onResultado).toHaveBeenLastCalledWith(true, "dime to");
    hablar("blablabla");
    await waitFor(() => expect(onResultado).toHaveBeenLastCalledWith(false, "blablabla"));
  });

  it("avisa si no hay permiso de micrófono y se puede cerrar", async () => {
    ver();
    fireEvent.click(screen.getByTestId("btn-microfono"));
    act(() => { reconocedor.onerror({ error: "not-allowed" }); });
    expect(screen.getByTestId("error-voz").textContent).toContain("Permite el micrófono");
    fireEvent.click(screen.getByTestId("btn-cerrar-voz"));
    expect(screen.queryByTestId("panel-voz")).toBeNull();
  });

  it("una orden con dinero pregunta primero y solo la hace después del «sí»", async () => {
    const onAccion = vi.fn(async () => ({ ok: true }));
    ver(vi.fn(), 10, onAccion);
    hablar("acéptalo en 450");
    await waitFor(() => expect(screen.getByTestId("respuesta-voz").textContent).toContain("¿Confirmo el pedido 10 de Ana en 450 pesos, con el delivery incluido?"));
    expect(onAccion).not.toHaveBeenCalled();
    hablar("sí");
    await waitFor(() => expect(onAccion).toHaveBeenCalledTimes(1));
    expect(onAccion).toHaveBeenCalledWith(expect.objectContaining({ tipo: "confirmar", pedidoId: 10, total: 450 }));
    await waitFor(() => expect(screen.getByTestId("respuesta-voz").textContent).toContain("Confirmado el pedido 10 en 450 pesos"));
    expect(dicho.at(-1)).toContain("Confirmado el pedido 10");
  });

  it("«no» o cualquier otra cosa cancela la pregunta: un «sí» después no hace nada", async () => {
    const onAccion = vi.fn(async () => ({ ok: true }));
    ver(vi.fn(), 10, onAccion);
    hablar("acéptalo en 450");
    await waitFor(() => screen.getByTestId("respuesta-voz"));
    hablar("no");
    await waitFor(() => expect(screen.getByTestId("respuesta-voz").textContent).toBe("Listo, no hice nada."));
    hablar("sí");
    await waitFor(() => expect(screen.getByTestId("respuesta-voz").textContent).toContain("No tengo nada pendiente"));
    expect(onAccion).not.toHaveBeenCalled();
  });

  it("si el servidor rechaza la orden, lo dice con su motivo", async () => {
    const onAccion = vi.fn(async () => ({ ok: false, mensaje: "Este pedido ya fue confirmado" }));
    ver(vi.fn(), 10, onAccion);
    hablar("acéptalo en 450");
    await waitFor(() => screen.getByTestId("respuesta-voz"));
    hablar("sí");
    await waitFor(() => expect(screen.getByTestId("respuesta-voz").textContent).toBe("No se pudo. Este pedido ya fue confirmado"));
  });

});

describe("Manos libres y pedidos nuevos", () => {
  const nuevo: PedidoVoz = { id: 12, clienteNombre: "Rosa", productos: JSON.stringify([{ nombre: "pan", cantidad: 3 }]), total: "0", totalConfirmado: null, tipoEntrega: "delivery", estado: "pendiente_confirmacion" };
  const montar = (extra: object = {}) => {
    const r = render(<BarraVoz colmadoId={1} pedidos={pedidos} moneda="RD$" enfocadoId={null} onEnfocar={vi.fn()} leerNuevos {...extra} />);
    const con = (lista: PedidoVoz[]) => r.rerender(<BarraVoz colmadoId={1} pedidos={lista} moneda="RD$" enfocadoId={null} onEnfocar={vi.fn()} leerNuevos {...extra} />);
    return { con };
  };
  const tocarYSoltar = () => { fireEvent.click(screen.getByTestId("btn-microfono")); act(() => { reconocedor.onend(); }); };

  it("lee un pedido nuevo en voz alta, pero no los que ya estaban al abrir", async () => {
    const { con } = montar();
    tocarYSoltar();
    expect(dicho).toEqual([]);
    con([...pedidos, nuevo]);
    await waitFor(() => expect(dicho.length).toBe(1));
    expect(dicho[0]).toBe("Pedido nuevo, número 12, de Rosa. Es delivery. tres pan. ¿En cuánto lo acepto? Di: acéptalo en, y el total.");
  });

  it("no habla si el negocio no activó la lectura, ni antes de que alguien toque el micrófono", async () => {
    const apagado = montar({ leerNuevos: false });
    tocarYSoltar();
    apagado.con([...pedidos, nuevo]);
    await new Promise((r) => setTimeout(r, 30));
    expect(dicho).toEqual([]);
    cleanup();
    const sinToque = montar();
    sinToque.con([...pedidos, nuevo]);
    await new Promise((r) => setTimeout(r, 30));
    expect(dicho).toEqual([]);
  });

  it("no anuncia nada hasta que los pedidos llegaron del servidor", async () => {
    const r = render(<BarraVoz colmadoId={1} pedidos={[]} moneda="RD$" enfocadoId={null} onEnfocar={vi.fn()} leerNuevos cargado={false} />);
    fireEvent.click(screen.getByTestId("btn-microfono")); act(() => { reconocedor.onend(); });
    r.rerender(<BarraVoz colmadoId={1} pedidos={pedidos} moneda="RD$" enfocadoId={null} onEnfocar={vi.fn()} leerNuevos cargado />);
    await new Promise((x) => setTimeout(x, 30));
    expect(dicho).toEqual([]);
  });

  it("abre la pantalla grande, muestra el pedido del que se habla y se sale con el botón", async () => {
    ver();
    fireEvent.click(screen.getByTestId("btn-microfono"));
    fireEvent.click(screen.getByTestId("btn-manos-libres"));
    expect(screen.getByTestId("pantalla-manos-libres")).toBeTruthy();
    expect(screen.getByTestId("manos-libres-contador").textContent).toContain("2 pedidos activos");
    expect(dicho[0]).toBe("Modo manos libres. Tienes 2 pedidos activos.");
    fireEvent.click(screen.getByTestId("btn-salir-manos-libres"));
    expect(screen.queryByTestId("pantalla-manos-libres")).toBeNull();
  });

  it("en manos libres muestra el pedido en grande y abre el micrófono solo después de una pregunta", async () => {
    const pedirPantalla = vi.fn();
    Object.defineProperty(navigator, "wakeLock", { configurable: true, value: { request: async () => { pedirPantalla(); return { release: () => {} }; } } });
    render(<BarraVoz colmadoId={1} pedidos={pedidos} moneda="RD$" enfocadoId={10} onEnfocar={vi.fn()} onAccion={async () => ({ ok: true })} />);
    fireEvent.click(screen.getByTestId("btn-microfono"));
    fireEvent.click(screen.getByTestId("btn-manos-libres"));
    await waitFor(() => expect(pedirPantalla).toHaveBeenCalled());
    expect(screen.getByTestId("manos-libres-pedido").textContent).toContain("#10 · Ana");
    expect(screen.getByTestId("manos-libres-pedido").textContent).toContain("2 pollo");
    const antes = reconocedor;
    fireEvent.click(screen.getByTestId("btn-microfono-grande"));
    act(() => { reconocedor.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: "acéptalo en 450" }], { isFinal: true })] }); });
    act(() => { reconocedor.onend(); });
    await waitFor(() => expect(screen.getByTestId("manos-libres-respuesta").textContent).toContain("¿Confirmo el pedido 10"));
    await waitFor(() => expect(reconocedor).not.toBe(antes)); // se abrió otro reconocimiento para oír el «sí»
  });

  describe("ayuda inteligente con cuota diaria", () => {
    const fetchOriginal = globalThis.fetch;
    afterEach(() => { globalThis.fetch = fetchOriginal; });
    function servidor(respuestas: Record<string, any>) {
      globalThis.fetch = vi.fn(async (url: any) => {
        const clave = Object.keys(respuestas).find((k) => String(url).includes(k));
        return { ok: true, json: async () => (clave ? respuestas[clave] : {}) } as any;
      }) as any;
    }
    it("lo que las reglas no entienden lo entiende la IA y busca el último pedido en el historial", async () => {
      servidor({
        "/voz/cuota": { cuota: 40, usadas: 0, restantes: 40 },
        "/voz/entender": { comando: { intencion: "leer_pedido", nombre: "wally", ultimo: true }, restantes: 39 },
        "/voz/buscar": { pedidos: [{ id: 9, clienteNombre: "Wally", productos: JSON.stringify([{ nombre: "arroz", cantidad: 3 }]), total: "108", totalConfirmado: "108", estado: "entregado", fecha: null }] },
      });
      ver();
      hablar("wally cuál fue su compra");
      await waitFor(() => expect(screen.getByTestId("respuesta-voz").textContent).toContain("El último pedido de Wally es el 9"));
      expect(dicho.at(-1)).toContain("Está entregado");
    });
    it("cuando se acaba la cuota avisa y queda en modo manual; las órdenes de siempre siguen", async () => {
      servidor({ "/voz/cuota": { cuota: 40, usadas: 40, restantes: 0 }, "/voz/entender": { agotada: true, cuota: 40 } });
      const enfocar = ver();
      fireEvent.click(screen.getByTestId("btn-microfono"));
      await waitFor(() => screen.getByTestId("modo-manual-voz"));
      act(() => { reconocedor.onend(); });
      hablar("algo raro que no entiende");
      await waitFor(() => expect(screen.getByTestId("respuesta-voz").textContent).toContain("modo manual"));
      expect((globalThis.fetch as any).mock.calls.some((c: any[]) => String(c[0]).includes("/voz/entender"))).toBe(false);
      hablar("léeme el pedido 11");
      await waitFor(() => expect(enfocar).toHaveBeenCalledWith(11));
    });
  });
});

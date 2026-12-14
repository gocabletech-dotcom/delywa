import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import DerechosPage from "@/pages/derechos";

function llenar() {
  fireEvent.change(screen.getByLabelText("Tu nombre"), { target: { value: "Ana Prueba" } });
  fireEvent.change(screen.getByLabelText("Tu correo"), { target: { value: "ana@prueba.test" } });
}

describe("página «Tus derechos»", () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it("envía la solicitud y muestra el número de caso", async () => {
    const enviado = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true, caso: "P261214-ABCDE", responderAntes: "2026-12-28" }), { status: 201 }));
    vi.stubGlobal("fetch", enviado);
    render(<DerechosPage />);
    llenar();
    fireEvent.click(screen.getByTestId("derechos-declaro"));
    fireEvent.click(screen.getByTestId("derechos-enviar"));
    await waitFor(() => expect(screen.getByTestId("derechos-caso").textContent).toBe("P261214-ABCDE"));
    const cuerpo = JSON.parse(enviado.mock.calls[0][1].body);
    expect(cuerpo).toMatchObject({ tipo: "acceso", nombre: "Ana Prueba", correo: "ana@prueba.test", declaro: true });
  });

  it("muestra el error del servidor y no pierde lo escrito", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: "Marca la casilla" }), { status: 400 })));
    render(<DerechosPage />);
    llenar();
    fireEvent.click(screen.getByTestId("derechos-enviar"));
    await waitFor(() => expect(screen.getByTestId("derechos-error").textContent).toContain("Marca la casilla"));
    expect((screen.getByLabelText("Tu nombre") as HTMLInputElement).value).toBe("Ana Prueba");
  });
});

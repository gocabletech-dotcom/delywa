import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import React from "react";
import { AlgoSalioMal } from "@/components/AlgoSalioMal";

function Rompe(): React.ReactElement { throw new Error("se rompió la pantalla"); }

describe("pantalla «Algo salió mal»", () => {
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it("en vez de quedar en blanco muestra el aviso con Recargar y manda el error al servidor", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const enviado = vi.fn().mockResolvedValue(new Response("{}"));
    vi.stubGlobal("fetch", enviado);
    render(<AlgoSalioMal><Rompe /></AlgoSalioMal>);
    expect(screen.getByText("Algo salió mal")).toBeTruthy();
    expect(screen.getByTestId("boton-recargar")).toBeTruthy();
    expect(enviado).toHaveBeenCalledWith("/api/errores/web", expect.objectContaining({ method: "POST" }));
    expect(JSON.parse(enviado.mock.calls[0][1].body).mensaje).toBe("se rompió la pantalla");
    vi.unstubAllGlobals();
  });

  it("si nada falla, se ve la pantalla normal", () => {
    render(<AlgoSalioMal><p>todo bien</p></AlgoSalioMal>);
    expect(screen.getByText("todo bien")).toBeTruthy();
  });
});

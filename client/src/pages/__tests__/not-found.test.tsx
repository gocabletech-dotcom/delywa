import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import React from "react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import NotFound from "@/pages/not-found";

function en(ruta: string) {
  const { hook } = memoryLocation({ path: ruta });
  return render(<Router hook={hook}><NotFound /></Router>);
}

describe("página 404", () => {
  afterEach(() => cleanup());

  it("está en español, con logo, botón al inicio y contacto", () => {
    en("/pagina-que-no-existe");
    expect(screen.getByTestId("text-titulo-404").textContent).toBe("Esta página no existe");
    expect(screen.getByAltText("Delywa")).toBeTruthy();
    expect(screen.getByTestId("button-ir-inicio").getAttribute("href")).toBe("/");
    expect(screen.getByTestId("button-contacto-404").getAttribute("href")).toBe("/contact");
    expect(document.body.textContent).not.toMatch(/router|Not Found/i);
  });

  it("si el enlace era de un colmado, lo dice", () => {
    en("/pedir/no-existe-xyz");
    expect(screen.getByTestId("text-titulo-404").textContent).toBe("No encontramos ese colmado");
  });
});

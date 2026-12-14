import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import { AvisoCookies, CLAVE_COOKIES } from "@/components/AvisoCookies";

function ver(ruta: string) {
  const { hook } = memoryLocation({ path: ruta });
  return render(<Router hook={hook}><AvisoCookies /></Router>);
}

describe("aviso de cookies", () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(() => cleanup());

  it("se muestra la primera vez y 'Entendido' lo recuerda", () => {
    ver("/");
    expect(screen.getByTestId("aviso-cookies")).toBeTruthy();
    fireEvent.click(screen.getByTestId("boton-cookies-entendido"));
    expect(screen.queryByTestId("aviso-cookies")).toBeNull();
    expect(window.localStorage.getItem(CLAVE_COOKIES)).toBeTruthy();
  });

  it("no vuelve a salir si ya se aceptó", () => {
    window.localStorage.setItem(CLAVE_COOKIES, "2026-12-14");
    ver("/");
    expect(screen.queryByTestId("aviso-cookies")).toBeNull();
  });

  it("no tapa los documentos legales", () => {
    ver("/legal");
    expect(screen.queryByTestId("aviso-cookies")).toBeNull();
  });
});

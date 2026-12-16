import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MenuPlataforma, type GrupoMenu } from "@/components/admin/MenuPlataforma";

const grupos: GrupoMenu[] = [
  { id: "a", titulo: null, items: [{ id: "inicio", etiqueta: "Inicio", icono: "inicio" }] },
  { id: "b", titulo: "Dinero", items: [{ id: "planes", etiqueta: "Planes", icono: "planes" }, { id: "ingresos", etiqueta: "Ingresos", icono: "ingresos" }] },
];

function ver(activo = "inicio", onElegir = vi.fn(), onSalir = vi.fn()) {
  render(<MenuPlataforma grupos={grupos} activo={activo} onElegir={onElegir} nombreUsuario="Wally" onSalir={onSalir}><p>Contenido</p></MenuPlataforma>);
  return { onElegir, onSalir };
}

describe("menú lateral de la plataforma", () => {
  afterEach(() => cleanup());

  it("muestra marca, grupos, secciones, usuario y el contenido", () => {
    ver();
    expect(screen.getByText("Plataforma")).toBeTruthy();
    expect(screen.getByText("Dinero")).toBeTruthy();
    expect(screen.getByTestId("sidebar-planes")).toBeTruthy();
    expect(screen.getByTestId("text-admin-username").textContent).toBe("Wally");
    expect(screen.getByText("Contenido")).toBeTruthy();
  });

  it("marca la sección activa y avisa al elegir otra", () => {
    const { onElegir } = ver("planes");
    expect(screen.getByTestId("sidebar-planes").getAttribute("aria-current")).toBe("page");
    expect(screen.getByTestId("sidebar-ingresos").getAttribute("aria-current")).toBeNull();
    fireEvent.click(screen.getByTestId("sidebar-ingresos"));
    expect(onElegir).toHaveBeenCalledWith("ingresos");
  });

  it("cerrar sesión llama a onSalir", () => {
    const { onSalir } = ver();
    fireEvent.click(screen.getByTestId("button-logout"));
    expect(onSalir).toHaveBeenCalled();
  });

  it("en el teléfono el botón abre el panel, y elegir una sección lo cierra", () => {
    ver();
    expect(screen.queryByTestId("menu-fondo")).toBeNull();
    fireEvent.click(screen.getByTestId("boton-menu-movil"));
    expect(screen.getByTestId("menu-fondo")).toBeTruthy();
    fireEvent.click(screen.getByTestId("sidebar-planes"));
    expect(screen.queryByTestId("menu-fondo")).toBeNull();
  });

  it("Escape cierra el panel abierto", () => {
    ver();
    fireEvent.click(screen.getByTestId("boton-menu-movil"));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("menu-fondo")).toBeNull();
  });
});

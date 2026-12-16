import { describe, expect, it } from "vitest";
import { buscarRestringido, mencionaPalabra, PALABRAS_RESTRINGIDAS } from "@shared/restringidos";

const lista = PALABRAS_RESTRINGIDAS.map((p) => ({ palabraClave: p.palabra, categoria: p.categoria }));

describe("productos que Meta no deja vender por WhatsApp", () => {
  it("encuentra alcohol y tabaco con plural, mayúsculas y acentos", () => {
    expect(buscarRestringido("dame 2 CERVEZAS", lista)?.categoria).toBe("alcohol");
    expect(buscarRestringido("un Barceló añejo", lista)?.categoria).toBe("alcohol");
    expect(buscarRestringido("una caja de presidente", lista)?.categoria).toBe("alcohol");
    expect(buscarRestringido("una cajetilla de cigarrillos", lista)?.categoria).toBe("tabaco");
    expect(buscarRestringido("media de ron", lista)?.categoria).toBe("alcohol");
  });

  it("no confunde palabras parecidas", () => {
    expect(mencionaPalabra("soy Ronald", "ron")).toBe(false);
    expect(mencionaPalabra("el patrón dijo", "ron")).toBe(false);
    expect(buscarRestringido("no vino el delivery", lista)).toBeNull();
    expect(buscarRestringido("2 pan y un refresco", lista)).toBeNull();
  });
});

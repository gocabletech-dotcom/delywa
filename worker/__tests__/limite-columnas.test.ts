import { describe, it, expect } from "vitest";
import { getTableColumns } from "drizzle-orm";
import { colmados, planes, suscripciones } from "@shared/schema";

// D1 rechaza cualquier consulta con más de 100 columnas en el resultado. Si colmados crece y esta prueba falla,
// no se arregla subiendo el número: hay que mover las columnas nuevas a una tabla aparte (como voz_ajustes).
describe("límite de 100 columnas de D1", () => {
  it("colmados deja espacio para unirse con otras tablas", () => {
    const n = Object.keys(getTableColumns(colmados)).length;
    expect(n).toBeLessThanOrEqual(85);
  });
  it("colmados + suscripciones + planes (la unión más ancha que se pide completa) cabe en 100", () => {
    const total = [colmados, suscripciones, planes].reduce((t, tabla) => t + Object.keys(getTableColumns(tabla)).length, 0);
    expect(total).toBeLessThanOrEqual(100);
  });
});

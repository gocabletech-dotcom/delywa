// Reglas de ITBIS y propina para República Dominicana. Las tasas NO van fijas en el código:
// se editan en Plataforma → Impuestos. Estos valores son solo el punto de partida y un contador
// o la DGII debe confirmarlos antes de usarlos en facturas reales.

export type ConfigFiscal = {
  itbis: { general: number; reducida: number; exento: number };
  /** true: el precio del producto ya trae el ITBIS (lo normal en RD); false: el ITBIS se suma al precio. */
  preciosIncluyenItbis: boolean;
  propina: { porcentaje: number; tipos: string[] };
  actualizadoPor?: string | null;
  actualizadoEn?: string | null;
};

export const FISCAL_POR_DEFECTO: ConfigFiscal = {
  itbis: { general: 18, reducida: 16, exento: 0 },
  preciosIncluyenItbis: true,
  propina: { porcentaje: 10, tipos: ["restaurante", "bar", "cafeteria"] },
};

const tasa = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 100;

/** Valida lo que llega del navegador. Devuelve el error en español o la configuración limpia. */
export function validarFiscal(entrada: unknown): { error: string } | { config: ConfigFiscal } {
  const e = (entrada ?? {}) as Partial<ConfigFiscal>;
  const i = e.itbis;
  if (!i || !tasa(i.general) || !tasa(i.reducida) || !tasa(i.exento)) return { error: "Las tasas de ITBIS deben ser números entre 0 y 100" };
  if (typeof e.preciosIncluyenItbis !== "boolean") return { error: "Indica si los precios ya incluyen el ITBIS" };
  const p = e.propina;
  if (!p || !tasa(p.porcentaje)) return { error: "La propina debe ser un número entre 0 y 100" };
  if (!Array.isArray(p.tipos) || p.tipos.some((t) => typeof t !== "string" || !t.trim() || t.length > 60)) return { error: "La lista de tipos de negocio con propina no es válida" };
  return {
    config: {
      itbis: { general: i.general, reducida: i.reducida, exento: i.exento },
      preciosIncluyenItbis: e.preciosIncluyenItbis,
      propina: { porcentaje: p.porcentaje, tipos: Array.from(new Set(p.tipos.map((t) => t.trim()))) },
    },
  };
}

const redondear = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export type Cargos = { base: number; itbis: number; propina: number; total: number };

/**
 * Calcula ITBIS y propina sobre un subtotal. La propina se calcula sobre la base sin ITBIS.
 * - Precios con ITBIS incluido: el ITBIS se desglosa y el total no sube por él.
 * - Precios sin ITBIS: el ITBIS se suma al total.
 */
export function calcularCargos(
  subtotal: number,
  opciones: { tasaItbis: number; preciosIncluyenItbis: boolean; propinaPorcentaje: number },
): Cargos {
  const s = Math.max(0, Number.isFinite(subtotal) ? subtotal : 0);
  const t = opciones.tasaItbis / 100;
  const base = opciones.preciosIncluyenItbis ? s / (1 + t) : s;
  const itbis = opciones.preciosIncluyenItbis ? s - base : s * t;
  const propina = base * (opciones.propinaPorcentaje / 100);
  const total = (opciones.preciosIncluyenItbis ? s : s + itbis) + propina;
  return { base: redondear(base), itbis: redondear(itbis), propina: redondear(propina), total: redondear(total) };
}

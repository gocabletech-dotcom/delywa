// Plan Cortesía: todo incluido, sin cobro y sin vencer. Solo la plataforma lo da.
// Al darla se pide un motivo y se anota quién y cuándo; la fecha de revisión es solo un aviso.

export const MOTIVOS_CORTESIA = ["demo", "socio", "piloto", "regalo", "otro"] as const;
export type MotivoCortesia = (typeof MOTIVOS_CORTESIA)[number];

type Actual = { cortesia: boolean; cortesiaMotivo?: string | null } | null | undefined;

/**
 * Convierte lo que llega en el PATCH en columnas de la base.
 * - Dar Cortesía a un negocio que no la tenía exige motivo.
 * - Un negocio que ya la tenía puede seguir sin motivo (así no se rompe lo anterior) y no pierde quién ni cuándo.
 * - Quitarla limpia motivo y revisión; el cambio queda en la bitácora.
 */
export function datosCortesia(
  body: { cortesia?: unknown; cortesiaMotivo?: unknown; cortesiaRevision?: unknown },
  actual: Actual,
  quien: string,
  ahora = new Date(),
): { error: string } | { datos: Record<string, unknown> } {
  const datos: Record<string, unknown> = {};
  const yaTenia = !!actual?.cortesia;
  const pide = body.cortesia === undefined ? yaTenia : body.cortesia === true;

  if (body.cortesiaRevision !== undefined && body.cortesiaRevision !== null && body.cortesiaRevision !== "") {
    const f = new Date(String(body.cortesiaRevision));
    if (Number.isNaN(f.getTime())) return { error: "La fecha de revisión no es válida" };
    datos.cortesiaRevision = f;
  } else if (body.cortesiaRevision === null || body.cortesiaRevision === "") {
    datos.cortesiaRevision = null;
  }

  if (body.cortesiaMotivo !== undefined && body.cortesiaMotivo !== null && body.cortesiaMotivo !== "") {
    if (!(MOTIVOS_CORTESIA as readonly string[]).includes(String(body.cortesiaMotivo))) {
      return { error: "Motivo de Cortesía no válido (demo, socio, piloto, regalo u otro)" };
    }
    datos.cortesiaMotivo = String(body.cortesiaMotivo);
  }

  if (body.cortesia === undefined) {
    // No se toca el interruptor: solo se aceptan motivo y revisión si ya está en Cortesía.
    if (!yaTenia) { delete datos.cortesiaMotivo; delete datos.cortesiaRevision; }
    return { datos };
  }

  if (!pide) {
    return { datos: { cortesia: false, cortesiaMotivo: null, cortesiaRevision: null, cortesiaPor: null, cortesiaDesde: null } };
  }

  datos.cortesia = true;
  datos.estadoSuscripcion = "activa";
  if (!yaTenia) {
    if (!datos.cortesiaMotivo) return { error: "Para dar Cortesía indica el motivo (demo, socio, piloto, regalo u otro)" };
    datos.cortesiaPor = quien;
    datos.cortesiaDesde = ahora;
  }
  return { datos };
}

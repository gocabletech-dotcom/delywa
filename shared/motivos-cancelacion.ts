// Por qué cancela un colmado su plan. La clave es la de Stripe (cancellation_details.feedback),
// así queda también en el panel de Stripe.
export const MOTIVOS_CANCELACION = [
  { clave: "too_expensive", texto: "Me sale muy caro" },
  { clave: "unused", texto: "No lo estoy usando" },
  { clave: "missing_features", texto: "Le falta algo que necesito" },
  { clave: "too_complex", texto: "Es difícil de usar" },
  { clave: "switched_service", texto: "Me cambié a otro sistema" },
  { clave: "other", texto: "Otro motivo" },
] as const;

export type MotivoCancelacion = (typeof MOTIVOS_CANCELACION)[number]["clave"];

export const esMotivoCancelacion = (v: unknown): v is MotivoCancelacion =>
  typeof v === "string" && MOTIVOS_CANCELACION.some((m) => m.clave === v);

export const textoMotivo = (clave: string) => MOTIVOS_CANCELACION.find((m) => m.clave === clave)?.texto ?? clave;

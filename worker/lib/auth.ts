import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../env";
import { getDb } from "../db";
import { recordActivity } from "./session";
import { isColmadoAbierto } from "./horario";
import { getColmado, getColmadoTimezone } from "../storage/colmados";
import { canUserAccessColmado, getUserById } from "../storage/users";

const ONE_HOUR_MS = 3_600_000;
/** La cuenta de plataforma lo controla todo: su sesión se cierra sola a las 12 horas de haber entrado. */
export const SESION_PLATAFORMA_MS = 12 * ONE_HOUR_MS;

/**
 * Un negocio que se registró desde la página nace "pendiente_revision". Hasta que la plataforma lo
 * aprueba, nadie de ese negocio puede entrar (ni el dueño). Si se rechaza, tampoco.
 * Devuelve el estado que bloquea, o null si puede entrar.
 */
export async function negocioBloqueado(db: ReturnType<typeof getDb>, user: { role: string | null; colmadoId: number | null } | undefined): Promise<"pendiente_revision" | "rechazado" | null> {
  if (!user || user.role === "platform_admin" || !user.colmadoId) return null;
  const colmado = await getColmado(db, user.colmadoId);
  if (!colmado) return null;
  const principal = colmado.negocioPrincipalId ? (await getColmado(db, colmado.negocioPrincipalId)) ?? colmado : colmado;
  return principal.estado === "pendiente_revision" || principal.estado === "rechazado" ? principal.estado : null;
}

export function mensajeNegocioBloqueado(estado: "pendiente_revision" | "rechazado"): string {
  return estado === "pendiente_revision"
    ? "Tu negocio todavía está en revisión. Te avisaremos por correo cuando lo aprobemos y podrás entrar."
    : "No pudimos aprobar tu negocio. Escríbenos a soporte@delywa.com para revisar tu solicitud.";
}

/**
 * Exige una sesión de usuario válida y deja el usuario en c.var.user.
 * Si la sesión lleva más de 1 hora inactiva y el negocio está cerrado, se
 * cierra y el frontend redirige a /login?reason=inactivity.
 */
export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  const session = c.var.session;
  const userId = session.data.userId;
  if (!userId) return c.json({ message: "Unauthorized" }, 401);

  const db = getDb(c.env.DB);
  const user = await getUserById(db, userId);
  if (!user) {
    session.destroy();
    return c.json({ message: "Unauthorized" }, 401);
  }

  // Negocio en revisión o rechazado: se cierra la sesión (por si quedó abierta de antes).
  const bloqueo = await negocioBloqueado(db, user);
  if (bloqueo) {
    session.destroy();
    return c.json({ error: mensajeNegocioBloqueado(bloqueo), negocioEstado: bloqueo }, 403);
  }

  if (user.role === "platform_admin") {
    if (!session.data.loginAt) session.set("loginAt", Date.now()); // sesiones de antes de esta regla
    else if (Date.now() - session.data.loginAt > SESION_PLATAFORMA_MS) {
      session.destroy();
      return c.json({ error: "Tu sesión de plataforma venció. Entra de nuevo.", reason: "sesion_vencida" }, 401);
    }
  }

  const sessionColmadoId = session.data.colmadoId;
  const lastActivity = recordActivity(session);
  if (sessionColmadoId && lastActivity && Date.now() - lastActivity > ONE_HOUR_MS) {
    try {
      const colmado = await getColmado(db, sessionColmadoId);
      if (colmado) {
        const timezone = await getColmadoTimezone(db, colmado);
        if (!isColmadoAbierto(colmado, timezone).abierto) {
          session.destroy();
          return c.json({ error: "Sesión cerrada por inactividad", reason: "inactivity_closed" }, 401);
        }
      }
    } catch (err) {
      // Si la verificación falla no se bloquea el acceso.
      console.error("[requireAuth] Error al verificar inactividad:", err);
    }
  }

  c.set("user", user);
  await next();
};

/** La cuenta de plataforma debe tener la verificación en dos pasos (si EXIGIR_DOS_PASOS = "1"). */
export const dosPasosObligatorio = (env: { EXIGIR_DOS_PASOS?: string }, user: { role?: string | null }) =>
  env.EXIGIR_DOS_PASOS === "1" && user.role === "platform_admin";

/** Solo administradores de la plataforma. Usar después de requireAuth. */
export const requireAdmin: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.var.user.role !== "platform_admin") return c.json({ error: "Acceso denegado" }, 403);
  if (dosPasosObligatorio(c.env, c.var.user) && !c.var.user.dosPasosActivoAt) {
    // La cuenta puede entrar y activarla (Seguridad), pero no operar hasta entonces.
    return c.json({ error: "Activa la verificación en dos pasos para usar el panel de plataforma.", requiereDosPasos: true }, 403);
  }
  await next();
};

/**
 * Exige que el usuario tenga acceso a la sucursal del parámetro de ruta.
 * El servidor es la fuente de verdad; ocultar enlaces en la interfaz no basta.
 */
export function requireBusinessAccess(param = "id"): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const colmadoId = Number(c.req.param(param));
    if (!Number.isInteger(colmadoId) || !(await canUserAccessColmado(getDb(c.env.DB), c.var.user, colmadoId))) {
      return c.json({ error: "No tienes permiso para acceder a esta sucursal" }, 403);
    }
    await next();
  };
}

/** Usuario de la sesión si lo hay; para rutas que también atienden a visitantes sin cuenta. */
export async function usuarioOpcional(c: Parameters<MiddlewareHandler<AppEnv>>[0]) {
  const userId = c.var.session?.data.userId;
  return userId ? getUserById(getDb(c.env.DB), userId) : undefined;
}

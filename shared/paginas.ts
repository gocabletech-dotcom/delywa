// Título, descripción y si se indexa, para cada página de delywa.com.
// Lo usan el Worker (lo pone en el HTML antes de mandarlo, para buscadores y vistas previas de WhatsApp
// o Facebook) y el navegador (lo cambia al moverse entre pantallas). Los textos salen de lo que ya dice
// cada página; no se inventan datos del negocio.

export const MARCA = "Delywa";
export const SITIO = "https://delywa.com";

export type Pagina = {
  titulo: string;
  descripcion: string;
  /** false: no se indexa (panel, portales, páginas de un solo uso). */
  indexar: boolean;
  /** Sale en sitemap.xml. */
  enSitemap?: boolean;
};

const DESC_GENERAL = "El cliente te escribe como en WhatsApp, tú despachas desde el mostrador y tu delivery sale con la dirección, lo que tiene que cobrar y la devuelta.";

/** Páginas públicas, por su dirección exacta. */
export const PAGINAS: Record<string, Pagina> = {
  "/": {
    titulo: `${MARCA} · Tu colmado, hasta la puerta de tu cliente`,
    descripcion: DESC_GENERAL,
    indexar: true, enSitemap: true,
  },
  "/legal": {
    titulo: `Documentos legales · ${MARCA}`,
    descripcion: "Términos de uso, política de privacidad, mensajes y acuerdo de tratamiento de datos de Delywa.",
    indexar: true, enSitemap: true,
  },
  "/contact": {
    titulo: `Contacto · ${MARCA}`,
    descripcion: "Estamos aquí para ayudarte. Contáctanos por cualquiera de estos medios.",
    indexar: true, enSitemap: true,
  },
  "/manual": {
    titulo: `Manual de uso · ${MARCA}`,
    descripcion: "Todo lo que necesitas para atender tu colmado con Delywa: recibir pedidos por el chat, confirmarlos, prepararlos, mandarlos con tu repartidor, cuadrar el efectivo y ver tus números.",
    indexar: true, enSitemap: true,
  },
  "/derechos": {
    titulo: `Tus derechos sobre tus datos · ${MARCA}`,
    descripcion: "Pide acceso, rectificación, eliminación u oposición sobre tus datos personales en Delywa (Ley 172-13).",
    indexar: true, enSitemap: true,
  },
  "/data-deletion": {
    titulo: `Eliminación de datos · ${MARCA}`,
    descripcion: "Qué datos se eliminan y cómo solicitar la eliminación de tus datos en Delywa.",
    indexar: true, enSitemap: true,
  },
  "/meta-review": {
    titulo: `Testing instructions for Meta App Review · ${MARCA}`,
    descripcion: "How to test Delywa's use of the WhatsApp Business Platform permissions.",
    indexar: false,
  },
  "/login": {
    titulo: `Entrar · ${MARCA}`,
    descripcion: "Entra al panel de tu colmado en Delywa.",
    indexar: true,
  },
  "/recuperar": { titulo: `Contraseña nueva · ${MARCA}`, descripcion: "Crea una contraseña nueva para tu cuenta de Delywa.", indexar: false },
  "/primer-acceso": { titulo: `Primer acceso · ${MARCA}`, descripcion: "Crea la cuenta de la plataforma de Delywa.", indexar: false },
};

/** Direcciones viejas que pasan a otra con 301. */
export const REDIRECCIONES: Record<string, string> = {
  "/terms": "/legal#terminos",
  "/privacy": "/legal#privacidad",
};

/**
 * Pantallas privadas o de un negocio (existen, pero no se indexan): el panel, la plataforma,
 * los portales del repartidor y del empleado, y el seguimiento de un pedido.
 */
const PRIVADAS: Array<[RegExp, string]> = [
  [/^\/negocio(\/|$)/, "Panel del negocio"], [/^\/admin(\/|$)/, "Plataforma"],
  [/^\/repartidor\/[^/]+\/?$/, "Portal de delivery"], [/^\/seguimiento\/[^/]+\/?$/, "Seguimiento de tu pedido"],
  [/^\/asistencia\/[^/]+\/?$/, "Asistencia"], [/^\/empleado(\/[^/]+)?\/?$/, "Asistencia"],
  [/^\/deletion-status\/[^/]+\/?$/, "Estado de la eliminación de datos"],
];

/** Página de un colmado (el chat para pedir, su sucursal o su menú): el nombre sale de la base. */
export const DE_UN_COLMADO = /^\/(pedir|sucursal|menu)\/([^/]+)\/?$/;

export type Resolucion =
  | { tipo: "publica"; pagina: Pagina; ruta: string }
  | { tipo: "privada"; pagina: Pagina }
  | { tipo: "colmado"; codigo: string; clase: string }
  | { tipo: "redireccion"; destino: string }
  | { tipo: "no-existe" };

export const NO_EXISTE: Pagina = { titulo: `Página no encontrada · ${MARCA}`, descripcion: "Esta página no existe en Delywa.", indexar: false };

/** Qué es una dirección: pública, privada, de un colmado, una redirección o algo que no existe. */
export function resolverRuta(pathname: string): Resolucion {
  const ruta = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (REDIRECCIONES[ruta]) return { tipo: "redireccion", destino: REDIRECCIONES[ruta] };
  if (PAGINAS[ruta]) return { tipo: "publica", pagina: PAGINAS[ruta], ruta };
  const privada = PRIVADAS.find(([re]) => re.test(ruta));
  if (privada) return { tipo: "privada", pagina: { titulo: `${privada[1]} · ${MARCA}`, descripcion: DESC_GENERAL, indexar: false } };
  const c = DE_UN_COLMADO.exec(ruta);
  if (c) return { tipo: "colmado", clase: c[1], codigo: decodeURIComponent(c[2]) };
  return { tipo: "no-existe" };
}

/** Título y descripción de la página de un colmado. */
export function paginaDeColmado(nombre: string): Pagina {
  return {
    titulo: `Pide en ${nombre} · ${MARCA}`,
    descripcion: `Haz tu pedido a ${nombre} por chat, como en WhatsApp.`,
    indexar: true,
  };
}

/** Pantallas que los buscadores no deben recorrer (además llevan noindex). */
export const NO_RECORRER = [
  "/api/", "/negocio", "/admin", "/repartidor/", "/seguimiento/", "/asistencia/",
  "/empleado", "/deletion-status/", "/recuperar", "/primer-acceso", "/uploads/", "/compartir/",
];

/** robots.txt: deja pasar a todos menos a lo privado, y dice dónde está el mapa del sitio. */
export function textoRobots(): string {
  return ["User-agent: *", "Allow: /", ...NO_RECORRER.map((r) => `Disallow: ${r}`), "", `Sitemap: ${SITIO}/sitemap.xml`, ""].join("\n");
}

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

/** sitemap.xml: las páginas públicas marcadas enSitemap y la página para pedir de cada colmado activo. */
export function textoSitemap(slugsDeColmados: string[] = []): string {
  const rutas = [
    ...Object.entries(PAGINAS).filter(([, p]) => p.enSitemap && p.indexar).map(([r]) => r),
    ...slugsDeColmados.map((s) => `/pedir/${encodeURIComponent(s)}`),
  ];
  const urls = rutas.map((r) => `  <url><loc>${xml(SITIO + (r === "/" ? "/" : r))}</loc></url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
}

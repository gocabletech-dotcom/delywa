// Páginas de delywa.com servidas por el Worker: una sola dirección (301 a https://delywa.com),
// y en cada página su título, descripción, dirección canónica, etiquetas para compartir (Open Graph)
// e «indexar o no», puestos en el HTML antes de mandarlo. Las direcciones que no existen responden 404.
import type { Env } from "../env";
import { DOMINIO_BASE, subdominioDelHost } from "@shared/subdominio";
import { MARCA, NO_EXISTE, SITIO, paginaDeColmado, resolverRuta, textoRobots, textoSitemap, type Pagina } from "@shared/paginas";
import { colmados } from "@shared/schema";
import { and, eq, isNotNull } from "drizzle-orm";
import { getDb } from "../db";
import { getColmadoByCodigo } from "../routes/menu-grafico";

/** 301 a https y sin www, solo en el dominio de Delywa (no en localhost ni en *.workers.dev). */
export function redireccionCanonica(req: Request): Response | null {
  const url = new URL(req.url);
  const host = url.hostname.toLowerCase();
  if (host !== DOMINIO_BASE && !host.endsWith(`.${DOMINIO_BASE}`)) return null;
  const sinWww = host === `www.${DOMINIO_BASE}`;
  if (url.protocol === "https:" && !sinWww) return null;
  url.protocol = "https:";
  if (sinWww) url.hostname = DOMINIO_BASE;
  return Response.redirect(url.toString(), 301);
}

const esArchivo = (pathname: string) => /\.[a-z0-9]{2,5}$/i.test(pathname);

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/** El HTML de la app (unos 2 KB) con las etiquetas de esta página. */
async function conEtiquetas(shell: Response, p: Pagina, canonica: string | null, status: number, precargas: string[] = []): Promise<Response> {
  const meta = [
    `<meta name="robots" content="${p.indexar ? "index, follow" : "noindex, nofollow"}" />`,
    canonica ? `<link rel="canonical" href="${esc(canonica)}" />` : "",
    `<meta property="og:site_name" content="${MARCA}" />`,
    `<meta property="og:locale" content="es_DO" />`,
    canonica ? `<meta property="og:url" content="${esc(canonica)}" />` : "",
    ...precargas,
  ].filter(Boolean).join("\n    ");
  const contenido = (nombre: string, valor: string) => (html: string) =>
    html.replace(new RegExp(`(<meta (?:property|name)="${nombre}" content=")[^"]*(")`), `$1${esc(valor)}$2`);
  let html = await shell.text();
  html = html.replace(/<title>[^<]*<\/title>/, `<title>${esc(p.titulo)}</title>`);
  for (const f of [contenido("og:title", p.titulo), contenido("twitter:title", p.titulo), contenido("og:description", p.descripcion), contenido("twitter:description", p.descripcion), contenido("description", p.descripcion)]) html = f(html);
  if (!html.includes('name="description"')) html = html.replace("</head>", `    <meta name="description" content="${esc(p.descripcion)}" />\n  </head>`);
  html = html.replace("</head>", `    ${meta}\n  </head>`);
  const headers = new Headers(shell.headers);
  for (const h of ["content-length", "content-encoding", "etag"]) headers.delete(h);
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.set("Cache-Control", "no-cache");
  if (!p.indexar) headers.set("X-Robots-Tag", "noindex, nofollow");
  return new Response(html, { status, headers });
}

/**
 * Todo lo que no es la API ni /uploads: archivos (los sirve Cloudflare tal cual; si no existen, 404)
 * y páginas de la app (el HTML con sus etiquetas; si la dirección no existe, 404).
 */
/**
 * Lo que la portada necesita desde el principio (su código; y letras, si algún día se agregan),
 * según /precargas.json que escribe la compilación. Si falta el archivo, la página sale igual.
 */
async function precargasDeLaPortada(env: Env, url: URL): Promise<string[]> {
  try {
    const r = await env.ASSETS.fetch(new Request(new URL("/precargas.json", url).toString()));
    if (!r.ok || !(r.headers.get("content-type") || "").includes("json")) return [];
    const p = ((await r.json()) as Record<string, { modulos?: string[]; fuentes?: string[] }>)["/"] || {};
    const seguro = (f: unknown): f is string => typeof f === "string" && /^\/assets\/[\w.-]+$/.test(f);
    return [
      ...(p.fuentes || []).filter(seguro).map((f) => `<link rel="preload" href="${f}" as="font" type="font/woff2" crossorigin />`),
      ...(p.modulos || []).filter(seguro).map((f) => `<link rel="modulepreload" crossorigin href="${f}" />`),
    ];
  } catch { return []; }
}

function texto_(cuerpo: string, tipo: string, req: Request): Response {
  return new Response(req.method === "HEAD" ? null : cuerpo, { headers: { "Content-Type": tipo, "Cache-Control": "public, max-age=3600" } });
}

export async function servirPagina(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  if (req.method !== "GET" && req.method !== "HEAD") return new Response("Método no permitido", { status: 405 });
  if (url.pathname === "/robots.txt") {
    // En el subdominio de un colmado no se indexa nada: su página para pedir vive en delywa.com/pedir/…
    const texto = subdominioDelHost(url.hostname) ? "User-agent: *\nDisallow: /\n" : textoRobots();
    return texto_(texto, "text/plain; charset=utf-8", req);
  }
  if (url.pathname === "/sitemap.xml" && !subdominioDelHost(url.hostname)) {
    const filas = await getDb(env.DB).select({ slug: colmados.slug }).from(colmados)
      .where(and(eq(colmados.estado, "activo"), isNotNull(colmados.slug))).orderBy(colmados.id).catch(() => []);
    return texto_(textoSitemap(filas.map((f) => f.slug!).filter(Boolean)), "application/xml; charset=utf-8", req);
  }
  // El chat de un colmado en su subdominio (colmadoelsol.delywa.com): la app de siempre.
  if (subdominioDelHost(url.hostname)) return env.ASSETS.fetch(req);
  if (esArchivo(url.pathname) && url.pathname !== "/index.html") {
    const r = await env.ASSETS.fetch(req);
    // Un archivo que no existe no debe devolver la página de la app.
    if ((r.headers.get("content-type") || "").includes("text/html")) return new Response("No encontrado", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
    return r;
  }
  const destino = resolverRuta(url.pathname);
  if (destino.tipo === "redireccion") return Response.redirect(new URL(destino.destino, SITIO).toString(), 301);
  const shell = await env.ASSETS.fetch(new Request(new URL("/", url).toString(), { headers: req.headers }));
  if (!shell.ok) return shell;
  switch (destino.tipo) {
    case "publica":
      return conEtiquetas(shell, destino.pagina, `${SITIO}${destino.ruta === "/" ? "/" : destino.ruta}`, 200,
        destino.ruta === "/" ? await precargasDeLaPortada(env, url) : []);
    case "privada":
      return conEtiquetas(shell, destino.pagina, null, 200);
    case "colmado": {
      const colmado = await getColmadoByCodigo(getDb(env.DB), destino.codigo).catch(() => undefined);
      if (!colmado) return conEtiquetas(shell, NO_EXISTE, null, 404);
      const p = { ...paginaDeColmado(colmado.nombre), indexar: colmado.estado === "activo" };
      // Solo el chat para pedir es la página del colmado que se indexa; sucursal y menú apuntan a ella.
      return conEtiquetas(shell, p, `${SITIO}/pedir/${colmado.slug}`, 200);
    }
    default:
      return conEtiquetas(shell, NO_EXISTE, null, 404);
  }
}

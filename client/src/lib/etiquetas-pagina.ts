import { useEffect } from "react";
import { useLocation } from "wouter";
import { NO_EXISTE, PAGINAS, SITIO, resolverRuta } from "@shared/paginas";

// Al moverse entre pantallas sin recargar, el título, la descripción y la canónica siguen a la página.
// La primera carga ya los trae puestos por el servidor (worker/lib/paginas.ts).

function ponerMeta(selector: string, crear: () => HTMLElement, atributo: string, valor: string | null) {
  let el = document.head.querySelector<HTMLElement>(selector);
  if (valor == null) { el?.remove(); return; }
  if (!el) { el = crear(); document.head.appendChild(el); }
  el.setAttribute(atributo, valor);
}

export function usarEtiquetasDePagina() {
  const [ruta] = useLocation();
  useEffect(() => {
    const r = resolverRuta(ruta);
    // Las pantallas privadas ponen su propio título (NegocioLayout, portal del repartidor, manual);
    // la página de un colmado conserva la que puso el servidor.
    if (r.tipo === "privada") {
      // El panel y el portal del repartidor ponen el suyo (sus efectos corren antes que este).
      if (!/^\/(negocio|repartidor)\//.test(ruta)) document.title = r.pagina.titulo;
      return;
    }
    if (r.tipo === "colmado" || r.tipo === "redireccion") return;
    const p = r.tipo === "publica" ? PAGINAS[r.ruta] : NO_EXISTE;
    if (r.tipo === "publica" && r.ruta === "/manual") return; // el manual pone el título de cada manual
    document.title = p.titulo;
    ponerMeta('meta[name="description"]', () => Object.assign(document.createElement("meta"), { name: "description" }), "content", p.descripcion);
    ponerMeta('link[rel="canonical"]', () => Object.assign(document.createElement("link"), { rel: "canonical" }), "href", r.tipo === "publica" ? `${SITIO}${r.ruta}` : null);
  }, [ruta]);
}

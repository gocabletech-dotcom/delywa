import { useEffect, useState, type ReactNode } from "react";
import { CambiarClave } from "@/components/CambiarClave";
import { Icono, type NombreIcono } from "./IconosPlataforma";

// Menú lateral de la plataforma, con el mismo diseño que el de FoodPOS:
// marca arriba, secciones con el activo resaltado, y abajo la página, el usuario y salir.
// En el teléfono es una barra superior con botón de menú y un panel que se desliza.

export type ItemMenu = { id: string; etiqueta: string; icono: NombreIcono };
export type GrupoMenu = { id: string; titulo: string | null; items: ItemMenu[] };

type Props = {
  grupos: GrupoMenu[];
  activo: string;
  onElegir: (id: string) => void;
  nombreUsuario: string;
  onSalir: () => void;
  children: ReactNode;
};

const inicial = (n: string) => (n.trim()[0] ?? "A").toUpperCase();

function Marca({ pequena = false }: { pequena?: boolean }) {
  const lado = pequena ? "w-11 h-11" : "w-14 h-14";
  return (
    <div className={`${lado} rounded-xl bg-white grid place-items-center overflow-hidden shrink-0`}>
      <img src="/delywa-logo.png" alt="" className="w-full h-full object-contain" />
    </div>
  );
}

export function MenuPlataforma({ grupos, activo, onElegir, nombreUsuario, onSalir, children }: Props) {
  const [abierto, setAbierto] = useState(false);

  // En el teléfono el panel se cierra al elegir una sección o al pulsar Escape.
  useEffect(() => {
    if (!abierto) return;
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") setAbierto(false); };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [abierto]);

  const elegir = (id: string) => { onElegir(id); setAbierto(false); };

  return (
    <div className="min-h-screen bg-slate-50" data-testid="platform-admin-page">
      <div className="lg:hidden sticky top-0 z-30 flex items-center gap-3 px-4 py-2.5 border-b border-[#27272a] bg-[#121214] text-[#f4f4f5]" data-testid="menu-barra-movil">
        <button type="button" aria-label="Abrir el menú" aria-expanded={abierto} onClick={() => setAbierto(true)} className="p-1 -ml-1 text-[#f4f4f5]" data-testid="boton-menu-movil">
          <Icono nombre="menu" className="w-7 h-7" />
        </button>
        <Marca pequena />
        <b className="font-bold">Delywa</b>
      </div>

      {abierto && <div className="lg:hidden fixed inset-0 z-40 bg-black/55" onClick={() => setAbierto(false)} data-testid="menu-fondo" />}

      <div className="lg:grid lg:grid-cols-[300px_minmax(0,1fr)]">
        <aside
          className={`bg-[#121214] border-r border-[#27272a] text-[#f4f4f5] flex flex-col fixed inset-y-0 left-0 w-[290px] z-50 transition-transform duration-200 lg:sticky lg:top-0 lg:bottom-auto lg:w-auto lg:h-screen lg:z-auto lg:self-start ${abierto ? "" : "max-lg:-translate-x-full"}`}
          data-testid="menu-lateral"
        >
          <div className="flex items-center gap-3 px-5 py-4 border-b border-[#27272a] min-h-[80px]">
            <Marca />
            <div className="min-w-0 flex-1">
              <b className="block text-[1.05rem] leading-tight">Delywa</b>
              <small className="text-emerald-400 font-bold text-[.72rem] tracking-[.08em] uppercase">Plataforma</small>
            </div>
            <button type="button" aria-label="Cerrar el menú" onClick={() => setAbierto(false)} className="lg:hidden p-1 text-[#c4c4cc]" data-testid="boton-cerrar-menu">
              <Icono nombre="cerrar" className="w-6 h-6" />
            </button>
          </div>

          <nav className="flex-1 overflow-y-auto px-3.5 py-3.5 flex flex-col gap-1" aria-label="Secciones de la plataforma" data-testid="sidebar-nav">
            {grupos.map((g) => (
              <div key={g.id} className="flex flex-col gap-1">
                {g.titulo && <p className="px-3.5 pt-3 pb-1 text-[.7rem] font-bold uppercase tracking-[.08em] text-[#71717a]">{g.titulo}</p>}
                {g.items.map((it) => {
                  const on = activo === it.id;
                  return (
                    <button
                      key={it.id}
                      type="button"
                      onClick={() => elegir(it.id)}
                      aria-current={on ? "page" : undefined}
                      className={`w-full flex items-center gap-3.5 px-3.5 py-2.5 rounded-xl text-left font-semibold transition-colors ${on ? "bg-emerald-500 text-[#06130c] shadow-[0_6px_22px_rgba(16,185,129,.25)]" : "text-[#c4c4cc] hover:bg-[#202024] hover:text-white"}`}
                      data-testid={`sidebar-${it.id}`}
                    >
                      <Icono nombre={it.icono} className="w-[21px] h-[21px] shrink-0" />
                      <span>{it.etiqueta}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>

          <div className="border-t border-[#27272a] px-3.5 pt-2.5 pb-3 flex flex-col gap-0.5">
            <a href="/" target="_blank" rel="noopener noreferrer" className="flex items-center gap-3.5 px-3.5 py-2 rounded-xl text-sm leading-tight text-[#c4c4cc] font-semibold hover:bg-[#202024] hover:text-white" data-testid="enlace-ver-pagina">
              <Icono nombre="externo" className="w-[19px] h-[19px] shrink-0" /><span>Ver página de Delywa</span>
            </a>
            <div className="flex items-center gap-3 px-3.5 py-2">
              <div className="w-9 h-9 rounded-full bg-[#202024] text-emerald-400 grid place-items-center font-extrabold text-sm shrink-0" aria-hidden="true">{inicial(nombreUsuario)}</div>
              <div className="min-w-0 leading-tight">
                <b className="block text-sm truncate" data-testid="text-admin-username">{nombreUsuario}</b>
                <small className="text-xs text-[#a1a1aa]">Administrador</small>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-1">
              <CambiarClave className="flex items-center justify-center gap-1.5 px-1 py-2 rounded-xl text-xs leading-tight whitespace-nowrap text-[#c4c4cc] font-semibold hover:bg-[#202024] hover:text-white cursor-pointer">
                <Icono nombre="llave" className="w-[17px] h-[17px] shrink-0" /><span>Contraseña</span>
              </CambiarClave>
              <button type="button" onClick={onSalir} className="flex items-center justify-center gap-1.5 px-1 py-2 rounded-xl text-xs leading-tight whitespace-nowrap text-[#c4c4cc] font-semibold hover:bg-[#202024] hover:text-white" data-testid="button-logout">
                <Icono nombre="salir" className="w-[17px] h-[17px] shrink-0" /><span>Cerrar sesión</span>
              </button>
            </div>
          </div>
        </aside>

        <div className="min-w-0">{children}</div>
      </div>
    </div>
  );
}

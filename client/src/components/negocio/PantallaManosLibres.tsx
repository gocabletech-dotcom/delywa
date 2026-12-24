import { Mic, Square, X } from "lucide-react";
import { dineroHablado, estadoHablado, productosLista, type PedidoVoz } from "@shared/voz";
import type { EstadoVoz } from "@/hooks/use-voz";

// Pantalla grande para dejar el teléfono o la tableta en el mostrador: letra gigante, el pedido del que se habla
// y un micrófono enorme. La pantalla se mantiene encendida mientras está abierta.

const ETIQUETA: Record<EstadoVoz, string> = { reposo: "Toca el micrófono o espera el aviso", escuchando: "Te escucho…", pensando: "Pensando…", hablando: "Hablando…" };

export function PantallaManosLibres({ pedido, activos, estado, subtitulo, respuesta, error, moneda, onMicrofono, onSalir }: {
  pedido: PedidoVoz | null; activos: number; estado: EstadoVoz; subtitulo: string; respuesta: string; error: string; moneda: string;
  onMicrofono: () => void; onSalir: () => void;
}) {
  const escuchando = estado === "escuchando";
  const total = pedido ? dineroHablado(pedido.totalConfirmado || pedido.total, moneda) : "";
  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-900 text-white" role="dialog" aria-label="Modo manos libres" data-testid="pantalla-manos-libres">
      <div className="flex items-center justify-between px-5 py-4">
        <p className="text-lg font-semibold" data-testid="manos-libres-contador">Manos libres · {activos} {activos === 1 ? "pedido activo" : "pedidos activos"}</p>
        <button type="button" onClick={onSalir} className="flex min-h-[48px] items-center gap-2 rounded-xl bg-white/10 px-4 text-base font-medium hover:bg-white/20" aria-label="Salir del modo manos libres" data-testid="btn-salir-manos-libres">
          <X className="h-5 w-5" />Salir
        </button>
      </div>
      <div className="flex-1 overflow-y-auto px-5 pb-4">
        {pedido ? (
          <div className="mx-auto max-w-2xl space-y-3 rounded-3xl bg-white/10 p-6" data-testid="manos-libres-pedido">
            <p className="text-3xl font-bold leading-tight">#{pedido.id} · {pedido.clienteNombre}</p>
            <p className="text-lg text-emerald-300">{pedido.tipoEntrega === "pickup" ? "Lo recogen en el negocio" : "Delivery"} · {estadoHablado(pedido.estado)}</p>
            <ul className="space-y-1 text-2xl">
              {productosLista(pedido.productos).map((l, i) => <li key={i}>{l}</li>)}
            </ul>
            <p className="text-2xl font-semibold">{total ? `Total ${total}` : "Total por confirmar"}</p>
          </div>
        ) : (
          <p className="mx-auto max-w-2xl rounded-3xl bg-white/10 p-6 text-center text-xl text-slate-300" data-testid="manos-libres-vacio">
            {activos === 0 ? "No hay pedidos activos. Te aviso cuando llegue uno." : "Di «lee los pendientes» para empezar."}
          </p>
        )}
        <div className="mx-auto mt-4 max-w-2xl space-y-2" aria-live="polite">
          {subtitulo && <p className="text-xl italic text-slate-300" data-testid="manos-libres-subtitulo">«{subtitulo}»</p>}
          {respuesta && <p className="text-2xl font-medium text-emerald-200" data-testid="manos-libres-respuesta">{respuesta}</p>}
          {error && <p className="rounded-xl bg-amber-500/20 p-3 text-lg text-amber-200" role="alert" data-testid="manos-libres-error">{error}</p>}
        </div>
      </div>
      <div className="flex flex-col items-center gap-2 pb-8 pt-2">
        <button
          type="button" onClick={onMicrofono} aria-label={escuchando ? "Dejar de escuchar" : "Hablar con Delywa"} aria-pressed={escuchando}
          className={`flex h-28 w-28 items-center justify-center rounded-full shadow-2xl transition ${escuchando ? "animate-pulse bg-red-600" : "bg-emerald-600 hover:bg-emerald-500"}`}
          data-testid="btn-microfono-grande"
        >
          {escuchando ? <Square className="h-10 w-10" /> : <Mic className="h-12 w-12" />}
        </button>
        <p className="text-base text-slate-300" data-testid="manos-libres-estado">{ETIQUETA[estado]}</p>
      </div>
    </div>
  );
}

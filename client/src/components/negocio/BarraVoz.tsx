import { useEffect, useMemo, useRef, useState } from "react";
import { Mic, MicOff, Square, Volume2, X } from "lucide-react";
import { ejecutar, interpretar, SUGERENCIAS, type PedidoVoz } from "@shared/voz";
import { useVoz, leerVelocidad, guardarVelocidad } from "@/hooks/use-voz";

// Delywa por voz · Fase 1: lee y navega los pedidos activos. Los botones de siempre no cambian.

const ETIQUETA: Record<string, string> = { reposo: "Toca y habla", escuchando: "Te escucho…", pensando: "Pensando…", hablando: "Hablando…" };

export function BarraVoz({ colmadoId, pedidos, moneda, enfocadoId, onEnfocar }: {
  colmadoId: number | undefined; pedidos: PedidoVoz[]; moneda: string; enfocadoId: number | null; onEnfocar: (id: number | null) => void;
}) {
  const [abierta, setAbierta] = useState(false);
  const [respuesta, setRespuesta] = useState("");
  const [velocidad, setVelocidad] = useState(() => leerVelocidad());
  const ultima = useRef("");
  const estadoActual = useRef({ pedidos, enfocadoId, moneda });
  estadoActual.current = { pedidos, enfocadoId, moneda };

  const alTexto = (texto: string) => {
    const { pedidos: ps, enfocadoId: foco, moneda: m } = estadoActual.current;
    const r = ejecutar(interpretar(texto), { pedidos: ps, enfocadoId: foco, ultima: ultima.current, moneda: m });
    onEnfocar(r.enfocadoId);
    if (r.callar) { voz.callar(); voz.setEstado("reposo"); return; }
    setRespuesta(r.respuesta);
    if (!/^No te entendí|^Todavía no he dicho/.test(r.respuesta) && r.respuesta !== ultima.current) ultima.current = r.respuesta;
    voz.hablar(r.respuesta);
  };
  const voz = useVoz({ colmadoId, onTexto: alTexto });

  // Tocar una sugerencia equivale a decirla.
  const decir = (frase: string) => { voz.callar(); setAbierta(true); alTexto(frase); };
  const alMicrofono = () => {
    setAbierta(true);
    if (voz.estado === "escuchando") voz.parar();
    else void voz.empezar();
  };
  useEffect(() => { if (!abierta && voz.estado !== "reposo") { voz.parar(); voz.callar(); } }, [abierta]); // eslint-disable-line react-hooks/exhaustive-deps
  const activos = useMemo(() => pedidos.length, [pedidos]);

  const escuchando = voz.estado === "escuchando";
  return (
    <div className="fixed bottom-4 right-4 z-40 flex flex-col items-end gap-2" data-testid="barra-voz">
      {abierta && (
        <div className="w-[min(92vw,22rem)] rounded-2xl border border-slate-200 bg-white p-3 shadow-xl space-y-2" role="region" aria-label="Asistente de voz" data-testid="panel-voz">
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold text-slate-800 flex items-center gap-1.5"><Volume2 className="w-4 h-4 text-emerald-600" />Delywa por voz</p>
            <button type="button" onClick={() => { voz.callar(); voz.parar(); setAbierta(false); }} aria-label="Cerrar la voz" className="rounded-md p-1 text-slate-500 hover:bg-slate-100" data-testid="btn-cerrar-voz"><X className="w-4 h-4" /></button>
          </div>
          <p className="text-xs text-slate-500" aria-live="polite" data-testid="estado-voz">{ETIQUETA[voz.estado]} · {activos} {activos === 1 ? "pedido activo" : "pedidos activos"}</p>
          {voz.subtitulo && <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm italic text-slate-700" data-testid="subtitulo-voz">«{voz.subtitulo}»</p>}
          {respuesta && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900" aria-live="polite" data-testid="respuesta-voz">{respuesta}</p>}
          {voz.error && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900" role="alert" data-testid="error-voz">{voz.error}</p>}
          <div className="flex flex-wrap gap-1.5" data-testid="sugerencias-voz">
            {SUGERENCIAS.map((s) => <button key={s} type="button" onClick={() => decir(s)} className="min-h-[36px] rounded-full border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50">{s}</button>)}
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-500">Velocidad de la voz
            <input type="range" min={0.7} max={1.4} step={0.1} value={velocidad} onChange={(e) => { const v = Number(e.target.value); setVelocidad(v); guardarVelocidad(v); }} className="flex-1" aria-label="Velocidad de la voz" data-testid="velocidad-voz" />
          </label>
        </div>
      )}
      <button
        type="button" onClick={alMicrofono}
        aria-label={escuchando ? "Dejar de escuchar" : "Hablar con Delywa"} aria-pressed={escuchando}
        className={`h-16 w-16 rounded-full shadow-lg flex items-center justify-center text-white transition ${escuchando ? "bg-red-600 animate-pulse" : voz.estado === "hablando" ? "bg-emerald-800" : "bg-emerald-600 hover:bg-emerald-700"}`}
        data-testid="btn-microfono"
      >
        {escuchando ? <Square className="w-6 h-6" /> : voz.estado === "pensando" ? <MicOff className="w-7 h-7 opacity-70" /> : <Mic className="w-7 h-7" />}
      </button>
    </div>
  );
}

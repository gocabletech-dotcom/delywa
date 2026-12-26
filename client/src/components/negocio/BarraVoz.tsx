import { useEffect, useMemo, useRef, useState } from "react";
import { Maximize2, Mic, MicOff, Square, Volume2, X } from "lucide-react";
import { aplicarJerga, datosNecesarios, ejecutar, interpretar, type JergaVoz, pedidoNuevoHablado, SUGERENCIAS, type AccionVoz, type ContextoVoz, type NivelConfirmacion, type PedidoVoz, type Repartidor } from "@shared/voz";
import { useVoz, leerVelocidad, guardarVelocidad } from "@/hooks/use-voz";
import { PantallaManosLibres } from "./PantallaManosLibres";

// Delywa por voz: lee, navega y (con confirmación) actúa sobre los pedidos activos. Los botones de siempre no cambian.
// Una orden que cambia algo pasa por las mismas rutas del servidor que los botones; aquí solo se decide cuándo preguntar «sí o no».
const ESPERA_SI_MS = 25_000;

const ETIQUETA: Record<string, string> = { reposo: "Toca y habla", escuchando: "Te escucho…", pensando: "Pensando…", hablando: "Hablando…" };

export function BarraVoz({ colmadoId, pedidos, moneda, enfocadoId, onEnfocar, repartidores = [], confirmar = "importante", onAccion, leerNuevos = false, cargado = true, traerDatos, jerga = [], onResultado }: {
  colmadoId: number | undefined; pedidos: PedidoVoz[]; moneda: string; enfocadoId: number | null; onEnfocar: (id: number | null) => void;
  repartidores?: Repartidor[]; confirmar?: NivelConfirmacion;
  /** Lee en voz alta cada pedido nuevo. Solo después de que alguien toque el micrófono (el navegador no deja hablar antes). */
  leerNuevos?: boolean;
  /** Los pedidos ya llegaron del servidor: los que existen al abrir no se anuncian como nuevos. */
  cargado?: boolean;
  /** Hace la acción con las mismas rutas de los botones. Devuelve si salió bien y, si no, por qué. */
  /** Jerga propia del negocio: lo que dices se cambia por lo que significa antes de entender la orden. */
  jerga?: JergaVoz[];
  /** Avisa si una orden se entendió, para el medidor de Ajustes. Recibe la frase original solo cuando no se entendió. */
  onResultado?: (entendida: boolean, frase: string) => void;
  /** Trae del servidor, justo al preguntar, las ventas de hoy, el fiado o el menú. Si falla, la respuesta lo dice. */
  traerDatos?: (necesita: Array<"ventas" | "fiado" | "menu">) => Promise<Partial<ContextoVoz>>;
  onAccion?: (a: AccionVoz) => Promise<{ ok: boolean; mensaje?: string }>;
}) {
  const [abierta, setAbierta] = useState(false);
  const [respuesta, setRespuesta] = useState("");
  const [velocidad, setVelocidad] = useState(() => leerVelocidad());
  const [manosLibres, setManosLibres] = useState(false);
  const manosRef = useRef(false);
  manosRef.current = manosLibres;
  const desbloqueada = useRef(false); // el navegador solo deja hablar después de un toque
  const vistos = useRef<Set<number> | null>(null);
  const [cola, setCola] = useState<PedidoVoz[]>([]);
  const ultima = useRef("");
  const pendiente = useRef<{ accion: AccionVoz; hasta: number } | null>(null);
  const estadoActual = useRef({ pedidos, enfocadoId, moneda, repartidores, confirmar });
  estadoActual.current = { pedidos, enfocadoId, moneda, repartidores, confirmar };

  const alTexto = (original: string, hablado = true) => {
    const texto = aplicarJerga(original, jerga);
    const cmd = interpretar(texto);
    // Solo se cuenta lo que dice el colmadero; tocar una sugerencia no mide nada.
    if (onResultado && hablado) onResultado(cmd.intencion !== "desconocido", original);
    const necesita = datosNecesarios(cmd);
    if (necesita.length && traerDatos) {
      setRespuesta("Consultando…"); voz.setEstado("pensando");
      traerDatos(necesita).catch(() => ({}) as Partial<ContextoVoz>).then((extra) => procesar(texto, extra));
      return;
    }
    procesar(texto, {});
  };
  const procesar = (texto: string, extra: Partial<ContextoVoz>) => {
    const { pedidos: ps, enfocadoId: foco, moneda: m, repartidores: reps, confirmar: nivel } = estadoActual.current;
    const vigente = pendiente.current && pendiente.current.hasta > Date.now() ? pendiente.current.accion : null;
    const r = ejecutar(interpretar(texto), { ...extra, pedidos: ps, enfocadoId: foco, ultima: ultima.current, moneda: m, pendiente: vigente, repartidores: reps, confirmar: nivel });
    // Cualquier cosa distinta de «sí» borra la pregunta que estaba esperando; solo una pregunta nueva la reemplaza.
    pendiente.current = r.pedir ? { accion: r.pedir, hasta: Date.now() + ESPERA_SI_MS } : null;
    onEnfocar(r.enfocadoId);
    if (r.callar) { voz.callar(); voz.setEstado("reposo"); return; }
    if (r.correr) {
      const accion = r.correr;
      if (!onAccion) { setRespuesta("Esta pantalla no puede hacer eso por voz."); voz.hablar("Esta pantalla no puede hacer eso por voz."); return; }
      setRespuesta("Haciéndolo…"); voz.setEstado("pensando");
      onAccion(accion).then((res) => {
        const dicho = res.ok ? `${accion.hecho}${res.mensaje ? ` ${res.mensaje}` : ""}` : `No se pudo. ${res.mensaje || "Intenta con los botones."}`;
        setRespuesta(dicho); ultima.current = dicho; voz.hablar(dicho);
      }).catch(() => { const e = "No se pudo. Intenta con los botones."; setRespuesta(e); voz.hablar(e); });
      return;
    }
    setRespuesta(r.respuesta);
    if (!/^No te entendí|^Todavía no he dicho/.test(r.respuesta) && r.respuesta !== ultima.current) ultima.current = r.respuesta;
    // En manos libres, tras una pregunta de «sí o no» el micrófono se abre solo para oír la respuesta.
    voz.hablar(r.respuesta, r.pedir && manosRef.current ? () => { void voz.empezar({ silencioso: true }); } : undefined);
  };
  const voz = useVoz({ colmadoId, onTexto: alTexto });

  // Tocar una sugerencia equivale a decirla.
  const decir = (frase: string) => { desbloqueada.current = true; voz.callar(); setAbierta(true); alTexto(frase, false); };
  const alMicrofono = () => {
    desbloqueada.current = true;
    setAbierta(true);
    if (voz.estado === "escuchando") voz.parar();
    else void voz.empezar();
  };
  useEffect(() => { if (!abierta && voz.estado !== "reposo") { voz.parar(); voz.callar(); } }, [abierta]); // eslint-disable-line react-hooks/exhaustive-deps
  // Pedidos nuevos: los que ya estaban al abrir no cuentan; los que entran después se anuncian de a uno.
  useEffect(() => {
    if (!cargado) return;
    if (vistos.current === null) { vistos.current = new Set(pedidos.map((p) => p.id)); return; }
    const nuevos = pedidos.filter((p) => !vistos.current!.has(p.id));
    if (!nuevos.length) return;
    nuevos.forEach((p) => vistos.current!.add(p.id));
    if (leerNuevos) setCola((c) => [...c, ...nuevos.filter((p) => p.estado === "pendiente_confirmacion")]);
  }, [pedidos, cargado, leerNuevos]);
  useEffect(() => {
    if (!cola.length || voz.estado !== "reposo" || !desbloqueada.current) return;
    const [p, ...resto] = cola;
    setCola(resto);
    onEnfocar(p.id);
    const texto = pedidoNuevoHablado(p);
    setRespuesta(texto); ultima.current = texto;
    voz.hablar(texto, manosRef.current ? () => { void voz.empezar({ silencioso: true }); } : undefined);
  }, [cola, voz.estado]); // eslint-disable-line react-hooks/exhaustive-deps

  // Manos libres: la pantalla se mantiene encendida (si el navegador lo permite).
  useEffect(() => {
    if (!manosLibres) return;
    let candado: any = null;
    let activo = true;
    const pedir = async () => { try { candado = await (navigator as any).wakeLock?.request("screen"); } catch { /* sin permiso o sin soporte */ } };
    void pedir();
    const alVolver = () => { if (activo && document.visibilityState === "visible") void pedir(); };
    document.addEventListener("visibilitychange", alVolver);
    return () => { activo = false; document.removeEventListener("visibilitychange", alVolver); try { candado?.release?.(); } catch { /* ya liberado */ } };
  }, [manosLibres]);

  const entrarManosLibres = () => {
    desbloqueada.current = true;
    setAbierta(true); setManosLibres(true);
    const n = pedidos.length;
    const t = `Modo manos libres. ${n === 0 ? "No hay pedidos activos. Te aviso cuando llegue uno." : n === 1 ? "Tienes un pedido activo." : `Tienes ${n} pedidos activos.`}`;
    setRespuesta(t); voz.hablar(t);
  };
  const salirManosLibres = () => { voz.parar(); voz.callar(); setManosLibres(false); };
  const activos = useMemo(() => pedidos.length, [pedidos]);

  const escuchando = voz.estado === "escuchando";
  if (manosLibres) {
    return (
      <PantallaManosLibres
        pedido={pedidos.find((p) => p.id === enfocadoId) ?? null} activos={activos} estado={voz.estado} subtitulo={voz.subtitulo}
        respuesta={respuesta} error={voz.error} moneda={moneda} onMicrofono={alMicrofono} onSalir={salirManosLibres}
      />
    );
  }
  return (
    <div className="fixed bottom-[calc(env(safe-area-inset-bottom)+9rem)] right-4 z-[45] lg:bottom-4 flex flex-col items-end gap-2" data-testid="barra-voz">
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
          <button type="button" onClick={entrarManosLibres} className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg border border-emerald-600 text-sm font-semibold text-emerald-700 hover:bg-emerald-50" data-testid="btn-manos-libres">
            <Maximize2 className="h-4 w-4" />Modo manos libres (pantalla grande)
          </button>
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

import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Loader2, Percent } from "lucide-react";
import { FISCAL_POR_DEFECTO, calcularCargos, type ConfigFiscal } from "@shared/fiscal";
import { pedirJSON } from "./IntegracionesSection";

// Plataforma → Impuestos: ITBIS y propina editables (nada va fijo en el código).

type Respuesta = { config: ConfigFiscal; porDefecto: ConfigFiscal; personalizada: boolean };
type Tipo = { slug: string; nombre: string };

const dinero = (n: number) => `RD$${n.toLocaleString("es-DO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function Numero({ id, etiqueta, valor, onChange, ayuda }: { id: string; etiqueta: string; valor: number; onChange: (n: number) => void; ayuda?: string }) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="text-sm font-medium text-slate-700">{etiqueta}</label>
      <div className="flex items-center gap-2">
        <input id={id} type="number" min={0} max={100} step="0.01" value={Number.isFinite(valor) ? valor : ""} onChange={(e) => onChange(e.target.value === "" ? NaN : Number(e.target.value))}
          className="h-10 w-28 rounded-md border border-input bg-background px-3 text-sm" data-testid={`input-${id}`} />
        <span className="text-sm text-slate-500">%</span>
      </div>
      {ayuda && <p className="text-xs text-slate-500">{ayuda}</p>}
    </div>
  );
}

export function ImpuestosSection() {
  const qc = useQueryClient();
  const { data, isLoading, error } = useQuery<Respuesta>({ queryKey: ["/api/admin/fiscal"], queryFn: () => pedirJSON<Respuesta>("GET", "/api/admin/fiscal") });
  const { data: tipos } = useQuery<Tipo[]>({ queryKey: ["/api/tipos-negocio"], queryFn: () => pedirJSON<Tipo[]>("GET", "/api/tipos-negocio").catch(() => []) });
  const [c, setC] = useState<ConfigFiscal>(FISCAL_POR_DEFECTO);
  const [prueba, setPrueba] = useState(1000);
  const [tasaPrueba, setTasaPrueba] = useState<"general" | "reducida" | "exento">("general");
  const [mensaje, setMensaje] = useState<string | null>(null);

  useEffect(() => { if (data) setC(data.config); }, [data]);

  const guardar = useMutation({
    mutationFn: () => pedirJSON("PUT", "/api/admin/fiscal", { itbis: c.itbis, preciosIncluyenItbis: c.preciosIncluyenItbis, propina: c.propina }),
    onSuccess: () => { setMensaje("Guardado."); qc.invalidateQueries({ queryKey: ["/api/admin/fiscal"] }); },
    onError: (e: Error) => setMensaje(e.message),
  });

  if (isLoading) return <Loader2 className="w-6 h-6 animate-spin text-emerald-600" />;
  if (error || !data) return <p className="text-red-700">No se pudo cargar la configuración de impuestos.</p>;

  const conPropina = (slug: string) => c.propina.tipos.includes(slug);
  const alternar = (slug: string) => setC({ ...c, propina: { ...c.propina, tipos: conPropina(slug) ? c.propina.tipos.filter((t) => t !== slug) : [...c.propina.tipos, slug] } });
  const r = calcularCargos(prueba, { tasaItbis: c.itbis[tasaPrueba], preciosIncluyenItbis: c.preciosIncluyenItbis, propinaPorcentaje: c.propina.porcentaje });

  return (
    <div className="space-y-5" data-testid="seccion-impuestos">
      <div>
        <h2 className="text-2xl font-bold text-slate-900 flex items-center gap-2"><Percent className="w-6 h-6 text-emerald-600" />Impuestos</h2>
        <p className="text-sm text-slate-500">ITBIS y propina de la plataforma. Cámbialos aquí cuando cambie la ley; nada está fijo en el código.</p>
      </div>

      <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 space-y-1" data-testid="aviso-impuestos">
        <p className="flex gap-2"><AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" /><span><b>Estos valores todavía no se suman a los pedidos.</b> Por ahora sirven para configurar y probar. Aplicarlos a los totales que pagan los clientes es un paso aparte que se decide después.</span></p>
        <p>Los valores iniciales son un punto de partida. Un contador o la DGII debe confirmarlos antes de usarlos en facturas reales.</p>
      </div>

      <section className="rounded-2xl bg-white p-4 shadow-sm space-y-4">
        <h3 className="font-semibold text-slate-800">ITBIS</h3>
        <div className="flex flex-wrap gap-6">
          <Numero id="itbis-general" etiqueta="Tasa general" valor={c.itbis.general} onChange={(n) => setC({ ...c, itbis: { ...c.itbis, general: n } })} />
          <Numero id="itbis-reducida" etiqueta="Tasa reducida" valor={c.itbis.reducida} onChange={(n) => setC({ ...c, itbis: { ...c.itbis, reducida: n } })} ayuda="Para los productos que la ley marque con tasa reducida." />
          <Numero id="itbis-exento" etiqueta="Exento" valor={c.itbis.exento} onChange={(n) => setC({ ...c, itbis: { ...c.itbis, exento: n } })} ayuda="Productos sin ITBIS." />
        </div>
        <label className="flex items-start gap-2 cursor-pointer">
          <input type="checkbox" className="mt-1 h-4 w-4" checked={c.preciosIncluyenItbis} onChange={(e) => setC({ ...c, preciosIncluyenItbis: e.target.checked })} data-testid="check-precios-incluyen-itbis" />
          <span className="text-sm text-slate-700">Los precios ya incluyen el ITBIS <span className="text-slate-500">(lo normal en República Dominicana). Si lo desmarcas, el ITBIS se suma al precio.</span></span>
        </label>
      </section>

      <section className="rounded-2xl bg-white p-4 shadow-sm space-y-4">
        <h3 className="font-semibold text-slate-800">Propina</h3>
        <Numero id="propina-porcentaje" etiqueta="Porcentaje de propina" valor={c.propina.porcentaje} onChange={(n) => setC({ ...c, propina: { ...c.propina, porcentaje: n } })} ayuda="Se calcula sobre el consumo sin ITBIS." />
        <div className="space-y-2">
          <p className="text-sm font-medium text-slate-700">Tipos de negocio que la cobran</p>
          <div className="flex flex-wrap gap-2">
            {(tipos?.length ? tipos : c.propina.tipos.map((s) => ({ slug: s, nombre: s }))).map((t) => (
              <button key={t.slug} type="button" onClick={() => alternar(t.slug)}
                className={`px-3 py-1.5 rounded-full text-xs ${conPropina(t.slug) ? "bg-emerald-600 text-white" : "bg-slate-100 text-slate-600"}`} data-testid={`tipo-propina-${t.slug}`}>{t.nombre}</button>
            ))}
          </div>
        </div>
      </section>

      <section className="rounded-2xl bg-white p-4 shadow-sm space-y-3">
        <h3 className="font-semibold text-slate-800">Calculadora de prueba</h3>
        <div className="flex flex-wrap items-end gap-4">
          <div className="space-y-1">
            <label htmlFor="prueba-monto" className="text-sm font-medium text-slate-700">Monto de la compra</label>
            <input id="prueba-monto" type="number" min={0} value={prueba} onChange={(e) => setPrueba(Number(e.target.value))} className="h-10 w-36 rounded-md border border-input bg-background px-3 text-sm" data-testid="input-prueba-monto" />
          </div>
          <div className="space-y-1">
            <label htmlFor="prueba-tasa" className="text-sm font-medium text-slate-700">Producto</label>
            <select id="prueba-tasa" value={tasaPrueba} onChange={(e) => setTasaPrueba(e.target.value as typeof tasaPrueba)} className="h-10 rounded-md border border-input bg-background px-3 text-sm">
              <option value="general">Tasa general</option><option value="reducida">Tasa reducida</option><option value="exento">Exento</option>
            </select>
          </div>
        </div>
        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm" data-testid="resultado-prueba">
          <div className="rounded-xl bg-slate-50 p-3"><dt className="text-xs text-slate-500">Base sin ITBIS</dt><dd className="font-semibold">{dinero(r.base)}</dd></div>
          <div className="rounded-xl bg-slate-50 p-3"><dt className="text-xs text-slate-500">ITBIS</dt><dd className="font-semibold" data-testid="prueba-itbis">{dinero(r.itbis)}</dd></div>
          <div className="rounded-xl bg-slate-50 p-3"><dt className="text-xs text-slate-500">Propina</dt><dd className="font-semibold" data-testid="prueba-propina">{dinero(r.propina)}</dd></div>
          <div className="rounded-xl bg-emerald-50 p-3"><dt className="text-xs text-slate-500">Total</dt><dd className="font-semibold text-emerald-800" data-testid="prueba-total">{dinero(r.total)}</dd></div>
        </dl>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => { setMensaje(null); guardar.mutate(); }} disabled={guardar.isPending} className="px-4 py-2 rounded-md bg-emerald-600 text-white text-sm hover:bg-emerald-700 disabled:opacity-50" data-testid="boton-guardar-impuestos">
          {guardar.isPending ? "Guardando…" : "Guardar"}
        </button>
        <button type="button" onClick={() => setC(data.porDefecto)} className="px-4 py-2 rounded-md bg-slate-100 text-slate-700 text-sm" data-testid="boton-valores-iniciales">Volver a los valores iniciales</button>
        {mensaje && <span className="text-sm text-slate-600" data-testid="mensaje-impuestos">{mensaje}</span>}
      </div>
      {data.config.actualizadoPor && data.config.actualizadoEn && (
        <p className="text-xs text-slate-500">Último cambio: {data.config.actualizadoPor}, {new Date(data.config.actualizadoEn).toLocaleString("es-DO")}.</p>
      )}
    </div>
  );
}

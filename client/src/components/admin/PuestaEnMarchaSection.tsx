import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Circle, ListChecks, Loader2 } from "lucide-react";
import { pedirJSON } from "./IntegracionesSection";

// Plataforma → Puesta en marcha: pasos manuales para dejar Delywa listo en República Dominicana.

type Paso = { id: string; grupo: string; titulo: string; detalle: string; opcional?: boolean; seccion?: string; hecho: boolean; fecha: string | null; por: string | null };
type Lista = { pasos: Paso[]; hechos: number; total: number };

export function PuestaEnMarchaSection({ onIr }: { onIr: (seccion: string) => void }) {
  const qc = useQueryClient();
  const { data, isLoading, error } = useQuery<Lista>({ queryKey: ["/api/admin/puesta-en-marcha"], queryFn: () => pedirJSON<Lista>("GET", "/api/admin/puesta-en-marcha") });
  const marcar = useMutation({
    mutationFn: (v: { id: string; hecho: boolean }) => pedirJSON("PUT", `/api/admin/puesta-en-marcha/${v.id}`, { hecho: v.hecho }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["/api/admin/puesta-en-marcha"] }),
  });
  if (isLoading) return <Loader2 className="w-6 h-6 animate-spin text-emerald-600" />;
  if (error || !data) return <p className="text-red-700">No se pudo cargar la lista de puesta en marcha.</p>;

  const grupos = Array.from(new Set(data.pasos.map((p) => p.grupo)));
  const pct = data.total ? Math.round((data.hechos / data.total) * 100) : 0;

  return (
    <div className="space-y-5" data-testid="seccion-puesta-en-marcha">
      <div>
        <h2 className="text-2xl font-bold text-slate-900 flex items-center gap-2"><ListChecks className="w-6 h-6 text-emerald-600" />Puesta en marcha</h2>
        <p className="text-sm text-slate-500">Pasos que se hacen a mano, fuera del código. Márcalos cuando los termines.</p>
      </div>

      <div className="rounded-2xl bg-white p-4 shadow-sm space-y-2">
        <p className="text-sm text-slate-700" data-testid="puesta-progreso">{data.hechos} de {data.total} pasos obligatorios listos</p>
        <div className="h-2 rounded-full bg-slate-100 overflow-hidden"><div className="h-full bg-emerald-500" style={{ width: `${pct}%` }} /></div>
      </div>

      {grupos.map((g) => (
        <section key={g} className="rounded-2xl bg-white p-4 shadow-sm space-y-1">
          <h3 className="font-semibold text-slate-800 mb-1">{g}</h3>
          <ul className="divide-y">
            {data.pasos.filter((p) => p.grupo === g).map((p) => (
              <li key={p.id} className="py-3 flex items-start gap-3" data-testid={`paso-${p.id}`}>
                {p.hecho ? <CheckCircle2 className="w-5 h-5 mt-0.5 text-emerald-600 shrink-0" /> : <Circle className="w-5 h-5 mt-0.5 text-slate-300 shrink-0" />}
                <div className="flex-1 min-w-0">
                  <p className={`text-sm font-medium ${p.hecho ? "text-slate-500 line-through" : "text-slate-900"}`}>
                    {p.titulo}{p.opcional && <span className="ml-2 text-xs font-normal text-slate-400 no-underline">(opcional)</span>}
                  </p>
                  <p className="text-xs text-slate-500">{p.detalle}</p>
                  {p.hecho && p.fecha && <p className="text-xs text-emerald-700 mt-0.5">Hecho el {new Date(p.fecha).toLocaleDateString("es-DO")}{p.por ? ` por ${p.por}` : ""}</p>}
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={marcar.isPending}
                      onClick={() => marcar.mutate({ id: p.id, hecho: !p.hecho })}
                      className={`px-3 py-1 rounded-full text-xs ${p.hecho ? "bg-slate-100 text-slate-600" : "bg-emerald-600 text-white"}`}
                      data-testid={`boton-paso-${p.id}`}
                    >{p.hecho ? "Desmarcar" : "Ya lo hice"}</button>
                    {p.seccion && <button type="button" onClick={() => onIr(p.seccion!)} className="px-3 py-1 rounded-full text-xs bg-slate-100 text-slate-700 hover:bg-emerald-50">Ir a la sección</button>}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

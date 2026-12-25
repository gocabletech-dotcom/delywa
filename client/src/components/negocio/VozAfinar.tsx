import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MAX_JERGA, type JergaVoz } from "@shared/voz";

// Ajustes de la voz: cuánto te entiende, las frases que no entendió y tu jerga propia.
// Aquí todo se guarda al momento: no hace falta el botón de guardar de Ajustes.
type Resumen = { dias: number; entendidas: number; noEntendidas: number; porcentaje: number | null; frases: Array<{ id: number; frase: string; veces: number }> };
type Ajustes = { aprender: boolean; jerga: JergaVoz[] };

export function VozAfinar({ colmadoId }: { colmadoId: number | undefined }) {
  const qc = useQueryClient();
  const [dicho, setDicho] = useState("");
  const [significa, setSignifica] = useState("");
  const [error, setError] = useState("");
  const { data } = useQuery<Resumen>({
    queryKey: ["voz-resumen", colmadoId],
    enabled: !!colmadoId,
    queryFn: async () => { const r = await fetch(`/api/colmados/${colmadoId}/voz/resumen`); if (!r.ok) throw new Error("sin datos"); return r.json(); },
  });
  const { data: ajustes } = useQuery<Ajustes>({
    queryKey: ["voz-ajustes", colmadoId],
    enabled: !!colmadoId,
    queryFn: async () => { const r = await fetch(`/api/colmados/${colmadoId}/voz/ajustes`); if (!r.ok) throw new Error("sin ajustes"); return r.json(); },
  });
  const jerga = ajustes?.jerga ?? [];
  const guardar = useMutation({
    mutationFn: async (cambio: Partial<Ajustes>) => {
      const r = await fetch(`/api/colmados/${colmadoId}/voz/ajustes`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cambio) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "No se pudo guardar");
      return j as Ajustes;
    },
    onSuccess: (nuevo) => { setError(""); qc.setQueryData(["voz-ajustes", colmadoId], nuevo); },
    onError: (e: Error) => setError(e.message),
  });
  const agregar = () => {
    const d = dicho.trim(), s = significa.trim();
    if (!d || !s || jerga.length >= MAX_JERGA) return;
    guardar.mutate({ jerga: [...jerga.filter((j) => j.dicho.toLowerCase() !== d.toLowerCase()), { dicho: d, significa: s }] });
    setDicho(""); setSignifica("");
  };
  const quitarFrase = async (id: number) => {
    await fetch(`/api/colmados/${colmadoId}/voz/frases/${id}`, { method: "DELETE" }).catch(() => {});
    qc.invalidateQueries({ queryKey: ["voz-resumen", colmadoId] });
  };

  return (
    <div className="space-y-3 pt-2" data-testid="voz-afinar">
      <div className="rounded-md bg-slate-50 p-3 text-sm" data-testid="voz-medidor">
        {data && data.porcentaje !== null
          ? <>Esta semana te entendió a la primera <b data-testid="voz-porcentaje">{data.porcentaje}%</b> de las veces ({data.entendidas} de {data.entendidas + data.noEntendidas} órdenes).</>
          : "Todavía no hay órdenes por voz esta semana. Cuando uses el micrófono verás aquí cuánto te entiende."}
      </div>

      <label className="flex items-start gap-2 cursor-pointer">
        <input type="checkbox" className="mt-1 h-4 w-4" checked={ajustes?.aprender !== false} onChange={(e) => guardar.mutate({ aprender: e.target.checked })} data-testid="check-voz-aprender" />
        <span className="text-sm"><b>Guardar las frases que no entendió</b> para que puedas enseñarle tu forma de hablar. Se guarda solo el texto, nunca el audio. Si lo apagas, solo se cuenta cuántas entendió.</span>
      </label>

      {data && data.frases.length > 0 && (
        <div className="space-y-1" data-testid="voz-frases-fallidas">
          <p className="text-sm font-medium">Frases que no entendió</p>
          {data.frases.slice(0, 8).map((f) => (
            <div key={f.id} className="flex items-center gap-2 text-sm">
              <span className="flex-1">«{f.frase}»{f.veces > 1 ? ` · ${f.veces} veces` : ""}</span>
              <Button type="button" size="sm" variant="outline" onClick={() => setDicho(f.frase)} data-testid={`btn-ensenar-${f.id}`}>Enseñar</Button>
              <Button type="button" size="icon" variant="ghost" onClick={() => quitarFrase(f.id)} aria-label="Quitar frase" data-testid={`btn-quitar-frase-${f.id}`}><Trash2 className="h-4 w-4" /></Button>
            </div>
          ))}
        </div>
      )}

      <div className="space-y-2">
        <p className="text-sm font-medium">Tu jerga</p>
        <p className="text-xs text-slate-500">Dile lo que dices tú y lo que significa. Por ejemplo: «dale pa'llá» significa «está listo», o «la fría» significa «Presidente grande».</p>
        {jerga.map((j, i) => (
          <div key={`${j.dicho}-${i}`} className="flex items-center gap-2 text-sm" data-testid={`jerga-${i}`}>
            <span className="flex-1">«{j.dicho}» → «{j.significa}»</span>
            <Button type="button" size="icon" variant="ghost" onClick={() => guardar.mutate({ jerga: jerga.filter((_, k) => k !== i) })} aria-label="Quitar" data-testid={`btn-quitar-jerga-${i}`}><Trash2 className="h-4 w-4" /></Button>
          </div>
        ))}
        {jerga.length < MAX_JERGA && (
          <div className="flex flex-wrap items-center gap-2">
            <Input value={dicho} onChange={(e) => setDicho(e.target.value)} placeholder="Lo que dices" className="w-44" maxLength={60} data-testid="input-jerga-dicho" />
            <span className="text-sm">significa</span>
            <Input value={significa} onChange={(e) => setSignifica(e.target.value)} placeholder="Lo que quieres" className="w-52" maxLength={120} data-testid="input-jerga-significa" />
            <Button type="button" size="sm" onClick={agregar} disabled={!dicho.trim() || !significa.trim() || guardar.isPending} data-testid="btn-agregar-jerga"><Plus className="mr-1 h-4 w-4" />Agregar</Button>
          </div>
        )}
        {error && <p className="text-sm text-red-600" data-testid="voz-ajustes-error">{error}</p>}
      </div>
    </div>
  );
}

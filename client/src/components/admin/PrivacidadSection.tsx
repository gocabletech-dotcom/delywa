import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { pedirJSON } from "./IntegracionesSection";

// Plataforma → Privacidad: solicitudes de «Tus derechos» con su número de caso, estado, nota y fecha límite.

type Estado = "nueva" | "en_proceso" | "resuelta" | "rechazada";
type Caso = {
  id: number; caso: string; tipo: string; nombre: string; correo: string; telefono: string | null; negocio: string | null;
  detalle: string | null; estado: Estado; nota: string | null; fecha: string | number; vence: string; diasRestantes: number | null;
};

const URL = "/api/admin/privacidad";
const TIPOS: Record<string, string> = { acceso: "Ver mis datos", rectificacion: "Corregir mis datos", eliminacion: "Borrar mis datos", oposicion: "Oposición", otro: "Otra consulta" };
const ESTADOS: Record<Estado, string> = { nueva: "Nueva", en_proceso: "En proceso", resuelta: "Resuelta", rechazada: "Rechazada" };
const fecha = (v: string | number) => new Date(v).toLocaleString("es-DO", { dateStyle: "medium", timeStyle: "short" });

function CasoTarjeta({ c }: { c: Caso }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [estado, setEstado] = useState<Estado>(c.estado);
  const [nota, setNota] = useState(c.nota ?? "");
  const guardar = useMutation({
    mutationFn: () => pedirJSON("PATCH", `${URL}/${c.id}`, { estado, nota }),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: [URL] }); toast({ title: "Caso guardado" }); },
    onError: (e: Error) => toast({ title: "No se pudo guardar", description: e.message, variant: "destructive" }),
  });
  const vencido = c.diasRestantes !== null && c.diasRestantes < 0;
  return (
    <Card data-testid={`caso-privacidad-${c.id}`}>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center justify-between gap-2 text-base flex-wrap">
          <span><code>{c.caso}</code> · {TIPOS[c.tipo] ?? c.tipo}</span>
          <Badge variant={c.estado === "nueva" ? "default" : "outline"}>{ESTADOS[c.estado]}</Badge>
        </CardTitle>
        <p className="text-xs text-gray-500">
          {fecha(c.fecha)} · Responder antes del {c.vence}
          {c.diasRestantes !== null && <span className={vencido ? "text-red-600 font-semibold" : ""}> · {vencido ? `vencido hace ${-c.diasRestantes} d` : `${c.diasRestantes} d`}</span>}
        </p>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p><b>{c.nombre}</b> · <a className="underline" href={`mailto:${c.correo}`}>{c.correo}</a>{c.telefono ? ` · ${c.telefono}` : ""}{c.negocio ? ` · Negocio: ${c.negocio}` : ""}</p>
        <p className="whitespace-pre-wrap text-gray-700">{c.detalle || "(sin detalles)"}</p>
        <div className="flex flex-wrap items-center gap-2">
          <select value={estado} onChange={(e) => setEstado(e.target.value as Estado)} className="rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm" aria-label="Estado del caso">
            {Object.entries(ESTADOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <Button size="sm" onClick={() => guardar.mutate()} disabled={guardar.isPending} data-testid={`caso-guardar-${c.id}`}>
            {guardar.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : "Guardar"}
          </Button>
        </div>
        <Textarea value={nota} onChange={(e) => setNota(e.target.value)} rows={2} maxLength={2000} placeholder="Nota interna (no se envía a la persona)" />
      </CardContent>
    </Card>
  );
}

export function PrivacidadSection() {
  const { data, isLoading } = useQuery<{ casos: Caso[]; abiertos: number }>({ queryKey: [URL], queryFn: () => pedirJSON("GET", URL) });
  if (isLoading) return <div className="flex justify-center p-8"><Loader2 className="w-6 h-6 animate-spin text-emerald-600" /></div>;
  const casos = data?.casos ?? [];
  return (
    <div className="space-y-4" data-testid="privacidad-section">
      <p className="text-sm text-gray-600">
        Solicitudes de <a className="underline" href="/derechos" target="_blank" rel="noopener">/derechos</a>. Hay 10 días hábiles para responder. Casos abiertos: <b>{data?.abiertos ?? 0}</b>.
      </p>
      {casos.length === 0 ? <Card><CardContent className="p-6 text-sm text-gray-500">Todavía no hay solicitudes.</CardContent></Card> : casos.map((c) => <CasoTarjeta key={c.id} c={c} />)}
    </div>
  );
}

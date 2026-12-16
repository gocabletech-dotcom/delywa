import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Inbox, Loader2, Send, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { pedirJSON } from "./IntegracionesSection";

// Plataforma → Buzón: soporte@, ventas@… se leen y se contestan aquí (solo texto, sin adjuntos).

type Cuenta = { id: number; direccion: string; nombre: string; activa: boolean; copia: string | null; sinLeer: number };
type Resumen = { id: number; hilo: string; de: string; deNombre: string | null; para: string; asunto: string; resumen: string; leido: boolean; fecha: string };
type Detalle = { mensaje: Resumen & { texto: string; carpeta: string }; hilo: Array<Resumen & { texto: string; carpeta: string }> };

const CARPETAS = [{ id: "entrada", nombre: "Entrada" }, { id: "enviado", nombre: "Enviados" }, { id: "papelera", nombre: "Papelera" }];
const fechaCorta = (f: string) => new Date(f).toLocaleString("es-DO", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export function BuzonSection() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [cuentaId, setCuentaId] = useState<number | null>(null);
  const [carpeta, setCarpeta] = useState("entrada");
  const [abierto, setAbierto] = useState<number | null>(null);
  const [respuesta, setRespuesta] = useState("");
  const [nueva, setNueva] = useState({ direccion: "", nombre: "", copia: "" });
  const [dominio, setDominio] = useState("");

  const { data, isLoading } = useQuery<{ dominio: string; cuentas: Cuenta[] }>({ queryKey: ["/api/admin/buzon"], queryFn: () => pedirJSON("GET", "/api/admin/buzon") });
  const cuenta = data?.cuentas.find((c) => c.id === (cuentaId ?? data.cuentas[0]?.id));
  const { data: lista } = useQuery<{ mensajes: Resumen[] }>({
    queryKey: ["/api/admin/buzon/mensajes", cuenta?.id, carpeta], enabled: !!cuenta,
    queryFn: () => pedirJSON("GET", `/api/admin/buzon/mensajes?cuenta=${cuenta!.id}&carpeta=${carpeta}`),
  });
  const { data: detalle } = useQuery<Detalle>({ queryKey: ["/api/admin/buzon/mensajes", abierto], enabled: abierto !== null, queryFn: () => pedirJSON("GET", `/api/admin/buzon/mensajes/${abierto}`) });
  const refrescar = () => { qc.invalidateQueries({ queryKey: ["/api/admin/buzon"] }); qc.invalidateQueries({ queryKey: ["/api/admin/buzon/mensajes"] }); };
  const fallo = (e: any) => toast({ title: "No se pudo", description: e?.message, variant: "destructive" });

  const crear = useMutation({
    mutationFn: () => pedirJSON("POST", "/api/admin/buzon/cuentas", { direccion: nueva.direccion, nombre: nueva.nombre, copia: nueva.copia }),
    onSuccess: () => { setNueva({ direccion: "", nombre: "", copia: "" }); refrescar(); toast({ title: "Cuenta creada" }); }, onError: fallo,
  });
  const cambiarCuenta = useMutation({ mutationFn: (b: Partial<Cuenta>) => pedirJSON("PATCH", `/api/admin/buzon/cuentas/${cuenta!.id}`, b), onSuccess: refrescar, onError: fallo });
  const guardarDominio = useMutation({
    mutationFn: () => pedirJSON("PUT", "/api/admin/buzon/dominio", { dominio }),
    onSuccess: () => { setDominio(""); refrescar(); toast({ title: "Dominio guardado" }); }, onError: fallo,
  });
  const mover = useMutation({
    mutationFn: (v: { id: number; carpeta: string }) => pedirJSON("PATCH", `/api/admin/buzon/mensajes/${v.id}`, { carpeta: v.carpeta }),
    onSuccess: () => { setAbierto(null); refrescar(); }, onError: fallo,
  });
  const enviar = useMutation({
    mutationFn: () => {
      const m = detalle!.mensaje;
      const asunto = /^\s*re:/i.test(m.asunto) ? m.asunto : `Re: ${m.asunto}`;
      return pedirJSON("POST", "/api/admin/buzon/enviar", { cuenta: cuenta!.id, para: m.carpeta === "enviado" ? m.para : m.de, asunto, cuerpo: respuesta, respondeA: m.id });
    },
    onSuccess: () => { setRespuesta(""); refrescar(); qc.invalidateQueries({ queryKey: ["/api/admin/buzon/mensajes", abierto] }); toast({ title: "Enviado" }); }, onError: fallo,
  });

  if (isLoading) return <Loader2 className="w-6 h-6 animate-spin text-emerald-600" />;
  return (
    <div className="space-y-4" data-testid="seccion-buzon">
      <Card className="bg-white border-0 shadow-sm">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg"><Inbox className="w-5 h-5 text-emerald-600" />Buzón de la plataforma</CardTitle>
          <p className="text-sm text-slate-500">Los correos que llegan a soporte@{data?.dominio} y a las demás cuentas se leen y se contestan aquí. Las respuestas salen por el correo configurado en Integraciones y los clientes contestan a la misma cuenta.</p>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <input value={dominio} onChange={(e) => setDominio(e.target.value)} placeholder={data?.dominio} className="h-9 w-48 rounded-md border border-slate-300 px-2 text-sm" aria-label="Dominio del buzón" data-testid="input-buzon-dominio" />
            <Button size="sm" variant="outline" disabled={!dominio} onClick={() => guardarDominio.mutate()} data-testid="btn-buzon-dominio">Cambiar dominio</Button>
            <span className="text-xs text-slate-500">Debe tener Email Routing activo en Cloudflare con «Send to a Worker» hacia Delywa.</span>
          </div>
          <div className="flex flex-wrap items-end gap-2" data-testid="form-cuenta-nueva">
            <input value={nueva.direccion} onChange={(e) => setNueva({ ...nueva, direccion: e.target.value })} placeholder="soporte" className="h-9 w-32 rounded-md border border-slate-300 px-2 text-sm" aria-label="Dirección" data-testid="input-cuenta-direccion" />
            <input value={nueva.nombre} onChange={(e) => setNueva({ ...nueva, nombre: e.target.value })} placeholder="Nombre (Soporte)" className="h-9 w-40 rounded-md border border-slate-300 px-2 text-sm" aria-label="Nombre de la cuenta" data-testid="input-cuenta-nombre" />
            <input value={nueva.copia} onChange={(e) => setNueva({ ...nueva, copia: e.target.value })} placeholder="Copia a (opcional)" className="h-9 w-52 rounded-md border border-slate-300 px-2 text-sm" aria-label="Correo de copia" data-testid="input-cuenta-copia" />
            <Button size="sm" disabled={!nueva.direccion || !nueva.nombre || crear.isPending} onClick={() => crear.mutate()} data-testid="btn-crear-cuenta">Crear cuenta</Button>
          </div>
        </CardContent>
      </Card>

      {!data?.cuentas.length ? <p className="text-sm text-slate-500" data-testid="buzon-vacio">Todavía no hay cuentas. Crea soporte, ventas o la que necesites.</p> : (
        <Card className="bg-white border-0 shadow-sm">
          <CardContent className="pt-6 space-y-3">
            <div className="flex flex-wrap gap-2" data-testid="cuentas-buzon">
              {data.cuentas.map((c) => (
                <Button key={c.id} size="sm" variant={c.id === cuenta?.id ? "default" : "outline"} onClick={() => { setCuentaId(c.id); setAbierto(null); }} data-testid={`cuenta-${c.direccion}`}>
                  {c.direccion}@{data.dominio}{c.sinLeer > 0 && <span className="ml-2 rounded-full bg-emerald-600 px-1.5 text-xs text-white">{c.sinLeer}</span>}{!c.activa && " (pausada)"}
                </Button>
              ))}
            </div>
            {cuenta && (
              <div className="flex flex-wrap items-center gap-3 text-sm text-slate-600">
                <label className="flex items-center gap-2"><input type="checkbox" checked={cuenta.activa} onChange={(e) => cambiarCuenta.mutate({ activa: e.target.checked })} data-testid="check-cuenta-activa" />Activa (si se pausa, los correos se rechazan)</label>
                {cuenta.copia && <span>Copia a {cuenta.copia}</span>}
              </div>
            )}
            <div className="flex gap-2">{CARPETAS.map((f) => <Button key={f.id} size="sm" variant={carpeta === f.id ? "secondary" : "ghost"} onClick={() => { setCarpeta(f.id); setAbierto(null); }} data-testid={`carpeta-${f.id}`}>{f.nombre}</Button>)}</div>
            <div className="grid gap-3 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
              <ul className="divide-y rounded-lg border border-slate-200" data-testid="lista-mensajes">
                {lista?.mensajes.length === 0 && <li className="p-3 text-sm text-slate-500">No hay correos aquí.</li>}
                {lista?.mensajes.map((m) => (
                  <li key={m.id}>
                    <button type="button" onClick={() => setAbierto(m.id)} className={`w-full p-3 text-left hover:bg-slate-50 ${abierto === m.id ? "bg-slate-50" : ""}`} data-testid={`mensaje-${m.id}`}>
                      <p className={`text-sm ${m.leido ? "text-slate-700" : "font-semibold text-slate-900"}`}>{carpeta === "enviado" ? m.para : (m.deNombre || m.de)}</p>
                      <p className={`truncate text-sm ${m.leido ? "" : "font-semibold"}`}>{m.asunto}</p>
                      <p className="truncate text-xs text-slate-500">{fechaCorta(m.fecha)} · {m.resumen}</p>
                    </button>
                  </li>
                ))}
              </ul>
              <div className="rounded-lg border border-slate-200 p-3 space-y-3" data-testid="detalle-mensaje">
                {!detalle ? <p className="text-sm text-slate-500">Elige un correo para leerlo.</p> : (
                  <>
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-semibold text-slate-800">{detalle.mensaje.asunto}</p>
                      <Button size="sm" variant="ghost" onClick={() => mover.mutate({ id: detalle.mensaje.id, carpeta: detalle.mensaje.carpeta === "papelera" ? "entrada" : "papelera" })} aria-label={detalle.mensaje.carpeta === "papelera" ? "Restaurar" : "A la papelera"} data-testid="btn-papelera">
                        <Trash2 className="w-4 h-4" />{detalle.mensaje.carpeta === "papelera" ? " Restaurar" : ""}
                      </Button>
                    </div>
                    <div className="space-y-3 max-h-96 overflow-y-auto">
                      {detalle.hilo.map((h) => (
                        <div key={h.id} className="rounded-md bg-slate-50 p-2">
                          <p className="text-xs text-slate-500">{h.carpeta === "enviado" ? `Tú → ${h.para}` : `${h.deNombre || h.de} <${h.de}>`} · {fechaCorta(h.fecha)}</p>
                          <p className="whitespace-pre-wrap break-words text-sm text-slate-800">{h.texto}</p>
                        </div>
                      ))}
                    </div>
                    <textarea value={respuesta} onChange={(e) => setRespuesta(e.target.value)} rows={4} placeholder="Escribe tu respuesta…" className="w-full rounded-md border border-slate-300 p-2 text-sm" aria-label="Respuesta" data-testid="input-respuesta" />
                    <Button size="sm" disabled={!respuesta.trim() || enviar.isPending} onClick={() => enviar.mutate()} data-testid="btn-enviar-respuesta">
                      {enviar.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Responder
                    </Button>
                  </>
                )}
              </div>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

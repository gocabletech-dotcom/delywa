import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Home, Loader2 } from "lucide-react";
import { pedirJSON } from "./IntegracionesSection";

// Plataforma → Inicio: lo más importante del día en una pantalla, con atajos.
// Reutiliza los datos de /api/admin/salud (no hay consultas nuevas).

type Resumen = {
  negocios: Record<string, number>;
  cortesia?: { total: number; porRevisar: number };
  pedidos: { ultimas24h: number; ultimos7d: number; vendido7d: number };
  sinPedidos14d: Array<{ id: number }>;
  porVencerSinTarjeta?: Array<{ id: number }>;
  errores: { ultimas24h: number };
  respaldo: { dia: string; estado: string } | null;
  avisos: string[];
};

type Atajo = { id: string; texto: string };

function Cifra({ valor, texto, tono = "slate", onClick }: { valor: string | number; texto: string; tono?: "slate" | "emerald" | "amber" | "red"; onClick?: () => void }) {
  const fondo = { slate: "bg-slate-50 text-slate-900", emerald: "bg-emerald-50 text-emerald-800", amber: "bg-amber-50 text-amber-800", red: "bg-red-50 text-red-800" }[tono];
  const clase = `rounded-xl p-3 text-left ${fondo} ${onClick ? "hover:ring-2 hover:ring-emerald-300 cursor-pointer" : ""}`;
  const cuerpo = <><p className="text-2xl font-bold">{valor}</p><p className="text-xs text-slate-600">{texto}</p></>;
  return onClick ? <button type="button" onClick={onClick} className={clase}>{cuerpo}</button> : <div className={clase}>{cuerpo}</div>;
}

export function InicioSection({ onIr }: { onIr: (seccion: string) => void }) {
  const { data, isLoading, error } = useQuery<Resumen>({ queryKey: ["/api/admin/salud"], queryFn: () => pedirJSON<Resumen>("GET", "/api/admin/salud"), refetchInterval: 60_000 });
  if (isLoading) return <Loader2 className="w-6 h-6 animate-spin text-emerald-600" />;
  if (error || !data) return <p className="text-red-700">No se pudo cargar el resumen de la plataforma.</p>;

  const activos = data.negocios.activo ?? 0;
  const enRevision = data.negocios.pendiente_revision ?? 0;
  const porVencer = data.porVencerSinTarjeta?.length ?? 0;
  const sinPedidos = data.sinPedidos14d.length;
  const atajos: Atajo[] = [
    { id: "negocios", texto: "Negocios" },
    { id: "solicitudes", texto: "Solicitudes" },
    { id: "planes", texto: "Planes" },
    { id: "ingresos", texto: "Ingresos" },
    { id: "salud", texto: "Salud completa" },
    { id: "seguridad", texto: "Respaldos y errores" },
  ];

  return (
    <div className="space-y-5" data-testid="seccion-inicio">
      <div>
        <h2 className="text-2xl font-bold text-slate-900 flex items-center gap-2"><Home className="w-6 h-6 text-emerald-600" />Inicio</h2>
        <p className="text-sm text-slate-500">Cómo va la plataforma hoy. Se actualiza sola cada minuto.</p>
      </div>

      {data.avisos.length > 0 ? (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-1">
          {data.avisos.map((a) => <p key={a} className="flex gap-2 text-amber-900 text-sm"><AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />{a}</p>)}
        </div>
      ) : <p className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-800 text-sm">✅ Todo en orden.</p>}

      <section className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Cifra valor={activos} texto="negocios activos" tono="emerald" onClick={() => onIr("negocios")} />
        <Cifra valor={enRevision} texto="solicitudes en revisión" tono={enRevision ? "amber" : "slate"} onClick={() => onIr("solicitudes")} />
        <Cifra valor={porVencer} texto="por vencer sin tarjeta" tono={porVencer ? "amber" : "slate"} onClick={() => onIr("salud")} />
        <Cifra valor={sinPedidos} texto="activos sin pedidos en 14 días" onClick={() => onIr("salud")} />
        <Cifra valor={data.cortesia?.total ?? 0} texto={data.cortesia?.porRevisar ? `en Cortesía (${data.cortesia.porRevisar} por revisar)` : "negocios en Cortesía"} tono={data.cortesia?.porRevisar ? "amber" : "slate"} onClick={() => onIr("negocios")} />
        <Cifra valor={data.pedidos.ultimas24h} texto="pedidos en 24 horas" tono="emerald" />
        <Cifra valor={data.pedidos.ultimos7d} texto="pedidos en 7 días" />
        <Cifra valor={`RD$${data.pedidos.vendido7d.toLocaleString("es-DO")}`} texto="entregado en 7 días" />
        <Cifra valor={data.errores.ultimas24h} texto="errores del servidor (24 h)" tono={data.errores.ultimas24h ? "red" : "slate"} onClick={() => onIr("seguridad")} />
      </section>

      <section className="rounded-2xl bg-white p-4 shadow-sm space-y-2">
        <h3 className="font-semibold text-slate-800">Último respaldo</h3>
        <p className="text-sm text-slate-600">
          {data.respaldo ? `${data.respaldo.dia} · ${data.respaldo.estado}` : "Todavía no hay respaldo registrado."}
        </p>
      </section>

      <section className="space-y-2">
        <h3 className="font-semibold text-slate-800">Ir a</h3>
        <div className="flex flex-wrap gap-2">
          {atajos.map((a) => (
            <button key={a.id} type="button" onClick={() => onIr(a.id)} className="px-3 py-1.5 rounded-full bg-slate-100 text-sm text-slate-700 hover:bg-emerald-50 hover:text-emerald-700" data-testid={`atajo-${a.id}`}>{a.texto}</button>
          ))}
        </div>
      </section>
    </div>
  );
}

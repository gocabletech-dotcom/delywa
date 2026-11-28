import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { CheckCircle2, Circle, X } from "lucide-react";

// Inicio: lista «Primer día» para el colmado nuevo. Cada paso se marca solo cuando está hecho.
// Se oculta al completar todo o si el dueño la cierra (se recuerda en este aparato).

type Paso = { clave: string; hecho: boolean };
type Datos = { pasos: Paso[]; hechos: number; total: number };

export const TEXTO_PASOS: Record<string, { titulo: string; ayuda: string; href: string }> = {
  logo: { titulo: "Sube tu logo", ayuda: "Sale en el chat y en los tickets.", href: "/negocio/settings?seccion=imagen" },
  ubicacion: { titulo: "Marca tu colmado en el mapa", ayuda: "Para calcular distancias y el costo del envío.", href: "/negocio/settings?seccion=ubicacion" },
  pagos: { titulo: "Elige tus formas de pago", ayuda: "Efectivo, tarjeta o transferencia con tus cuentas.", href: "/negocio/settings?seccion=pagos" },
  producto: { titulo: "Agrega tu primer producto", ayuda: "Con su precio, para el mostrador y el inventario.", href: "/negocio/menu" },
  repartidor: { titulo: "Agrega a tu repartidor", ayuda: "Le llega el acceso a su portal por WhatsApp.", href: "/negocio/deliveries" },
  pedido: { titulo: "Comparte tu enlace o tu QR", ayuda: "Se marca cuando te llegue el primer pedido.", href: "/negocio/chat-config" },
};

const claveCerrado = (id: number) => `delywa-primer-dia-cerrado-${id}`;

export function PrimerDia({ colmadoId }: { colmadoId: number }) {
  const [cerrado, setCerrado] = useState(() => { try { return localStorage.getItem(claveCerrado(colmadoId)) === "1"; } catch { return false; } });
  const { data } = useQuery<Datos | null>({
    queryKey: ["primer-dia", colmadoId],
    queryFn: async () => { const r = await fetch(`/api/colmados/${colmadoId}/primer-dia`); return r.ok ? r.json() : null; },
    enabled: !cerrado,
  });
  if (cerrado || !data || data.hechos >= data.total) return null;
  const cerrar = () => { try { localStorage.setItem(claveCerrado(colmadoId), "1"); } catch { /* sin almacenamiento */ } setCerrado(true); };
  const pct = Math.round((data.hechos / data.total) * 100);
  return (
    <section className="mb-3 sm:mb-4 rounded-2xl bg-white border border-emerald-200 p-4" data-testid="primer-dia">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-bold text-slate-900">Primer día: deja tu colmado listo</h2>
          <p className="text-sm text-slate-600">{data.hechos} de {data.total} listos</p>
        </div>
        <button type="button" onClick={cerrar} className="p-1 text-slate-400 hover:text-slate-700" aria-label="Cerrar la lista" data-testid="primer-dia-cerrar"><X size={18} /></button>
      </div>
      <div className="mt-3 h-2 rounded-full bg-slate-100 overflow-hidden"><div className="h-full bg-emerald-600" style={{ width: `${pct}%` }} /></div>
      <ul className="mt-3 grid sm:grid-cols-2 gap-2">
        {[...data.pasos].sort((a, b) => Number(a.hecho) - Number(b.hecho)).map((p) => {
          const t = TEXTO_PASOS[p.clave];
          if (!t) return null;
          const fila = (
            <div className={`flex items-start gap-2 rounded-xl px-3 py-2 ${p.hecho ? "bg-slate-50" : "bg-emerald-50/60 hover:bg-emerald-50 cursor-pointer"}`} data-testid={`primer-dia-${p.clave}`}>
              {p.hecho ? <CheckCircle2 size={18} className="text-emerald-600 mt-0.5 shrink-0" /> : <Circle size={18} className="text-slate-400 mt-0.5 shrink-0" />}
              <div className="min-w-0">
                <p className={`text-sm font-semibold ${p.hecho ? "text-slate-400 line-through" : "text-slate-900"}`}>{t.titulo}</p>
                {!p.hecho && <p className="text-xs text-slate-600">{t.ayuda}</p>}
              </div>
            </div>
          );
          return <li key={p.clave}>{p.hecho ? fila : <Link href={t.href}>{fila}</Link>}</li>;
        })}
      </ul>
    </section>
  );
}

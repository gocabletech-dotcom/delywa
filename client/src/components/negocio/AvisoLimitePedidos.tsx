import { Link } from "wouter";
import { Gauge, ChevronRight } from "lucide-react";
import { useSuscripcion } from "@/lib/plan";

// Inicio: aviso cuando el negocio va por el 80 % de los pedidos del día que permite su plan.
export const AVISO_DESDE = 0.8;

export function AvisoLimitePedidos({ colmadoId }: { colmadoId: number }) {
  const { data } = useSuscripcion(colmadoId);
  const uso = data?.usoPedidos;
  if (!uso || uso.usados < Math.ceil(uso.limite * AVISO_DESDE)) return null;
  const lleno = uso.usados >= uso.limite;
  return (
    <Link href="/negocio/settings?seccion=plan">
      <div className={`mb-3 sm:mb-4 rounded-2xl border px-4 py-3 flex items-center justify-between gap-3 cursor-pointer ${lleno ? "bg-red-50 border-red-200" : "bg-amber-50 border-amber-200"}`} data-testid="aviso-limite-pedidos">
        <div className="flex items-center gap-3 min-w-0">
          <div className={`w-10 h-10 rounded-xl grid place-items-center shrink-0 ${lleno ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-700"}`}><Gauge size={20} /></div>
          <div className="min-w-0">
            <p className={`font-bold leading-tight ${lleno ? "text-red-900" : "text-amber-900"}`}>
              {lleno ? "Llegaste al límite de pedidos de hoy" : `Llevas ${uso.usados} de ${uso.limite} pedidos de hoy`}
            </p>
            <p className={`text-xs sm:text-sm ${lleno ? "text-red-800" : "text-amber-800"}`}>
              {lleno ? "Los clientes nuevos verán que llamen al colmado. Con el plan Full no hay límite." : "Al llegar a " + uso.limite + ", el chat dejará de tomar pedidos hasta mañana. Con el plan Full no hay límite."}
            </p>
          </div>
        </div>
        <span className={`text-sm font-semibold flex items-center shrink-0 ${lleno ? "text-red-900" : "text-amber-900"}`}>Ver planes <ChevronRight size={16} /></span>
      </div>
    </Link>
  );
}

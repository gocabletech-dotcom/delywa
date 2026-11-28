import { Component, type ErrorInfo, type ReactNode } from "react";
import { VERSION_APP } from "@/version";

// Si una pantalla falla, en vez de quedar en blanco se ve este aviso con «Recargar»,
// y el error se manda al servidor (Plataforma → Seguridad → Errores del sistema, origen «web»).

export function reportarErrorWeb(error: unknown, extra?: string) {
  try {
    const e = error instanceof Error ? error : new Error(String(error));
    const cuerpo = JSON.stringify({
      mensaje: e.message || "Error sin mensaje", pila: `${e.stack ?? ""}${extra ? `\n${extra}` : ""}`.slice(0, 3000),
      ruta: window.location.pathname, version: VERSION_APP,
    });
    void fetch("/api/errores/web", { method: "POST", headers: { "Content-Type": "application/json" }, body: cuerpo, keepalive: true }).catch(() => undefined);
  } catch { /* nunca romper por reportar */ }
}

type Estado = { error: Error | null };

export class AlgoSalioMal extends Component<{ children: ReactNode }, Estado> {
  state: Estado = { error: null };

  static getDerivedStateFromError(error: Error): Estado {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    reportarErrorWeb(error, info.componentStack ?? undefined);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="min-h-screen grid place-items-center bg-slate-50 p-6" data-testid="algo-salio-mal">
        <div className="max-w-sm w-full bg-white border border-slate-200 rounded-2xl p-6 text-center shadow-sm">
          <p className="text-4xl mb-3" aria-hidden>😕</p>
          <h1 className="text-xl font-bold text-slate-900">Algo salió mal</h1>
          <p className="text-slate-600 mt-2 text-sm">Esta pantalla tuvo un problema. Ya nos llegó el aviso. Recarga para seguir trabajando; no se perdió nada de lo guardado.</p>
          <button type="button" onClick={() => window.location.reload()} className="mt-5 w-full h-11 rounded-xl bg-[#17804F] text-white font-semibold" data-testid="boton-recargar">
            Recargar
          </button>
          <a href="/" className="block mt-3 text-sm text-slate-500 underline">Ir al inicio</a>
        </div>
      </div>
    );
  }
}

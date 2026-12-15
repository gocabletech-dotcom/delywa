import { useEffect, useState } from "react";
import { useLocation } from "wouter";

// Aviso de cookies. Delywa solo usa cookies necesarias (sesión y equipo), así que el aviso es
// informativo: explica qué se guarda y manda a la política. Se recuerda en localStorage; si el
// navegador no deja guardar, el aviso se vuelve a mostrar y todo lo demás sigue funcionando.
export const CLAVE_COOKIES = "delywa_cookies_ok";

function yaAceptado(): boolean {
  try { return !!window.localStorage.getItem(CLAVE_COOKIES); } catch { return false; }
}

export function AvisoCookies() {
  const [ruta] = useLocation();
  const [visible, setVisible] = useState(false);

  // Sale cuando la página terminó de cargar: no compite con lo primero que se ve ni hace bajar
  // otra letra antes de tiempo.
  useEffect(() => {
    if (yaAceptado()) return;
    if (document.readyState === "complete") { setVisible(true); return; }
    const mostrar = () => setVisible(true);
    window.addEventListener("load", mostrar, { once: true });
    return () => window.removeEventListener("load", mostrar);
  }, []);

  // En los documentos legales no se muestra: ya están leyendo la política.
  if (!visible || ruta.startsWith("/legal")) return null;

  const aceptar = () => {
    try { window.localStorage.setItem(CLAVE_COOKIES, new Date().toISOString().slice(0, 10)); } catch { /* sin almacenamiento: se mostrará de nuevo */ }
    setVisible(false);
  };

  return (
    <div
      role="region"
      aria-label="Aviso de cookies"
      data-testid="aviso-cookies"
      // En la portada, con la letra de la portada (así el teléfono no baja la letra del panel solo para el aviso).
      style={ruta === "/" ? { fontFamily: "Nunito, 'Inter', sans-serif" } : undefined}
      className="fixed inset-x-3 bottom-3 z-50 mx-auto max-w-xl rounded-xl border border-gray-200 bg-white p-4 shadow-lg"
    >
      <p className="text-sm font-semibold text-gray-900">Usamos solo cookies necesarias</p>
      <p className="mt-1 text-sm text-gray-600">
        Sirven para mantener tu sesión abierta y proteger tu cuenta. No usamos cookies de publicidad ni de rastreo.{" "}
        <a className="underline text-emerald-700" href="/legal#privacidad">Ver la política de privacidad</a>
      </p>
      <button
        type="button"
        onClick={aceptar}
        data-testid="boton-cookies-entendido"
        className="mt-3 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700"
      >
        Entendido
      </button>
    </div>
  );
}

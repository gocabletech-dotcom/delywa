// Botón «Conectar con Facebook»: registro integrado de WhatsApp (Embedded Signup) de Meta.
// El negocio entra con su Facebook, elige o crea su cuenta de WhatsApp Business y su número, y Meta
// devuelve un código de un solo uso (vence en ~30 s) más los ids del número y de la cuenta. El servidor
// cambia el código por el token del negocio, suscribe la app a esa cuenta y registra el número con el PIN.
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, CheckCircle2, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type MetaConfig = { configured: boolean; appId?: string; configId?: string; version?: string };
type Sesion = { phoneNumberId?: string; wabaId?: string };
declare global {
  interface Window { FB?: any; fbAsyncInit?: () => void }
}

let cargaSdk: Promise<void> | null = null;
function cargarSdk(appId: string, version: string): Promise<void> {
  if (cargaSdk) return cargaSdk;
  cargaSdk = new Promise((resolve, reject) => {
    window.fbAsyncInit = () => {
      window.FB.init({ appId, autoLogAppEvents: true, xfbml: false, version });
      resolve();
    };
    const s = document.createElement("script");
    s.src = "https://connect.facebook.net/en_US/sdk.js";
    s.async = true; s.defer = true; s.crossOrigin = "anonymous";
    s.onerror = () => { cargaSdk = null; reject(new Error("No se pudo cargar Facebook. Revisa tu conexión o un bloqueador de anuncios.")); };
    document.body.appendChild(s);
  });
  return cargaSdk;
}

export default function ConectarWhatsApp({ colmadoId, conectado }: { colmadoId: number; conectado: boolean }) {
  const queryClient = useQueryClient();
  const { data: cfg } = useQuery<MetaConfig>({ queryKey: ["meta-config"], queryFn: () => fetch("/api/meta/config").then((r) => r.json()) });
  const [pin, setPin] = useState("");
  const [estado, setEstado] = useState<{ tipo: "nada" | "trabajando" | "ok" | "error"; texto?: string; avisos?: string[] }>({ tipo: "nada" });
  const sesion = useRef<Sesion>({});

  // Meta manda por mensaje de ventana el número y la cuenta que eligió el negocio.
  useEffect(() => {
    const oir = (e: MessageEvent) => {
      if (typeof e.origin !== "string" || !/^https:\/\/([a-z0-9-]+\.)*facebook\.com$/.test(e.origin)) return;
      try {
        const d = typeof e.data === "string" ? JSON.parse(e.data) : e.data;
        if (d?.type !== "WA_EMBEDDED_SIGNUP") return;
        if (String(d.event || "").startsWith("FINISH")) sesion.current = { phoneNumberId: d.data?.phone_number_id, wabaId: d.data?.waba_id };
        else if (d.event === "CANCEL") setEstado({ tipo: "error", texto: d.data?.error_message ? `Facebook dijo: ${d.data.error_message}` : "Se cerró la ventana de Facebook antes de terminar." });
      } catch { /* mensajes que no son de WhatsApp */ }
    };
    window.addEventListener("message", oir);
    return () => window.removeEventListener("message", oir);
  }, []);

  if (!cfg) return null;
  if (!cfg.configured) {
    return <p className="text-sm text-gray-600" data-testid="texto-meta-sin-configurar">La conexión con Facebook todavía no está lista en la plataforma. Avísale al administrador de Delywa.</p>;
  }

  const conectar = async () => {
    if (!/^\d{6}$/.test(pin)) { setEstado({ tipo: "error", texto: "Escribe un PIN de 6 números." }); return; }
    setEstado({ tipo: "trabajando", texto: "Abriendo Facebook…" });
    sesion.current = {};
    try {
      await cargarSdk(cfg.appId!, cfg.version || "v24.0");
    } catch (e) {
      setEstado({ tipo: "error", texto: (e as Error).message }); return;
    }
    window.FB.login((resp: any) => {
      const code = resp?.authResponse?.code;
      if (!code) { setEstado((s) => s.tipo === "error" ? s : { tipo: "error", texto: "No se terminó la conexión con Facebook." }); return; }
      setEstado({ tipo: "trabajando", texto: "Conectando tu número…" });
      // El mensaje con el número puede llegar justo después del código: se espera un momento.
      setTimeout(async () => {
        try {
          const r = await fetch("/api/whatsapp/oauth/callback", {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ code, colmadoId, pin, ...sesion.current }),
          });
          const j = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(j.error || "No se pudo conectar");
          setEstado({ tipo: "ok", texto: j.message, avisos: j.avisos || [] });
          setPin("");
          queryClient.invalidateQueries({ queryKey: ["colmado", colmadoId] });
        } catch (e) {
          setEstado({ tipo: "error", texto: (e as Error).message });
        }
      }, 1500);
    }, {
      config_id: cfg.configId,
      response_type: "code",
      override_default_response_type: true,
      extras: { setup: {} },
    });
  };

  return (
    <div className="space-y-3" data-testid="conectar-whatsapp">
      <p className="text-sm text-gray-700">
        {conectado
          ? "Si cambiaste de número o algo dejó de funcionar, vuelve a conectarlo."
          : "Entra con tu Facebook, elige o crea la cuenta de WhatsApp Business de tu negocio y verifica el número. Así tus clientes te escriben a tu WhatsApp y Delywa les contesta."}
      </p>
      <div className="space-y-1 max-w-xs">
        <Label htmlFor="pin-whatsapp">PIN de 6 números para tu número de WhatsApp</Label>
        <Input id="pin-whatsapp" inputMode="numeric" autoComplete="off" maxLength={6} value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))} data-testid="input-pin-whatsapp" />
        <p className="text-xs text-gray-500">Protege tu número (verificación en dos pasos). Guárdalo: Meta lo pide si lo vuelves a conectar. Si ya tenías uno, usa el mismo.</p>
      </div>
      <Button onClick={conectar} disabled={estado.tipo === "trabajando"} className="bg-[#1877F2] hover:bg-[#166fe0] text-white" data-testid="button-conectar-whatsapp">
        {estado.tipo === "trabajando" ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
        {estado.tipo === "trabajando" ? estado.texto : conectado ? "Volver a conectar con Facebook" : "Conectar WhatsApp con Facebook"}
      </Button>
      {estado.tipo === "ok" && (
        <div className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-900" data-testid="conectar-ok">
          <p className="flex items-center gap-2 font-medium"><CheckCircle2 className="w-4 h-4" />{estado.texto}</p>
          {estado.avisos?.map((a) => <p key={a} className="mt-1 text-amber-800">• {a}</p>)}
        </div>
      )}
      {estado.tipo === "error" && (
        <p className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800" data-testid="conectar-error">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />{estado.texto}
        </p>
      )}
    </div>
  );
}

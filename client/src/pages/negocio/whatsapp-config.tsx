import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Loader2, CheckCircle2, AlertCircle, Smartphone, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import NegocioLayout from "@/components/negocio/NegocioLayout";
import ConectarWhatsApp from "@/components/negocio/ConectarWhatsApp";

export default function WhatsAppConfigPage() {
  const [, setLocation] = useLocation();
  const { user, isLoading: authLoading, isAuthenticated } = useAuth();

  const { data: roleData } = useQuery({
    queryKey: ["user-role"],
    queryFn: async () => {
      const res = await fetch("/api/user/role");
      if (!res.ok) return null;
      return res.json();
    },
    enabled: isAuthenticated,
  });

  const colmadoId = roleData?.colmadoId;

  const { data: colmado, isLoading: colmadoLoading } = useQuery({
    queryKey: ["colmado", colmadoId],
    queryFn: async () => {
      const res = await fetch(`/api/colmados/${colmadoId}`);
      if (!res.ok) throw new Error("Error al cargar negocio");
      return res.json();
    },
    enabled: !!colmadoId,
  });

  useEffect(() => {
    if (!authLoading && !isAuthenticated) {
      window.location.href = "/login";
    }
  }, [authLoading, isAuthenticated]);

  if (authLoading || colmadoLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!colmadoId) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 p-4">
        <Card className="max-w-md w-full">
          <CardContent className="pt-6 text-center">
            <AlertCircle className="w-12 h-12 text-yellow-500 mx-auto mb-4" />
            <p className="text-gray-600">Debes tener un negocio registrado para ver esta pagina</p>
            <Button onClick={() => setLocation("/negocio/dashboard")} className="mt-4">
              Volver
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const isConfigured = !!colmado?.whatsappConfigured;
  // Conectar el número es del dueño (y de la plataforma); el resto del equipo solo lo ve.
  const puedeConectar = roleData?.role === "colmado_owner" || roleData?.role === "platform_admin";

  return (
    <NegocioLayout title="WhatsApp" activeNav="whatsapp-config">
      <div className="flex-1 overflow-auto" data-testid="whatsapp-config-page">
      <main className="max-w-4xl mx-auto p-3 sm:p-4 space-y-4 sm:space-y-6">
        {isConfigured ? (
          <Card className="border-green-200 bg-green-50">
            <CardContent className="pt-4 sm:pt-6">
              <div className="flex items-start sm:items-center gap-3">
                <CheckCircle2 className="w-6 h-6 sm:w-8 sm:h-8 text-green-600 shrink-0 mt-0.5 sm:mt-0" />
                <div>
                  <p className="font-semibold text-green-900 text-base sm:text-lg">WhatsApp Configurado</p>
                  <p className="text-xs sm:text-sm text-green-700">Tu negocio esta configurado para recibir pedidos por WhatsApp</p>
                </div>
              </div>
            </CardContent>
          </Card>
        ) : (
          <Card className="border-yellow-200 bg-yellow-50">
            <CardContent className="pt-4 sm:pt-6">
              <div className="flex items-start sm:items-center gap-3">
                <AlertCircle className="w-6 h-6 sm:w-8 sm:h-8 text-yellow-600 shrink-0 mt-0.5 sm:mt-0" />
                <div>
                  <p className="font-semibold text-yellow-900 text-base sm:text-lg">WhatsApp No Configurado</p>
                  <p className="text-xs sm:text-sm text-yellow-700">{puedeConectar ? "Conecta tu número abajo con el botón de Facebook." : "Pídele al dueño del negocio que conecte el WhatsApp."}</p>
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Smartphone className="w-5 h-5 text-primary" />
              <CardTitle>Datos de Conexion WhatsApp</CardTitle>
            </div>
            <CardDescription className="flex items-center gap-1">
              <Lock className="w-3 h-3" />
              {puedeConectar ? "Datos del número conectado" : "Solo lectura: el dueño del negocio conecta el WhatsApp"}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label>Conexion</Label>
              <div className="p-3 bg-gray-100 rounded-lg border text-sm text-gray-700" data-testid="text-whatsapp-conexion">
                {isConfigured ? "WhatsApp Business (Meta)" : "No configurado"}
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="numero-whatsapp">Número de WhatsApp del negocio</Label>
              {puedeConectar ? (
                <NumeroEditable colmadoId={colmadoId} actual={colmado?.whatsappNumero || ""} />
              ) : (
                <div className="p-3 bg-gray-100 rounded-lg border text-sm text-gray-700" data-testid="text-whatsapp-numero">
                  {colmado?.whatsappNumero || "No configurado"}
                </div>
              )}
            </div>
            {puedeConectar && <BotWhatsApp colmadoId={colmadoId} />}
            {puedeConectar && <UsoWhatsApp colmadoId={colmadoId} />}
          </CardContent>
        </Card>

        {puedeConectar ? (
          <Card>
            <CardHeader>
              <CardTitle>{isConfigured ? "Volver a conectar" : "Conectar tu WhatsApp"}</CardTitle>
              <CardDescription>Con la cuenta oficial de WhatsApp Business de Meta.</CardDescription>
            </CardHeader>
            <CardContent>
              <ConectarWhatsApp colmadoId={colmadoId} conectado={isConfigured} />
            </CardContent>
          </Card>
        ) : (
          <Card className="border-blue-100 bg-blue-50/50">
            <CardContent className="pt-4 sm:pt-6">
              <div className="flex items-start gap-3">
                <Lock className="w-4 h-4 sm:w-5 sm:h-5 text-blue-500 mt-0.5 shrink-0" />
                <p className="text-xs sm:text-sm text-blue-700">Solo el dueño del negocio puede conectar o cambiar el WhatsApp.</p>
              </div>
            </CardContent>
          </Card>
        )}
      </main>
      </div>
    </NegocioLayout>
  );
}

/** El dueño cambia aquí el número de su negocio (con el código del país). Al conectar con Facebook se pone solo. */
function NumeroEditable({ colmadoId, actual }: { colmadoId: number; actual: string }) {
  const [valor, setValor] = useState(actual);
  const [guardando, setGuardando] = useState(false);
  const queryClient = useQueryClient();
  const { toast } = useToast();
  useEffect(() => setValor(actual), [actual]);
  const limpio = valor.replace(/\D/g, "");
  const guardar = async () => {
    setGuardando(true);
    try {
      const r = await fetch(`/api/colmados/${colmadoId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ whatsappNumero: limpio }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "No se pudo guardar");
      queryClient.invalidateQueries({ queryKey: ["colmado", colmadoId] });
      toast({ title: "Número guardado", description: limpio });
    } catch (e) {
      toast({ title: "No se guardó", description: (e as Error).message, variant: "destructive" });
    } finally {
      setGuardando(false);
    }
  };
  return (
    <div className="space-y-1">
      <div className="flex gap-2">
        <Input id="numero-whatsapp" inputMode="tel" value={valor} onChange={(e) => setValor(e.target.value)} placeholder="18095551234" data-testid="input-whatsapp-numero" />
        <Button onClick={guardar} disabled={guardando || !limpio || limpio === actual} data-testid="button-guardar-numero">
          {guardando ? <Loader2 className="w-4 h-4 animate-spin" /> : "Guardar"}
        </Button>
      </div>
      <p className="text-xs text-gray-500">Con el código del país, por ejemplo 18095551234. Si conectas WhatsApp con Facebook, se pone solo.</p>
    </div>
  );
}

type EstadoBot = { modo: "pasos" | "openai"; elegido: "pasos" | "openai" | null; hayOpenAI: boolean };

/** DELYWA fase 2: qué bot contesta el WhatsApp del negocio. */
function BotWhatsApp({ colmadoId }: { colmadoId: number }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { data } = useQuery<EstadoBot>({
    queryKey: ["bot-whatsapp", colmadoId],
    queryFn: async () => { const r = await fetch(`/api/colmados/${colmadoId}/bot-whatsapp`); if (!r.ok) throw new Error("No se pudo leer"); return r.json(); },
  });
  const cambiar = async (modo: "pasos" | "openai") => {
    const r = await fetch(`/api/colmados/${colmadoId}/bot-whatsapp`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ modo }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { toast({ title: "No se cambió", description: j.error || "Intenta de nuevo", variant: "destructive" }); return; }
    queryClient.invalidateQueries({ queryKey: ["bot-whatsapp", colmadoId] });
    toast({ title: modo === "pasos" ? "Bot por pasos activado" : "Bot con OpenAI activado" });
  };
  if (!data) return null;
  const opcion = (modo: "pasos" | "openai", titulo: string, texto: string, deshabilitado = false) => (
    <button type="button" disabled={deshabilitado} onClick={() => cambiar(modo)} data-testid={`bot-${modo}`}
      className={`w-full text-left p-3 rounded-lg border min-w-0 ${data.modo === modo ? "border-green-600 bg-green-50" : "border-gray-200 bg-white"} ${deshabilitado ? "opacity-50" : ""}`}>
      <div className="font-medium text-sm">{data.modo === modo ? "✅ " : ""}{titulo}</div>
      <div className="text-xs text-gray-600 mt-1">{texto}</div>
    </button>
  );
  return (
    <div className="space-y-2" data-testid="bot-whatsapp">
      <Label>Bot que contesta el WhatsApp</Label>
      {opcion("pasos", "Por pasos (recomendado)", "El mismo bot del chat web: toma el pedido paso a paso, con botones. No necesita OpenAI. Cumple las reglas de Meta.")}
      {opcion("openai", "Con OpenAI", data.hayOpenAI ? "El bot anterior con inteligencia artificial de OpenAI (tiene costo por uso)." : "Necesita la llave de OpenAI en Plataforma → Integraciones.", !data.hayOpenAI)}
    </div>
  );
}

type Uso = { formulario: { creado: boolean; activo: boolean; tieneCuenta: boolean; error?: string | null }; enviados: number; fallidos: number; costoUsd: number; pedidos: number; porPedido: number | null; avisoEnCamino: boolean; tarifas: { restoLatinoamerica: number }; gratisPorMes: number; gratisRestantes: number };

/** DELYWA: cuántos mensajes de WhatsApp salieron este mes y cuánto cobra Meta, más qué avisos se mandan. */
function UsoWhatsApp({ colmadoId }: { colmadoId: number }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { data } = useQuery<Uso>({
    queryKey: ["whatsapp-uso", colmadoId],
    queryFn: async () => { const r = await fetch(`/api/colmados/${colmadoId}/whatsapp-uso`); if (!r.ok) throw new Error("No se pudo leer"); return r.json(); },
  });
  if (!data) return null;
  const cambiarEnCamino = async (enCamino: boolean) => {
    const r = await fetch(`/api/colmados/${colmadoId}/whatsapp-avisos`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enCamino }) });
    if (!r.ok) { toast({ title: "No se cambió", variant: "destructive" }); return; }
    queryClient.invalidateQueries({ queryKey: ["whatsapp-uso", colmadoId] });
    toast({ title: enCamino ? "Se avisará «en camino» por WhatsApp" : "Ya no se avisará «en camino» por WhatsApp" });
  };
  return (
    <div className="space-y-2" data-testid="uso-whatsapp">
      <Label>Mensajes de WhatsApp este mes</Label>
      <div className="p-3 rounded-lg border border-gray-200 bg-white text-sm space-y-1 min-w-0">
        <div><b data-testid="uso-enviados">{data.enviados}</b> de {data.gratisPorMes} gratis · {data.gratisRestantes > 0 ? <>quedan <b>{data.gratisRestantes}</b> gratis este mes</> : <>Meta cobra aprox. <b data-testid="uso-costo">US${data.costoUsd.toFixed(2)}</b></>}</div>
        <div className="text-gray-600">{data.pedidos} pedidos{data.porPedido ? ` · unos ${data.porPedido} mensajes por pedido` : ""}{data.fallidos ? ` · ${data.fallidos} no llegaron` : ""}</div>
        <div className="text-xs text-gray-500">Meta regala {data.gratisPorMes} mensajes al mes por número; después cobra cada mensaje al cliente (unos US${data.tarifas.restoLatinoamerica} en RD). Lo que escribe el cliente y el chat web son gratis.</div>
      </div>
      <FormularioPedido colmadoId={colmadoId} estado={data.formulario} />
      <label className="flex items-center justify-between gap-3 p-3 rounded-lg border border-gray-200 bg-white text-sm min-w-0">
        <span className="min-w-0">Avisar «Tu pedido va en camino» por WhatsApp<br /><span className="text-xs text-gray-500">Es 1 mensaje más por pedido. El aviso de «entregado» ya no se manda por WhatsApp.</span></span>
        <Switch checked={data.avisoEnCamino} onCheckedChange={cambiarEnCamino} data-testid="switch-aviso-en-camino" />
      </label>
    </div>
  );
}

/** DELYWA: formulario de pedido dentro de WhatsApp (2 mensajes por pedido). */
function FormularioPedido({ colmadoId, estado }: { colmadoId: number; estado: Uso["formulario"] }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [creando, setCreando] = useState(false);
  const refrescar = () => queryClient.invalidateQueries({ queryKey: ["whatsapp-uso", colmadoId] });
  const crear = async () => {
    setCreando(true);
    try {
      const r = await fetch(`/api/colmados/${colmadoId}/formulario-whatsapp`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) toast({ title: "No se creó el formulario", description: j.error || "Intenta de nuevo", variant: "destructive" });
      else toast({ title: "Formulario de pedido creado", description: "Ya los clientes pueden pedir llenando el formulario." });
      refrescar();
    } finally { setCreando(false); }
  };
  const cambiar = async (activo: boolean) => {
    const r = await fetch(`/api/colmados/${colmadoId}/formulario-whatsapp`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ activo }) });
    if (!r.ok) { toast({ title: "No se cambió", variant: "destructive" }); return; }
    refrescar();
  };
  return (
    <div className="p-3 rounded-lg border border-gray-200 bg-white text-sm space-y-2 min-w-0" data-testid="formulario-pedido">
      <div className="flex items-center justify-between gap-3 min-w-0">
        <span className="min-w-0"><b>Formulario de pedido</b><br /><span className="text-xs text-gray-500">El cliente llena productos, dirección y pago de una vez. Un pedido gasta unos 2 mensajes en vez de 7.</span></span>
        {estado.creado && <Switch checked={estado.activo} onCheckedChange={cambiar} data-testid="switch-formulario" />}
      </div>
      {!estado.creado && (
        <Button size="sm" onClick={crear} disabled={creando} data-testid="crear-formulario">
          {creando ? "Creando…" : "Crear formulario en WhatsApp"}
        </Button>
      )}
      {estado.error && <p className="text-xs text-red-600 break-words" data-testid="error-formulario">⚠️ Meta no aceptó la versión nueva del formulario: {estado.error}</p>}
      {estado.creado && <Button size="sm" variant="outline" onClick={crear} disabled={creando}>{creando ? "Creando…" : "Volver a crear"}</Button>}
    </div>
  );
}

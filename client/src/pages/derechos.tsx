import { useState } from "react";
import { Link } from "wouter";
import { ArrowLeft, CheckCircle, Loader2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";

// «Tus derechos»: pedir acceso, rectificación, eliminación u oposición sobre tus datos (Ley 172-13).
// La solicitud recibe un número de caso y la plataforma responde en un máximo de 10 días hábiles.

const TIPOS = [
  { id: "acceso", texto: "Ver mis datos (acceso)" },
  { id: "rectificacion", texto: "Corregir mis datos (rectificación)" },
  { id: "eliminacion", texto: "Borrar mis datos (cancelación)" },
  { id: "oposicion", texto: "Oponerme a que usen mis datos" },
  { id: "otro", texto: "Otra consulta de privacidad" },
];

export default function DerechosPage() {
  const [tipo, setTipo] = useState("acceso");
  const [nombre, setNombre] = useState("");
  const [correo, setCorreo] = useState("");
  const [telefono, setTelefono] = useState("");
  const [negocio, setNegocio] = useState("");
  const [detalle, setDetalle] = useState("");
  const [declaro, setDeclaro] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState("");
  const [listo, setListo] = useState<{ caso: string; responderAntes: string } | null>(null);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setEnviando(true);
    try {
      const res = await fetch("/api/privacidad/solicitud", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tipo, nombre, correo, telefono, negocio, detalle, declaro }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "No se pudo enviar. Intenta de nuevo.");
      setListo({ caso: data.caso, responderAntes: data.responderAntes });
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo enviar. Intenta de nuevo.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="min-h-screen bg-gray-50 py-10 px-4">
      <div className="max-w-xl mx-auto">
        <Link href="/" className="inline-flex items-center text-emerald-700 hover:underline mb-4">
          <ArrowLeft size={16} className="mr-1" /> Volver al inicio
        </Link>
        <Card data-testid="derechos-page">
          <CardHeader>
            <CardTitle className="text-2xl">Tus derechos sobre tus datos</CardTitle>
            <p className="text-gray-600 text-sm">
              Puedes pedir ver, corregir o borrar tus datos, u oponerte a su uso. Es gratis. Te damos un número de caso y respondemos en un
              máximo de 10 días hábiles. Si eres cliente de un colmado, ese negocio es el responsable de tus datos y te ayudamos a responder.
            </p>
          </CardHeader>
          <CardContent>
            {listo ? (
              <div className="text-center space-y-3" data-testid="derechos-listo">
                <CheckCircle className="w-12 h-12 text-emerald-600 mx-auto" />
                <p className="font-semibold">Recibimos tu solicitud</p>
                <p>Tu número de caso es <b data-testid="derechos-caso">{listo.caso}</b>. Guárdalo por si necesitas escribirnos.</p>
                <p className="text-sm text-gray-600">Te responderemos a más tardar el {listo.responderAntes}. Podemos pedirte que confirmes tu identidad.</p>
              </div>
            ) : (
              <form onSubmit={enviar} className="space-y-4">
                <div>
                  <Label htmlFor="tipo">¿Qué quieres pedir?</Label>
                  <select id="tipo" value={tipo} onChange={(e) => setTipo(e.target.value)} className="mt-1 w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm">
                    {TIPOS.map((t) => <option key={t.id} value={t.id}>{t.texto}</option>)}
                  </select>
                </div>
                <div>
                  <Label htmlFor="nombre">Tu nombre</Label>
                  <Input id="nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={80} required autoComplete="name" />
                </div>
                <div>
                  <Label htmlFor="correo">Tu correo</Label>
                  <Input id="correo" type="email" value={correo} onChange={(e) => setCorreo(e.target.value)} maxLength={120} required autoComplete="email" />
                </div>
                <div>
                  <Label htmlFor="telefono">Tu teléfono o WhatsApp (opcional)</Label>
                  <Input id="telefono" value={telefono} onChange={(e) => setTelefono(e.target.value)} maxLength={25} autoComplete="tel" />
                </div>
                <div>
                  <Label htmlFor="negocio">Colmado o negocio al que le escribiste (opcional)</Label>
                  <Input id="negocio" value={negocio} onChange={(e) => setNegocio(e.target.value)} maxLength={80} />
                </div>
                <div>
                  <Label htmlFor="detalle">Cuéntanos más (opcional)</Label>
                  <Textarea id="detalle" value={detalle} onChange={(e) => setDetalle(e.target.value)} maxLength={1500} rows={4} />
                </div>
                <label className="flex items-start gap-2 text-sm text-gray-700">
                  <input type="checkbox" checked={declaro} onChange={(e) => setDeclaro(e.target.checked)} className="mt-1" data-testid="derechos-declaro" />
                  <span>Declaro que soy la persona a quien pertenecen estos datos o su representante.</span>
                </label>
                {error && <p role="alert" className="text-sm text-red-600" data-testid="derechos-error">{error}</p>}
                <Button type="submit" disabled={enviando} className="w-full bg-emerald-600 hover:bg-emerald-700" data-testid="derechos-enviar">
                  {enviando ? <Loader2 className="w-4 h-4 animate-spin" /> : "Enviar solicitud"}
                </Button>
                <p className="text-xs text-gray-500">
                  Usaremos estos datos solo para atender tu solicitud. Más detalles en la <a className="underline" href="/legal#privacidad">Política de privacidad</a>.
                </p>
              </form>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

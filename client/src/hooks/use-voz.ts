import { useCallback, useEffect, useRef, useState } from "react";

// Delywa por voz: oír (micrófono del navegador, o Whisper si el navegador no sabe) y hablar (voz del teléfono).
// Solo se escucha cuando el colmadero toca el micrófono; nunca queda abierto solo.

export type EstadoVoz = "reposo" | "escuchando" | "pensando" | "hablando";

const CLAVE_VELOCIDAD = "delywa-voz-velocidad";
const leerVelocidad = () => { try { const v = Number(localStorage.getItem(CLAVE_VELOCIDAD)); return v >= 0.6 && v <= 1.6 ? v : 1; } catch { return 1; } };
export const guardarVelocidad = (v: number) => { try { localStorage.setItem(CLAVE_VELOCIDAD, String(v)); } catch { /* sin almacenamiento */ } };
export { leerVelocidad };

const reconocimientoDelNavegador = (): any => (typeof window === "undefined" ? null : (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition || null);
// En iPhone y iPad el reconocimiento del navegador falla seguido: ahí manda Whisper.
const esApple = () => typeof navigator !== "undefined" && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
export const puedeHablar = () => typeof window !== "undefined" && "speechSynthesis" in window;
export const puedeGrabar = () => typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined";

function elegirVoz(): SpeechSynthesisVoice | undefined {
  const voces = window.speechSynthesis.getVoices();
  for (const pref of ["es-DO", "es-US", "es-MX", "es-419", "es-"]) {
    const v = voces.find((x) => x.lang.replace("_", "-").startsWith(pref));
    if (v) return v;
  }
  return undefined;
}

export function useVoz({ colmadoId, onTexto }: { colmadoId: number | undefined; onTexto: (texto: string) => void }) {
  const [estado, setEstado] = useState<EstadoVoz>("reposo");
  const [subtitulo, setSubtitulo] = useState("");
  const [error, setError] = useState("");
  const recRef = useRef<any>(null);
  const grabRef = useRef<{ rec: MediaRecorder; flujo: MediaStream; corte: ReturnType<typeof setTimeout> } | null>(null);
  const alTexto = useRef(onTexto);
  alTexto.current = onTexto;

  const callar = useCallback(() => { try { window.speechSynthesis?.cancel(); } catch { /* nada */ } setEstado((e) => (e === "hablando" ? "reposo" : e)); }, []);

  const hablar = useCallback((texto: string, alTerminar?: () => void) => {
    if (!texto || !puedeHablar()) { setEstado("reposo"); alTerminar?.(); return; }
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(texto);
      const v = elegirVoz();
      if (v) { u.voice = v; u.lang = v.lang; } else u.lang = "es-DO";
      u.rate = leerVelocidad();
      u.onend = () => { setEstado("reposo"); alTerminar?.(); };
      u.onerror = () => setEstado("reposo");
      setEstado("hablando");
      window.speechSynthesis.speak(u);
    } catch { setEstado("reposo"); }
  }, []);

  const parar = useCallback(() => {
    try { recRef.current?.stop(); } catch { /* ya parado */ }
    const g = grabRef.current;
    if (g) { clearTimeout(g.corte); try { if (g.rec.state !== "inactive") g.rec.stop(); } catch { /* ya parado */ } }
  }, []);

  const transcribirEnServidor = useCallback(async (blob: Blob) => {
    setEstado("pensando");
    try {
      const data: string = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
      const resp = await fetch(`/api/colmados/${colmadoId}/voz/transcribir`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ audioData: data }) });
      const j = await resp.json().catch(() => ({}));
      if (!resp.ok) { setError(j.error || "No pude escuchar. Intenta otra vez."); setEstado("reposo"); return; }
      setSubtitulo(j.texto);
      alTexto.current(j.texto);
    } catch { setError("No hay conexión. Usa los botones."); setEstado("reposo"); }
  }, [colmadoId]);

  /** silencioso: escucha sin gesto previo (manos libres); si no oye nada, calla en vez de mostrar un error. */
  const empezar = useCallback(async (opciones?: { silencioso?: boolean }) => {
    const silencioso = !!opciones?.silencioso;
    setError(""); setSubtitulo("");
    callar();
    const SR = esApple() ? null : reconocimientoDelNavegador();
    if (SR) {
      try {
        const rec = new SR();
        rec.lang = "es-DO"; rec.interimResults = true; rec.continuous = false; rec.maxAlternatives = 1;
        let final = "";
        rec.onresult = (e: any) => {
          let parcial = "";
          for (let i = e.resultIndex; i < e.results.length; i++) { const t = e.results[i][0].transcript; if (e.results[i].isFinal) final += t; else parcial += t; }
          setSubtitulo((final + " " + parcial).trim());
        };
        rec.onerror = (e: any) => {
          const m: Record<string, string> = { "not-allowed": "Permite el micrófono en el navegador para hablar.", "service-not-allowed": "Permite el micrófono en el navegador para hablar.", "no-speech": "No te escuché. Toca el micrófono y habla.", "audio-capture": "No encuentro el micrófono.", network: "Sin conexión para entender la voz." };
          if (silencioso && e.error === "no-speech") return;
          setError(m[e.error] ?? "No pude escuchar. Intenta otra vez.");
        };
        rec.onend = () => { recRef.current = null; if (final.trim()) { setEstado("pensando"); alTexto.current(final.trim()); } else setEstado("reposo"); };
        recRef.current = rec;
        setEstado("escuchando");
        rec.start();
        return;
      } catch { recRef.current = null; /* sigue con la grabadora */ }
    }
    if (silencioso) { setEstado("reposo"); return; } // sin gesto, la grabadora del servidor no puede abrir el micrófono
    if (!puedeGrabar() || !colmadoId) { setError("Este navegador no puede usar el micrófono. Usa los botones."); setEstado("reposo"); return; }
    try {
      const flujo = await navigator.mediaDevices.getUserMedia({ audio: true });
      const tipo = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"].find((t) => MediaRecorder.isTypeSupported(t));
      const rec = new MediaRecorder(flujo, tipo ? { mimeType: tipo } : undefined);
      const trozos: Blob[] = [];
      rec.ondataavailable = (e) => { if (e.data.size) trozos.push(e.data); };
      rec.onstop = () => {
        flujo.getTracks().forEach((t) => t.stop());
        const g = grabRef.current; if (g) clearTimeout(g.corte);
        grabRef.current = null;
        if (trozos.length) void transcribirEnServidor(new Blob(trozos, { type: rec.mimeType || "audio/webm" })); else setEstado("reposo");
      };
      grabRef.current = { rec, flujo, corte: setTimeout(() => { try { if (rec.state !== "inactive") rec.stop(); } catch { /* ya parado */ } }, 8000) };
      setEstado("escuchando");
      rec.start();
    } catch { setError("Permite el micrófono en el navegador para hablar."); setEstado("reposo"); }
  }, [callar, colmadoId, transcribirEnServidor]);

  useEffect(() => () => { try { recRef.current?.abort(); } catch { /* nada */ } const g = grabRef.current; if (g) { clearTimeout(g.corte); g.flujo.getTracks().forEach((t) => t.stop()); } try { window.speechSynthesis?.cancel(); } catch { /* nada */ } }, []);

  return { estado, subtitulo, error, empezar, parar, hablar, callar, setEstado, limpiarError: () => setError("") };
}

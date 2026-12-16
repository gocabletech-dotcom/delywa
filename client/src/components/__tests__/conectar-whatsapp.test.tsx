import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import ConectarWhatsApp from "@/components/negocio/ConectarWhatsApp";

function ver(config: unknown, conectado = false) {
  const llamadas: { url: string; body?: any }[] = [];
  globalThis.fetch = vi.fn(async (url: any, init?: any) => {
    llamadas.push({ url: String(url), body: init?.body ? JSON.parse(init.body) : undefined });
    if (String(url) === "/api/meta/config") return new Response(JSON.stringify(config));
    return new Response(JSON.stringify({ success: true, message: "WhatsApp conectado exitosamente", avisos: [] }));
  }) as any;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><ConectarWhatsApp colmadoId={7} conectado={conectado} /></QueryClientProvider>);
  return llamadas;
}

describe("botón Conectar WhatsApp con Facebook", () => {
  afterEach(() => { cleanup(); delete (window as any).FB; });

  it("sin la app de Meta configurada, lo dice y no muestra el botón", async () => {
    ver({ configured: false });
    expect(await screen.findByTestId("texto-meta-sin-configurar")).toBeTruthy();
    expect(screen.queryByTestId("button-conectar-whatsapp")).toBeNull();
  });

  it("pide un PIN de 6 números antes de abrir Facebook", async () => {
    ver({ configured: true, appId: "1", configId: "2", version: "v24.0" });
    fireEvent.click(await screen.findByTestId("button-conectar-whatsapp"));
    expect((await screen.findByTestId("conectar-error")).textContent).toContain("6 números");
  });

  it("manda el código, el PIN y los ids del número que envía Facebook", async () => {
    const llamadas = ver({ configured: true, appId: "1", configId: "2", version: "v24.0" });
    // El SDK ya cargado: FB.login avisa el número por mensaje y luego devuelve el código.
    (window as any).FB = { login: (cb: any, opts: any) => {
      expect(opts).toMatchObject({ config_id: "2", response_type: "code", override_default_response_type: true });
      window.dispatchEvent(new MessageEvent("message", { origin: "https://www.facebook.com", data: JSON.stringify({ type: "WA_EMBEDDED_SIGNUP", event: "FINISH", data: { phone_number_id: "111", waba_id: "222" } }) }));
      cb({ authResponse: { code: "codigo-1" } });
    } };
    (window as any).fbAsyncInit = undefined;
    // Simula que el SDK ya estaba cargado.
    const original = document.body.appendChild.bind(document.body);
    document.body.appendChild = ((n: any) => { if (n.tagName === "SCRIPT") { setTimeout(() => { (window as any).FB.init = () => {}; window.fbAsyncInit?.(); }, 0); return n; } return original(n); }) as any;
    fireEvent.change(await screen.findByTestId("input-pin-whatsapp"), { target: { value: "12a3456" } });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fireEvent.click(screen.getByTestId("button-conectar-whatsapp"));
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    vi.useRealTimers();
    document.body.appendChild = original as any;
    await waitFor(() => expect(screen.getByTestId("conectar-ok").textContent).toContain("conectado"));
    const envio = llamadas.find((l) => l.url === "/api/whatsapp/oauth/callback")!;
    expect(envio.body).toEqual({ code: "codigo-1", colmadoId: 7, pin: "123456", phoneNumberId: "111", wabaId: "222" });
  });
});

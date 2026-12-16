// Instrucciones para el equipo de revisión de apps de Meta (App Review). En inglés porque así revisa Meta.
// Página pública sin indexar (noindex, fuera del sitemap). Nunca lleva claves ni contraseñas: esas van
// solo en el campo privado de notas de App Review dentro del panel de Meta.
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const Paso = ({ n, children }: { n: number; children: React.ReactNode }) => (
  <li className="flex gap-3">
    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#17804F] text-sm font-bold text-white">{n}</span>
    <div className="min-w-0 pt-0.5 text-gray-700">{children}</div>
  </li>
);

export default function MetaReviewPage() {
  return (
    <main className="min-h-screen bg-gray-50 py-10 px-4 [overflow-wrap:anywhere]" lang="en">
      <div className="mx-auto max-w-3xl space-y-6 [&_code]:break-all [&_a]:break-all">
        <header className="text-center space-y-2">
          <img src="/landing/logo.png" alt="Delywa" width={84} height={56} className="mx-auto h-14 w-auto" />
          <h1 className="text-2xl font-bold text-gray-900">Testing instructions for Meta App Review</h1>
          <p className="text-gray-600">How to test Delywa&apos;s use of the WhatsApp Business Platform permissions.</p>
        </header>

        <Card>
          <CardHeader><CardTitle className="text-lg">What Delywa is</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-gray-700">
            <p>
              Delywa (delywa.com) is a sales and delivery platform for small neighborhood grocery stores
              (&quot;colmados&quot;) in the Dominican Republic. Customers order by sending a WhatsApp message to the
              store. Delywa&apos;s assistant answers the customer, writes down the order, and the store staff confirm,
              prepare and dispatch it from the Delywa web panel.
            </p>
            <p>
              Delywa never sends marketing or promotional messages through WhatsApp. It only replies to customers
              who wrote first, and sends order status updates (confirmed, on the way, delivered) inside the
              24-hour customer service window.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-lg">Permissions and why we need them</CardTitle></CardHeader>
          <CardContent className="space-y-4 text-gray-700">
            <div>
              <p className="font-semibold text-gray-900">whatsapp_business_messaging</p>
              <p>
                To receive the messages customers send to a store&apos;s WhatsApp number (webhook
                <code className="mx-1 rounded bg-gray-100 px-1">https://delywa.com/api/webhook/whatsapp</code>,
                field <code className="mx-1 rounded bg-gray-100 px-1">messages</code>) and to reply to them: the
                assistant&apos;s answers, order confirmations, order status updates and the replies the store staff
                write from the Delywa panel.
              </p>
            </div>
            <div>
              <p className="font-semibold text-gray-900">whatsapp_business_management</p>
              <p>
                Stores connect their own WhatsApp Business number with Embedded Signup (the &quot;Conectar WhatsApp con
                Facebook&quot; button in the Delywa panel). After the store finishes the flow, Delywa exchanges the code
                for the store&apos;s business token, reads the phone numbers of that WhatsApp Business Account if needed
                (<code className="mx-1 rounded bg-gray-100 px-1">GET /&#123;waba-id&#125;/phone_numbers</code>), subscribes our app to the
                account&apos;s webhooks (<code className="mx-1 rounded bg-gray-100 px-1">POST /&#123;waba-id&#125;/subscribed_apps</code>) and
                registers the number for Cloud API (<code className="mx-1 rounded bg-gray-100 px-1">POST /&#123;phone-number-id&#125;/register</code>).
              </p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-lg">Test 1 — A customer orders by WhatsApp (whatsapp_business_messaging)</CardTitle></CardHeader>
          <CardContent>
            <ol className="space-y-4">
              <Paso n={1}>
                From any WhatsApp account, send a message to the <b>test store&apos;s WhatsApp number</b> written in
                the App Review notes. For example: <i>&quot;Hola, quiero 2 refrescos y una libra de arroz&quot;</i>{" "}
                (Spanish: &quot;Hi, I want 2 sodas and a pound of rice&quot;).
              </Paso>
              <Paso n={2}>
                Within a few seconds the store&apos;s assistant answers on WhatsApp, repeats the products it wrote down
                and asks if you want anything else. Answer that this is all (for example <i>&quot;eso es todo&quot;</i>).
              </Paso>
              <Paso n={3}>
                The assistant asks for the delivery address and the payment method. Send any address (for example
                <i> &quot;Calle El Conde 10, Zona Colonial&quot;</i>) and answer <i>&quot;efectivo&quot;</i> (cash).
              </Paso>
              <Paso n={4}>
                You receive a summary of the order. This shows the inbound webhook and the outbound replies, both
                using <b>whatsapp_business_messaging</b>. The assistant replies in Spanish, the language of our customers.
              </Paso>
            </ol>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-lg">Test 2 — The store sees the order and replies from Delywa</CardTitle></CardHeader>
          <CardContent>
            <ol className="space-y-4">
              <Paso n={1}>
                Open <a className="text-[#17804F] underline" href="https://delywa.com/login">https://delywa.com/login</a> and
                sign in with the <b>test user and password written in the App Review notes</b>.
              </Paso>
              <Paso n={2}>
                In the left menu open <b>Chats</b> (<code className="rounded bg-gray-100 px-1">/negocio/conversaciones</code>).
                The conversation from Test 1 is at the top, with every message you exchanged.
              </Paso>
              <Paso n={3}>
                Open it, type a reply (for example <i>&quot;Gracias, ya lo estamos preparando&quot;</i>) and press send.
                The message arrives on the WhatsApp account you used in Test 1.
              </Paso>
              <Paso n={4}>
                Open <b>Pedidos</b> (Orders, <code className="rounded bg-gray-100 px-1">/negocio/pedidos</code>). The order
                from Test 1 is in the first column. Press <b>Confirmar</b> (Confirm) and then <b>Confirmar y enviar al
                cliente</b>. The customer receives the order confirmation on WhatsApp.
              </Paso>
            </ol>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-lg">Test 3 — A store connects its WhatsApp number (whatsapp_business_management)</CardTitle></CardHeader>
          <CardContent>
            <ol className="space-y-4">
              <Paso n={1}>
                Sign in at <a className="text-[#17804F] underline" href="https://delywa.com/login">https://delywa.com/login</a> with
                the <b>store owner test user</b> written in the App Review notes.
              </Paso>
              <Paso n={2}>
                In the left menu open <b>WhatsApp</b> (<code className="rounded bg-gray-100 px-1">/negocio/whatsapp-config</code>).
              </Paso>
              <Paso n={3}>
                Type any 6-digit PIN (it becomes the number&apos;s two-step verification PIN) and press
                <b> Conectar WhatsApp con Facebook</b> (Connect WhatsApp with Facebook).
              </Paso>
              <Paso n={4}>
                Complete Meta&apos;s Embedded Signup window: choose or create a business portfolio and a WhatsApp Business
                Account, and add and verify a phone number.
              </Paso>
              <Paso n={5}>
                When the window closes, the page shows <b>&quot;WhatsApp conectado exitosamente&quot;</b> (WhatsApp connected)
                and the card at the top turns green with the connected number.
              </Paso>
            </ol>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-lg">Data deletion and privacy</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-gray-700">
            <p>Privacy policy: <a className="text-[#17804F] underline" href="https://delywa.com/legal#privacidad">https://delywa.com/legal#privacidad</a></p>
            <p>Terms of service: <a className="text-[#17804F] underline" href="https://delywa.com/legal#terminos">https://delywa.com/legal#terminos</a></p>
            <p>Data deletion instructions: <a className="text-[#17804F] underline" href="https://delywa.com/data-deletion">https://delywa.com/data-deletion</a></p>
            <p>Data deletion callback URL: <code className="rounded bg-gray-100 px-1">https://delywa.com/api/webhook/data-deletion</code></p>
          </CardContent>
        </Card>

        <p className="text-center text-sm text-gray-500">
          Questions about this review: <a className="underline" href="mailto:soporte@delywa.com">soporte@delywa.com</a> · Operated by WRMA Developer
        </p>
      </div>
    </main>
  );
}

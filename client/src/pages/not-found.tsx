import { Link, useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Home, MessageCircle } from "lucide-react";
import { DE_UN_COLMADO } from "@shared/paginas";

export default function NotFound() {
  const [ruta] = useLocation();
  const esColmado = DE_UN_COLMADO.test(ruta);

  return (
    <main className="min-h-screen w-full flex items-center justify-center bg-gray-50 px-4">
      <Card className="w-full max-w-md">
        <CardContent className="pt-8 pb-8 text-center">
          <img
            src="/delywa-logo.png"
            alt="Delywa"
            width={96}
            height={96}
            className="mx-auto h-24 w-24 mb-6 rounded-lg"
          />
          <p className="text-sm font-semibold text-[#17804F]" data-testid="text-codigo-404">Error 404</p>
          <h1 className="mt-2 text-2xl font-bold text-gray-900" data-testid="text-titulo-404">
            {esColmado ? "No encontramos ese colmado" : "Esta página no existe"}
          </h1>
          <p className="mt-3 text-sm text-gray-600">
            {esColmado
              ? "Puede que el enlace esté mal escrito o que el colmado ya no reciba pedidos por Delywa. Pídele el enlace correcto al colmado."
              : "Puede que el enlace esté mal escrito o que la página se haya movido."}
          </p>
          <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
            <Button asChild className="bg-[#17804F] hover:bg-[#17804F]/90" data-testid="button-ir-inicio">
              <Link href="/">
                <Home className="h-4 w-4 mr-2" />
                Ir al inicio
              </Link>
            </Button>
            <Button asChild variant="outline" data-testid="button-contacto-404">
              <Link href="/contact">
                <MessageCircle className="h-4 w-4 mr-2" />
                Contáctanos
              </Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </main>
  );
}

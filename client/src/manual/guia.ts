// Delywa · Contenido del manual interactivo (mismo modelo que el de FoodPOS).
// Cada módulo usa una captura real (cap) y puntos (spots): [selector CSS que ubica el punto en
// la captura, texto que se muestra]. Las posiciones las calcula scripts/manual/capturas.mjs y
// quedan en capturas.json; si un selector no aparece en la captura, ese punto no se muestra.

export type Icono =
  | "map" | "home" | "package" | "check" | "chef" | "truck" | "undo" | "history" | "chat" | "bike" | "phone"
  | "clipboard" | "money" | "chart" | "users" | "contact" | "gear" | "link" | "whatsapp" | "building" | "key"
  | "login" | "route" | "pause" | "store" | "cart" | "pin" | "card" | "eye" | "receipt" | "lock" | "help";

export interface Modulo {
  id: string;
  icono: Icono;
  titulo: string;
  /** Pantalla del panel que explica (para "Abrir esta pantalla"). */
  ruta?: string;
  que: string;
  cap?: string;
  spots: Array<[string, string]>;
  pasos?: string[];
  tips?: string[];
  faq?: Array<[string, string]>;
}

export interface Manual {
  titulo: string;
  corto: string;
  icono: Icono;
  color: string;
  intro: string;
  /** Dirección que se muestra en la barra del marco de la captura. */
  url: string;
  empieza: string[];
  grupos: Array<[string, string[]]>;
  modulos: Modulo[];
}

export type ClaveManual = "negocio" | "repartidor" | "cliente";

export const GUIA: Record<ClaveManual, Manual> = {
  // ============================================================ NEGOCIO
  negocio: {
    titulo: "Manual del negocio",
    corto: "Negocio",
    icono: "store",
    color: "#17804F",
    intro: "Todo lo que necesitas para atender tu colmado con Delywa: recibir pedidos por el chat, confirmarlos, prepararlos, mandarlos con tu repartidor, cuadrar el efectivo y ver tus números.",
    url: "delywa.com/negocio",
    empieza: ["moverte", "configuracion", "chat-pagina", "repartidores", "pedidos", "confirmar"],
    grupos: [
      ["Empieza aquí", ["moverte"]],
      ["El día a día", ["inicio", "pedidos", "confirmar", "preparar", "asignar", "devuelta", "transferencia", "retorno", "historial", "mostrador"]],
      ["Chats", ["chats", "chat-abierto"]],
      ["Reparto", ["repartidores", "cuadres", "confirmar-cuadre"]],
      ["Dinero", ["ventas", "fiado", "compras", "reportes", "factura"]],
      ["Mi negocio", ["clientes", "ofertas", "empleados"]],
      ["Ajustes", ["mi-plan", "configuracion", "chat-pagina", "preguntas", "whatsapp", "sucursales", "usuarios", "mi-clave"]],
    ],
    modulos: [
      {
        id: "moverte", icono: "map", titulo: "Cómo moverte por Delywa", ruta: "dashboard", cap: "inicio",
        que: "El menú de la izquierda está ordenado como este manual: arriba lo de todos los días (Inicio, Pedidos y Chats) y debajo Mi negocio, Dinero y Ajustes. En el celular el menú está abajo.",
        spots: [
          ['[data-testid="text-negocio-name"], [data-testid="text-header-negocio-name"]', "Tu negocio y tu rol (Dueño, Colmadero o Despachador). Si tienes sucursales, aquí ves en cuál estás trabajando."],
          ['[data-testid="nav-pedidos"], [data-testid="bottom-nav-pedidos"]', "Pedidos: el número te dice cuántos esperan que los confirmes."],
          ['[data-testid="nav-conversaciones"], [data-testid="bottom-nav-conversaciones"]', "Chats: los mensajes de tus clientes, como en WhatsApp. El número son los mensajes sin leer."],
          ['[data-testid="nav-deliveries"], [data-testid="bottom-nav-deliveries"]', "Mi negocio: repartidores, clientes y empleados."],
          ['[data-testid="nav-ventas"], [data-testid="bottom-nav-otras"]', "Dinero: ventas del día, cuadres de los repartidores y reportes. El Despachador no ve esta parte."],
          ['[data-testid="nav-settings"]', "Ajustes: configuración, WhatsApp, sucursales y usuarios."],
          ['[data-testid="button-refresh"]', "Actualizar: vuelve a pedir los datos. Normalmente no hace falta: la pantalla se actualiza sola cuando entra algo nuevo."],
        ],
        pasos: [
          "Lo que más usas está arriba: Inicio, Pedidos y Chats.",
          "En el celular usa el menú de abajo: Inicio, Pedidos, Chats, Reparto y Más (ahí están las demás opciones).",
          "Mi negocio: Repartidores, Clientes y Empleados.",
          "Dinero: Ventas, Cuadres, Reportes y Factura electrónica.",
          "Ajustes: Configuración, WhatsApp, Sucursales y Usuarios y permisos.",
          "Al final del menú está «Mi contraseña», para cambiar la tuya.",
          "El Manual de uso está al final del menú; desde cada tema puedes abrir la pantalla que explica.",
        ],
        tips: [
          "Las pantallas se actualizan solas: si un cliente pide o un repartidor entrega, lo ves al momento sin recargar.",
          "Cada persona ve solo lo que su rol permite. Por ejemplo, el Despachador no ve Dinero ni Configuración.",
        ],
        faq: [
          ["¿Por qué no veo Configuración o Ventas?", "Tu usuario es Despachador. Esas pantallas son del Dueño y del Colmadero. Pídele al dueño que cambie tu rol si lo necesitas."],
          ["¿Se cierra la sesión sola?", "Sí, después de un rato sin uso, por seguridad. Vuelves a entrar con tu correo y contraseña."],
        ],
      },
      {
        id: "inicio", icono: "home", titulo: "Inicio", ruta: "dashboard", cap: "inicio",
        que: "El resumen de tu día: lo que has vendido, lo que falta por confirmar, tus repartidores y los últimos pedidos.",
        spots: [
          ['[data-testid="aviso-por-confirmar"]', "Aviso de pedidos por confirmar. Tócalo para ir directo a confirmarlos."],
          ['[data-testid^="stat-ventas"]', "Lo vendido hoy: solo cuenta los pedidos entregados."],
          ['[data-testid="stat-pendientes"]', "Pedidos que todavía no se han cerrado."],
          ['[data-testid="stat-repartidores"]', "Repartidores disponibles ahora mismo."],
          ['[data-testid^="pedido-"]', "Los últimos pedidos. Toca uno para verlo en Pedidos."],
          ['[data-testid^="delivery-"]', "Tus repartidores y su estado. Desde aquí puedes ponerlos en descanso."],
        ],
        pasos: ["Abre Inicio al empezar el día.", "Si sale el aviso amarillo, confirma esos pedidos primero.", "Revisa que tengas repartidores disponibles antes de que lleguen los pedidos."],
        tips: [
          "Las ventas de hoy se cuentan con la hora de tu país, no con la del servidor.",
          "Si tu colmado es nuevo, arriba sale la lista «Primer día»: logo, mapa, formas de pago, primer producto, repartidor y tu primer pedido. Cada paso se marca solo cuando lo haces; la puedes cerrar con la ×.",
        ],
      },
      {
        id: "pedidos", icono: "package", titulo: "Pedidos: el tablero del día", ruta: "pedidos", cap: "pedidos",
        que: "Todos los pedidos de hoy en cuatro columnas, de izquierda a derecha: Por confirmar, Preparando, En camino y Cerrados. Cada tarjeta tiene un botón grande con lo que toca hacer ahora.",
        spots: [
          ['[data-testid="resumen-confirmar"], [data-testid="columna-tab-confirmar"]', "Cuántos pedidos hay en cada columna. En el celular, toca una para verla. Vendido hoy suma solo lo entregado."],
          ['[data-testid="columna-confirmar"]', "Por confirmar: pedidos nuevos que llegaron por el chat. Hay que ponerles precio y confirmarlos."],
          ['[data-testid="columna-preparando"], [data-testid="columna-tab-preparando"]', "Preparando: confirmados que se están armando o ya están listos para salir."],
          ['[data-testid="columna-camino"], [data-testid="columna-tab-camino"]', "En camino: los tiene un repartidor. Aquí también salen los que no se pudieron entregar."],
          ['[data-testid="columna-cerrados"], [data-testid="columna-tab-cerrados"]', "Cerrados hoy: entregados, cancelados y devoluciones ya recibidas."],
          ['[data-testid="columna-confirmar"] [data-testid^="principal-"]', "El botón del paso que toca: Confirmar pedido, Empezar a preparar, Marcar listo, Asignar repartidor, Marcar entregado…"],
          ['[data-testid="columna-confirmar"] [data-testid^="mas-opciones-"]', "Más opciones (los tres puntos): editar, cambiar a recoger en el colmado, juntar con otro pedido, imprimir, compartir el seguimiento o cancelar."],
          ['[data-testid="link-preparacion"]', "Preparación: una pantalla aparte para quien arma los pedidos."],
        ],
        pasos: [
          "Un pedido nuevo entra en Por confirmar con la etiqueta «Sin precio».",
          "Confírmalo con los precios. Pasa a Preparando.",
          "Pulsa «Empezar a preparar» y, cuando esté armado, «Marcar listo».",
          "Pulsa «Asignar repartidor». Pasa a En camino.",
          "El repartidor lo marca entregado desde su portal (o lo marcas tú). Pasa a Cerrados.",
        ],
        tips: [
          "En el celular ves una columna a la vez: cambia de columna con las pestañas de arriba.",
          "«Ver detalle» abre todo el pedido: productos, dirección, distancia, forma de pago y notas del cliente.",
          "Si el cliente viene a buscarlo, usa Más opciones → «Cambiar a recoger»: ya no pasa por repartidor.",
        ],
        faq: [
          ["¿Dónde están los pedidos de ayer?", "En la pestaña Historial, arriba del tablero. Hoy muestra solo lo del día y lo que sigue abierto."],
          ["Un cliente pidió dos veces, ¿qué hago?", "En Más opciones → «Juntar con otro pedido» unes los dos en uno solo."],
        ],
      },
      {
        id: "confirmar", icono: "check", titulo: "Confirmar un pedido", ruta: "pedidos", cap: "confirmar",
        que: "Antes de preparar, revisas lo que pidió el cliente, pones los precios, corriges lo que haga falta y le mandas el total. Se abre un panel fijo a la derecha (en el celular, la pantalla completa) que no se cierra si tocas fuera, para que no pierdas los precios.",
        spots: [
          ['[role="dialog"] input[type="text"], [role="dialog"] input:not([type])', "El producto. Si no tienes esa marca o presentación, cambia el nombre por lo que sí tienes; el cliente lo ve en la confirmación."],
          ['[role="dialog"] input[step="0.01"]', "El precio de cada producto. Los que el cliente pidió por dinero («10 pesos de ajo») ya vienen con su precio."],
          ['[data-testid="input-new-product-nombre"]', "Agregar un producto que el cliente pidió aparte o que faltó anotar."],
          ['[data-testid="button-enviar-confirmacion"]', "Confirmar y enviar al cliente: recibe la lista con precios y el total, y el pedido pasa a Preparando. Si paga por transferencia, también le llegan tus cuentas."],
        ],
        pasos: [
          "En Por confirmar, pulsa «Confirmar pedido».",
          "Escribe el precio de cada producto.",
          "Si no tienes algo, cambia el nombre por lo que sí tienes o quítalo con la ×.",
          "Revisa el delivery y el total que paga el cliente.",
          "Pulsa «Confirmar y enviar al cliente».",
        ],
        tips: [
          "Si el colmado tiene WhatsApp conectado, el aviso sale por WhatsApp; si no, se abre WhatsApp con el mensaje listo para que lo envíes tú. En el chat del colmado el cliente lo recibe al momento.",
          "No se puede confirmar con productos sin precio: la pantalla te avisa cuál falta.",
          "Para corregir un pedido ya confirmado usa Más opciones → Editar: cambias productos y el total.",
        ],
        faq: [
          ["El cliente dijo «dame 10 de ajo», ¿son 10 ajos?", "No. Cuando el número va con «pesos», «RD$» o es 5 o más sin unidad, el bot lo toma como dinero: «RD$10 de ajo»."],
          ["¿Y si no tengo un producto?", "Quítalo con la × o cambia el nombre por otro que sí tengas. Si es un cambio grande, escríbele antes al cliente por Chats."],
        ],
      },
      {
        id: "preparar", icono: "chef", titulo: "Preparar el pedido", ruta: "pedidos", cap: "preparar",
        que: "En la columna Preparando cada pedido pasa por dos pasos: «Empezar a preparar» y «Marcar listo». Así todos saben qué se está armando y qué ya puede salir.",
        spots: [
          ['[data-testid="principal-3"]', "Pedido que se está armando: cuando termines, pulsa «Marcar listo»."],
          ['[data-testid="asignar-ya-3"]', "¿Hay prisa? «Asignar repartidor ya» lo manda sin esperar a que esté listo."],
          ['[data-testid="principal-4"]', "Pedido listo: ya puedes asignarle un repartidor."],
          ['[data-testid="link-preparacion"]', "Preparación: pantalla solo con lo que hay que armar, útil en una tableta en el mostrador."],
        ],
        pasos: ["Pulsa «Empezar a preparar».", "Arma el pedido con la lista de la tarjeta.", "Pulsa «Marcar listo».", "Asigna el repartidor."],
        tips: ["Si el cliente viene a buscarlo, después de «Marcar listo» el botón dice «Entregado al cliente»."],
      },
      {
        id: "asignar", icono: "truck", titulo: "Asignar repartidor", ruta: "pedidos", cap: "asignar",
        que: "Eliges quién lleva el pedido. El repartidor lo recibe en su portal y el cliente recibe el aviso de que va en camino.",
        spots: [
          ['[data-testid="select-delivery-1"]', "Toca el repartidor que va a llevar el pedido. «Activo» quiere decir que está disponible."],
          ['[data-testid="whatsapp-delivery-1"]', "Mandarle el pedido a ese repartidor por WhatsApp, si prefieres avisarle así."],
          ['[data-testid="select-delivery-2"]', "Un repartidor en descanso: no está recibiendo pedidos en este momento."],
        ],
        pasos: ["En el pedido listo, pulsa «Asignar repartidor».", "Toca el repartidor.", "Si paga en efectivo y necesita cambio, sigue con la devuelta (próximo tema)."],
        tips: ["Para cambiar de repartidor usa Más opciones → Reasignar."],
      },
      {
        id: "devuelta", icono: "money", titulo: "La devuelta del repartidor", ruta: "pedidos", cap: "devuelta",
        que: "Si el cliente paga en efectivo con un billete grande, le das al repartidor el cambio (la devuelta) antes de salir. Queda anotado y él lo cuadra al volver.",
        spots: [
          ['[data-testid^="asignar-input-vuelto"]', "Cuánto le das. Ya viene calculado con lo que el cliente dijo que paga."],
          ['[data-testid^="asignar-entregar-vuelto"]', "Confirma que se lo entregaste. Sale en su portal y en su cuadre."],
        ],
        pasos: ["Cuenta la devuelta.", "Dásela al repartidor.", "Confirma la entrega de la devuelta."],
        tips: [
          "Si se te olvidó, la tarjeta en camino muestra «Falta darle la devuelta al repartidor» con el botón Registrar.",
          "En Cuadres tienes el historial de todas las devueltas que le diste a cada repartidor.",
        ],
        faq: [["¿Y si el pedido no se entrega?", "El repartidor te devuelve el pedido y esa devuelta. Se descuenta en su cuadre."]],
      },
      {
        id: "transferencia", icono: "card", titulo: "Pagos por transferencia", ruta: "pedidos", cap: "transferencia",
        que: "Cuando el cliente paga por transferencia, le llegan tus cuentas y se le pide la foto del comprobante. Sale en el pedido en pequeño; tócala para verla en grande, revísala y aprueba el pago. Mientras no lo apruebes, el pedido no se puede asignar al delivery.",
        spots: [
          ['[data-testid="transferencia-10"]', "El estado del pago: si falta el comprobante o si el cliente ya lo envió."],
          ['[data-testid="pedir-comprobante-10"], [data-testid="ver-comprobante-tarjeta-10"]', "Pedir comprobante: al cliente le llegan tus cuentas y que debe enviar la foto. Cuando la envíe, aquí sale «Ver comprobante»."],
          ['[data-testid="principal-10"]', "Aprobar pago: cuando veas el dinero en tu banco. Al cliente le llega la confirmación y ya se puede entregar."],
        ],
        pasos: [
          "Pon tus cuentas en Configuración → Formas de pago (banco, tipo, número y a nombre de quién).",
          "El cliente elige Transferencia y recibe tus cuentas en el chat.",
          "Si no ha enviado la foto, pulsa «Pedir comprobante».",
          "Cuando el cliente la envíe, sale la foto pequeña en el pedido: tócala para verla en grande.",
          "Revisa en tu banco que llegó y pulsa «Es real · aprobar pago». Si no llegó o no coincide, pulsa «No es válido · pedir otro comprobante».",
          "Con el pago aprobado, asígnalo al delivery como siempre.",
        ],
        tips: [
          "El repartidor ve en su portal «Transferencia sin aprobar» y un botón para llamarte.",
          "Si el repartidor entrega sin aprobación y el comprobante resulta falso, ese dinero lo paga él (así se lo dice el portal).",
        ],
        faq: [
          ["¿Dónde se guarda la foto?", "En el pedido, en pequeño: tócala para verla en grande. También queda en la conversación del cliente."],
          ["¿Puedo mandarlo con el delivery antes de aprobar?", "No. Primero se revisa el comprobante; así el repartidor nunca sale con un pedido sin pagar."],
        ],
      },
      {
        id: "retorno", icono: "undo", titulo: "No se pudo entregar (devoluciones)", ruta: "pedidos", cap: "retorno",
        que: "Si el cliente no estaba, no contestó o rechazó el pedido, el repartidor lo marca como no entregado. El pedido sale en rojo hasta que vuelve al colmado.",
        spots: [
          ['[data-testid="retorno-abierto-6"]', "El motivo, quién lo trae de vuelta y la devuelta que debe devolver."],
          ['[data-testid="entregar-retorno-6"]', "¿El cliente apareció o pidió que se lo lleven? Márcalo entregado mientras el repartidor todavía lo tiene."],
          ['[data-testid="principal-6"]', "Cuando el repartidor llegue con el pedido, pulsa «Recibir devolución»."],
          ['[data-testid="mas-opciones-6"]', "Más opciones. En un pedido en camino, aquí está «No se pudo entregar» por si lo marcas tú."],
        ],
        pasos: [
          "El repartidor pulsa «Retorno» en su portal y elige el motivo. Al cliente le llega un aviso.",
          "Si el cliente aparece, márcalo entregado.",
          "Si no, cuando el repartidor vuelva, pulsa «Recibir devolución».",
          "Si el cliente todavía lo quiere, pulsa «Volver a enviar»: se crea un pedido nuevo igual, listo para preparar.",
        ],
        tips: [
          "El pedido original se queda como devuelto: así la devuelta cuadra con el repartidor que lo llevó.",
          "El inventario no cambia: Delywa no descuenta productos con los pedidos.",
        ],
        faq: [["¿Puedo entregar uno que ya recibí de vuelta?", "No con el mismo pedido: usa «Volver a enviar». Así queda claro quién lo lleva y quién cobra."]],
      },
      {
        id: "historial", icono: "history", titulo: "Historial de pedidos", ruta: "pedidos", cap: "historial",
        que: "Todos los pedidos del mes, con filtros por día y por estado, y el total vendido del periodo.",
        spots: [
          ['[data-testid="filtro-mes"]', "El mes que quieres ver. Empieza en el mes actual."],
          ['[data-testid="filtro-dia"]', "Opcional: un solo día del mes."],
          ['[data-testid="resumen-historial"]', "Total del periodo: cuántos pedidos y cuánto se vendió."],
          ['[data-testid^="filter-chip-"]', "Filtra por estado: entregados, cancelados, devueltos…"],
          ['[data-testid="lista-historial"]', "La lista. Toca un pedido para ver la tarjeta completa con sus opciones."],
        ],
        pasos: ["Abre la pestaña Historial en Pedidos.", "Elige el mes y, si quieres, un día.", "Toca un estado para filtrar.", "Toca un pedido para ver el detalle."],
      },
      {
        id: "chats", icono: "chat", titulo: "Chats con tus clientes", ruta: "conversaciones", cap: "chats",
        que: "Las conversaciones de tus clientes, como en WhatsApp. El bot toma el pedido; tú puedes escribir cuando quieras y el cliente lo ve en su chat.",
        spots: [
          ['[data-testid="input-search-cliente"]', "Busca un cliente por nombre o teléfono."],
          ['[data-testid="tab-pendiente"]', "Filtra: todos, con pedido pendiente, entregados o cancelados."],
          ['[data-testid^="conversacion-"]', "Cada chat muestra el último mensaje, la hora y los mensajes sin leer."],
          ['[data-testid="button-show-qr"]', "El código QR del chat de tu colmado, para imprimirlo o compartirlo."],
        ],
        pasos: ["Abre Chats.", "Busca o filtra el cliente.", "Toca la conversación para abrirla."],
        tips: [
          "Lo que el bot no entiende queda para que tú lo respondas; no se pierde ningún mensaje.",
          "En el chat no se aceptan números de cuenta bancaria: por seguridad, las formas de pago se configuran en Ajustes.",
        ],
      },
      {
        id: "chat-abierto", icono: "chat", titulo: "Responder en un chat", ruta: "conversaciones", cap: "chat-abierto",
        que: "Al abrir un chat ves todo lo que el cliente escribió y lo que el bot le respondió. Puedes escribirle tú en cualquier momento.",
        spots: [
          ['[data-testid="pantalla-chat"]', "La conversación: arriba el cliente, el estado de su pedido y su teléfono."],
          ['[data-testid="input-message"]', "Escribe aquí tu respuesta. El cliente la recibe al instante."],
          ['[data-testid="button-start-recording"]', "Mantén para grabar una nota de voz (si tu WhatsApp lo permite)."],
        ],
        pasos: ["Toca la conversación.", "Lee lo que pidió.", "Escribe tu respuesta y envíala."],
        tips: ["El teléfono de arriba llama al cliente; la papelera borra la conversación (solo el Dueño y el Colmadero)."],
      },
      {
        id: "repartidores", icono: "bike", titulo: "Repartidores", ruta: "deliveries", cap: "repartidores",
        que: "Agrega a tus repartidores, mándales su acceso y mira dónde están. Cada uno entra a su portal desde el celular con su número y un código de 6 letras.",
        spots: [
          ['[data-testid="button-agregar-delivery"]', "Agregar un repartidor: nombre y número de WhatsApp."],
          ['[data-testid^="codigo-acceso-"]', "Su código de acceso. Solo lo ven el dueño y el colmadero."],
          ['[data-testid^="whatsapp-codigo-"]', "Enviar acceso por WhatsApp: le llega un enlace que entra solo al portal, sin escribir nada."],
          ['[data-testid^="descanso-delivery-"]', "Ponerlo en descanso (no recibe pedidos) o deshabilitarlo (no puede entrar)."],
          ['[data-testid="tab-mapa"]', "Mapa en vivo: dónde está cada repartidor mientras tiene el portal abierto."],
          ['[data-testid="tab-configuracion"]', "Cómo le pagas: salario, por entrega o comisión. Sirve para su nómina."],
        ],
        pasos: [
          "Pulsa «Agregar repartidor» y escribe su nombre y WhatsApp.",
          "Pulsa «Enviar acceso por WhatsApp».",
          "El repartidor abre el enlace y queda dentro de su portal.",
          "Pídele que ponga «Disponible» para recibir pedidos.",
        ],
        tips: [
          "Si un repartidor deja de trabajar contigo, pulsa «Cambiar el código»: el viejo deja de servir.",
          "Comparte con tu repartidor el Manual del repartidor: delywa.com/manual?solo=repartidor",
        ],
        faq: [["El repartidor dice que no puede entrar", "Revisa que no esté deshabilitado y que use el número que registraste. Si hace falta, cámbiale el código y envíale el acceso otra vez."]],
      },
      {
        id: "cuadres", icono: "clipboard", titulo: "Cuadres de efectivo", ruta: "cuadres", cap: "cuadres",
        que: "Al terminar, el repartidor cuadra desde su portal el efectivo que cobró, menos las devueltas que dio, más las devueltas de los pedidos que volvieron. Tú confirmas cuánto recibiste.",
        spots: [
          ['[data-testid="banner-pedidos-sin-cuadre"], [data-testid="chip-sin-cuadre"]', "Pedidos entregados que todavía no se han cuadrado."],
          ['[data-testid="filter-cuadre-pendiente"]', "Cuadres que mandó el repartidor y esperan que los confirmes."],
          ['[data-testid^="cuadre-card-"]', "Cada cuadre: repartidor, fecha, pedidos y el neto que debe entregarte."],
          ['[data-testid^="ver-cuadre-"]', "Ver: abre el cuadre para contarlo y confirmarlo."],
          ['[data-testid^="vuelto-log-"]', "Historial de las devueltas que le diste a cada repartidor."],
        ],
        pasos: [
          "El repartidor pulsa «Cuadrar» en su portal y elige los pedidos.",
          "En Cuadres, abre el cuadre pendiente.",
          "Cuenta el dinero y escribe cuánto recibiste.",
          "Confirma. Si falta o sobra, la diferencia queda como saldo del repartidor.",
        ],
        tips: ["Un repartidor con un cuadre sin confirmar no puede recibir pedidos nuevos hasta que lo confirmes."],
      },
      {
        id: "confirmar-cuadre", icono: "check", titulo: "Confirmar un cuadre", ruta: "cuadres", cap: "cuadre-ver",
        que: "Abres el cuadre que mandó el repartidor, cuentas el dinero y escribes cuánto recibiste. Si falta o sobra, Delywa lo anota como saldo del repartidor.",
        spots: [
          ['[data-testid^="cuadre-neto-modal-"]', "Lo que el repartidor debe entregarte."],
          ['[data-testid^="input-monto-recibido-"]', "Lo que de verdad recibiste."],
          ['[data-testid^="button-confirmar-cuadre-"]', "Confirmar. El cuadre queda cerrado y el repartidor puede volver a recibir pedidos."],
        ],
        pasos: ["Pulsa «Ver» en el cuadre pendiente.", "Cuenta el dinero.", "Escribe lo recibido.", "Pulsa «Confirmar»."],
        tips: ["Los saldos (lo que debe o lo que se le debe) se saldan desde la misma pantalla de Cuadres."],
        faq: [["¿Qué es «neto a entregar»?", "Lo que el repartidor te debe dar: lo cobrado en efectivo, menos las devueltas que dio a los clientes, más las devueltas de los pedidos que regresaron."]],
      },
      {
        id: "ventas", icono: "money", titulo: "Ventas y caja", ruta: "ventas", cap: "ventas",
        que: "Lo que has vendido hoy y en el mes, y el cierre de caja del día.",
        spots: [
          ['[data-testid="ventas-hoy-total"]', "Ventas de hoy: pedidos entregados en tu hora local."],
          ['[data-testid="estado-caja"]', "Si la caja de hoy ya se cuadró."],
          ['[data-testid="cuadrar-caja-btn"]', "Cuadrar la caja de hoy al cerrar."],
          ['[data-testid="stat-total-mes"]', "El resumen del mes: total, entregados y cancelados."],
          ['[data-testid="link-reportes"]', "Los reportes: por periodo y por sucursal."],
        ],
        pasos: ["Al cerrar, abre Ventas.", "Revisa las ventas de hoy.", "Pulsa «Cuadrar la caja de hoy».", "Abajo ves los últimos 30 días, día por día."],
        tips: ["Solo el Dueño y el Colmadero ven Ventas.", "Para comparar periodos o sucursales, toca «Ver reportes por periodo y por sucursal»."],
      },
      {
        id: "reportes", icono: "chart", titulo: "Reportes", ruta: "reportes", cap: "reportes",
        que: "Cuánto vendiste en un periodo, día por día, y cuánto vendió cada sucursal. Solo cuenta lo entregado.",
        spots: [
          ['[data-testid="periodos-reporte"]', "Elige el periodo: hoy, los últimos 7 días, este mes o el mes pasado."],
          ['[data-testid="kpi-vendido"]', "Lo vendido en el periodo."],
          ['[data-testid="kpi-ticket"]', "Promedio por pedido: lo vendido dividido entre los pedidos entregados."],
          ['[data-testid="grafica-ventas-dia"]', "Ventas por día de la sucursal en la que estás. Pasa el dedo o el ratón por una barra para ver el monto."],
        ],
        pasos: ["Abre Reportes.", "Elige el periodo arriba.", "Mira lo vendido y el promedio por pedido.", "Baja hasta «Por sucursal» para comparar tus sucursales: lo vendido, entregados, cancelados y qué parte del total es de cada una."],
        tips: ["La gráfica es de la sucursal activa: para ver otra, cámbiate a ella desde el menú.", "Solo el Dueño y el Colmadero ven Reportes."],
      },
      {
        id: "factura", icono: "receipt", titulo: "Factura electrónica (DGII)", ruta: "facturacion-electronica", cap: "factura",
        que: "La guía para que la DGII autorice a tu negocio como emisor de facturas electrónicas (e-CF). Son 10 pasos en 4 etapas; los que se hacen en la DGII los marcas aquí cuando los terminas.",
        spots: [
          ['[data-testid="fe-porcentaje"]', "Cuánto llevas: el porcentaje y cuántos pasos están listos."],
          ['[data-testid="fe-paso-datos"]', "Datos fiscales: escribe el RNC o la cédula y toca «Verificar con la DGII». Si está activo, la razón social se llena sola, como en la DGII."],
          ['[data-testid="fe-paso-certificado"]', "El certificado digital de la persona que firma. Solo el dueño lo sube; se guarda cifrado."],
          ['[data-testid="fe-paso-ofv"]', "Los pasos que se hacen en la DGII: ábrelo, sigue las instrucciones y márcalo con «Ya lo hice»."],
        ],
        pasos: [
          "Abre Dinero → Factura electrónica.",
          "Escribe tu RNC o cédula y toca «Verificar con la DGII».",
          "Si sale activo, completa la dirección y el tipo de contribuyente y guarda.",
          "Saca el certificado digital (Cámara de Comercio, AVANSI u OGTIC) y súbelo con su contraseña.",
          "Haz en la Oficina Virtual de la DGII los pasos que dice cada tarjeta, y márcalos con «Ya lo hice».",
          "Cuando la DGII te autorice, pon la fecha y anota tus secuencias.",
        ],
        tips: [
          "Cada tarjeta trae un enlace a la página de la DGII donde se hace ese paso.",
          "Solo el Dueño y el Colmadero ven esta pantalla. El certificado solo lo sube el Dueño.",
          "Ante cualquier duda fiscal, consulta a tu contador.",
        ],
        faq: [
          ["¿Qué hago si dice que mi RNC está suspendido?", "Ve a la DGII (oficina o Oficina Virtual) y normaliza la suspensión: ponte al día con declaraciones y pagos. Cuando la DGII lo active, vuelve y toca «Verificar con la DGII». La lista de la DGII puede tardar uno o dos días en actualizarse."],
          ["¿Puedo cambiar la razón social?", "No: se toma tal cual de la DGII, que es como debe salir en la factura. Si está mal, corrígela en la DGII y vuelve a verificar."],
          ["¿Delywa ya emite las facturas?", "Todavía no. Esta guía te deja listo para la DGII; la emisión se activa cuando Delywa conecte el proveedor certificado."]],
      },
      {
        id: "clientes", icono: "users", titulo: "Clientes", ruta: "clientes", cap: "clientes",
        que: "Todas las personas que te han escrito o pedido, con su teléfono y su dirección. Se guardan solas cuando piden por el chat.",
        spots: [
          ['[data-testid="input-search-cliente"]', "Busca por nombre o teléfono."],
          ['[data-testid^="cliente-"]', "Cada cliente: nombre, teléfono, pedidos y total gastado (solo cuenta lo entregado)."],
        ],
        tips: ["Si el cliente guardó su casa en el chat, el pedido te muestra «🏠 Casa (guardada)» con la dirección."],
      },
      {
        id: "empleados", icono: "contact", titulo: "Empleados, asistencia y nómina", ruta: "empleados", cap: "empleados",
        que: "Tu personal del colmado: cada empleado marca su entrada y salida con un código, y Delywa calcula la nómina.",
        spots: [
          ['[data-testid="enlace-asistencia"]', "El enlace de asistencia de tu negocio. Cópialo y pásaselo a tus empleados: ahí marcan entrada y salida con su código."],
          ['[data-testid="tabs-empleados"]', "Tres partes: Empleados, Asistencia y Nómina."],
          ['[data-testid="button-nuevo-empleado"]', "Nuevo empleado: nombre, puesto, cómo se le paga (por hora o salario) y su código."],
          ['[data-testid^="empleado-"]', "Cada empleado: puesto, teléfono, pago y su código de acceso."],
        ],
        pasos: [
          "Pulsa «Nuevo empleado» y llena sus datos.",
          "Dale su código y el enlace de asistencia (botón «Copiar enlace», arriba).",
          "El empleado abre el enlace, escribe su código y marca entrada o salida.",
          "En Asistencia ves sus horas y puedes corregir una marca.",
          "En Nómina calculas el periodo, la cierras y la marcas pagada.",
        ],
        tips: ["La nómina usa las reglas de tu país (feriados y horas extra) y la hora local.", "El código de un empleado solo sirve en el enlace de tu negocio."],
        faq: [["Mi empleado dice que su enlace ya no sirve", "Desde noviembre de 2026 cada negocio tiene su propio enlace de asistencia. Cópialo en Empleados y mándaselo; su código es el mismo."]],
      },
      {
        id: "configuracion", icono: "gear", titulo: "Configuración del negocio", ruta: "settings", cap: "configuracion",
        que: "Los datos de tu colmado ordenados en secciones: datos, logo, ubicación, horario, delivery, formas de pago y el chat. Todo se guarda con un solo botón.",
        spots: [
          ['[data-testid="input-buscar-ajuste"]', "Busca un ajuste por nombre («horario», «costo», «mapa»)."],
          ['[data-testid="seccion-datos"], [data-testid="select-seccion-config"]', "Las secciones: toca una para verla. «Falta el mapa» te avisa lo que está incompleto."],
          ['[data-testid="seccion-horario"]', "Horario: con el colmado cerrado, el chat avisa y no toma pedidos."],
          ['[data-testid="seccion-delivery"]', "Delivery: costo del envío, pedido mínimo, radio y tiempo estimado."],
          ['[data-testid="seccion-pagos"]', "Formas de pago: efectivo, tarjeta y transferencia (con tus cuentas)."],
          ['[data-testid="button-save-settings"]', "Guardar cambios: guarda todas las secciones de una vez."],
        ],
        pasos: [
          "Revisa Datos del negocio y sube tu logo.",
          "En Ubicación marca tu colmado en el mapa.",
          "Pon tu horario.",
          "Pon el costo del delivery.",
          "Marca tus formas de pago.",
          "Pulsa «Guardar cambios».",
        ],
        tips: ["El nombre, el WhatsApp y el logo solo los cambia el Dueño."],
      },
      {
        id: "chat-pagina", icono: "link", titulo: "El chat de tu colmado (enlace y QR)", ruta: "settings", cap: "chat-pagina",
        que: "Tu colmado tiene su propio chat en delywa.com. El cliente escribe como en WhatsApp, el bot le toma el pedido y a ti te llega a Pedidos, aunque no tengas WhatsApp Business.",
        spots: [
          ['[data-testid="input-chat-web-link"], [data-testid="text-chat-url"]', "El enlace de tu chat. Compártelo en tu estado de WhatsApp, Instagram o Facebook."],
          ['[data-testid="button-copy-chat-link"]', "Copiar el enlace."],
          ['#colmado-qr', "El código QR para imprimirlo y pegarlo en el colmado. «Descargar QR» lo guarda como imagen."],
          ['[data-testid="link-open-chat"], [data-testid="button-preview-chat"]', "Abre tu chat como lo ve el cliente, para probarlo."],
        ],
        pasos: ["Abre Configuración → Chat de mi página.", "Copia el enlace o descarga el QR.", "Compártelo con tus clientes.", "Haz un pedido de prueba tú mismo."],
        tips: ["Comparte con tus clientes el Manual del cliente: delywa.com/manual?solo=cliente"],
      },
      {
        id: "preguntas", icono: "help", titulo: "Preguntas frecuentes del bot", ruta: "settings", cap: "preguntas",
        que: "Lo que el bot contesta de tu colmado cuando un cliente pregunta algo: si venden gas, si fían, hasta dónde llega el delivery. El bot solo usa la respuesta que tiene que ver con lo que preguntaron.",
        spots: [
          ['[data-testid="input-pf-pregunta"]', "La pregunta, como la escribiría un cliente."],
          ['[data-testid="input-pf-respuesta"]', "La respuesta corta que quieres que dé el bot."],
          ['[data-testid="button-pf-guardar"]', "Agregar la pregunta."],
          ['[data-testid="preguntas-frecuentes"]', "Tus preguntas: edítalas o bórralas con los botones de cada una."],
        ],
        pasos: [
          "Abre Configuración → Preguntas frecuentes.",
          "Escribe la pregunta y la respuesta.",
          "Pulsa «Agregar pregunta».",
          "Prueba: abre tu chat y hazle esa pregunta al bot.",
        ],
        tips: [
          "Empieza por lo que más te preguntan: horario especial, gas, hielo, fiado, sectores del delivery.",
          "No pongas precios que cambian seguido: el bot nunca da precios, los confirmas tú en el pedido.",
          "Valen para todas tus sucursales. Máximo 30 preguntas.",
        ],
        faq: [["¿El bot inventa respuestas?", "No. Si la pregunta no está en tu lista ni en la información general de Delywa, el bot le dice al cliente que el colmado le contesta, y te llega en Chats."]],
      },
      {
        id: "whatsapp", icono: "whatsapp", titulo: "WhatsApp", ruta: "whatsapp-config", cap: "whatsapp",
        que: "Si la plataforma te habilitó WhatsApp, aquí conectas tu número y los avisos (confirmación, en camino, entregado) salen solos por WhatsApp.",
        spots: [["main", "La conexión de tu número. Si no está habilitada, los avisos se envían con un botón que abre WhatsApp con el mensaje listo."]],
        tips: ["Sin WhatsApp conectado todo funciona igual: el chat de tu colmado recibe los avisos al instante."],
      },
      {
        id: "sucursales", icono: "building", titulo: "Sucursales", ruta: "sucursales", cap: "sucursales",
        que: "Si tienes más de un colmado, crea sus sucursales. Cada una tiene sus pedidos, repartidores y chat, y hereda tu configuración.",
        spots: [
          ['[data-testid="form-sucursal"], [data-testid="button-abrir-form-sucursal"]', "Agregar una sucursal nueva: nombre, WhatsApp y dirección."],
          ['[data-testid^="sucursal-"]', "Tus sucursales: edítalas o desactívalas."],
        ],
        tips: ["Solo el Dueño crea sucursales."],
      },
      {
        id: "usuarios", icono: "key", titulo: "Usuarios y permisos", ruta: "usuarios", cap: "usuarios",
        que: "Crea usuarios para tu equipo. Hay dos roles: Colmadero (el encargado, casi como el dueño) y Despachador (atiende a la gente).",
        spots: [
          ['[data-testid="descripcion-rol"]', "Qué puede hacer cada rol."],
          ['[data-testid="form-usuario"]', "Nombre, correo, contraseña temporal (10 o más letras), rol y sucursales."],
        ],
        pasos: ["Llena los datos de la persona.", "Elige el rol.", "Marca sus sucursales.", "Pulsa «Crear usuario» y dale su correo y contraseña."],
        tips: [
          "Colmadero: pedidos, repartidores, cuadres, ventas, empleados, nómina, reportes y la configuración del día a día. Puede crear despachadores en sus sucursales; no crea colmaderos ni sucursales.",
          "Despachador: pedidos, chats, clientes, asignar repartidores y ventas de hoy. No ve nómina, cuadres ni configuración.",
        ],
      },
      {
        id: "mostrador", icono: "cart", titulo: "Venta de mostrador", ruta: "mostrador", cap: "mostrador",
        que: "Para lo que vendes ahí mismo en el colmado, sin chat ni delivery. Toca los productos, cobra en efectivo, tarjeta, transferencia o fiado, y la venta suma en Ventas y descuenta de tus existencias.",
        spots: [
          ['[data-testid="buscar-producto"]', "Busca un producto por su nombre."],
          ['[data-testid^="producto-"]', "Toca un producto para agregarlo. Cada toque suma uno."],
          ['[data-testid="suelto-nombre"], [data-testid="ver-carrito"]', "¿No está en la lista? Agrégalo suelto con su nombre y su precio."],
          ['[data-testid="venta-lista"], [data-testid="ver-carrito"]', "Lo que lleva el cliente y el total."],
          ['[data-testid^="metodo-"]', "Cómo paga: efectivo, tarjeta, transferencia o fiado."],
          ['[data-testid="recibido"]', "En efectivo escribe con cuánto paga: te dice la devuelta."],
          ['[data-testid="cobrar"]', "Cobrar: guarda la venta. Después puedes imprimir el ticket."],
        ],
        pasos: [
          "Abre «Venta de mostrador» en el menú.",
          "Toca los productos que lleva el cliente (o búscalos por nombre).",
          "Elige cómo paga. En efectivo escribe con cuánto paga y mira la devuelta.",
          "Pulsa «Cobrar». Si quieres, imprime el ticket.",
        ],
        tips: [
          "Las ventas de mostrador no salen en el tablero de Pedidos: ya están entregadas.",
          "Si cobras «fiado», elige el cliente y se le suma a su cuenta en Fiado.",
          "Si se va el internet, sigue vendiendo: la venta se guarda en el aparato y se sube sola cuando vuelve la señal, sin cobrarse dos veces. Si ya abriste el panel con internet en ese aparato, el mostrador abre aunque no haya señal (hasta 7 días). El fiado necesita internet.",
        ],
      },
      {
        id: "fiado", icono: "clipboard", titulo: "Fiado", ruta: "fiado", cap: "fiado",
        que: "Las cuentas de los clientes a quienes les fías: cuánto debe cada uno, su límite, lo que se le fió y lo que abonó.",
        spots: [
          ['[data-testid="total-fiado"]', "Lo que te deben entre todos."],
          ['[data-testid="buscar-fiado"]', "Busca un cliente por su nombre o teléfono."],
          ['[data-testid^="cuenta-"]', "Cada cliente con lo que debe. Tócalo para ver sus movimientos."],
          ['[data-testid="nuevo-cliente-fiado"]', "Abrir la cuenta de un cliente nuevo, con su límite y lo que ya debía."],
          ['[data-testid="registrar-abono"]', "Registrar un abono cuando te paga."],
          ['[data-testid="recordar-whatsapp"]', "Recordarle por WhatsApp lo que debe (gratis, abre WhatsApp con el mensaje escrito)."],
        ],
        pasos: [
          "Abre «Fiado» y toca «Nuevo cliente». Pon el nombre, el teléfono y el límite.",
          "Para fiarle, usa «Fiado» en la Venta de mostrador o «Anotar fiado» en su cuenta.",
          "Cuando pague, abre su cuenta y toca «Registrar abono».",
        ],
        tips: [
          "Si una venta pasa del límite, Delywa no la deja anotar.",
          "El límite y cerrar una cuenta los cambian solo el dueño y el colmadero.",
        ],
      },
      {
        id: "compras", icono: "receipt", titulo: "Compras y suplidores", ruta: "compras", cap: "compras",
        que: "Lo que le compras a tus suplidores. Al guardar una compra, se suma a tu inventario, se actualiza el costo de cada producto y queda lo que debes si fue a crédito. Puedes tomarle una foto a la factura y Delywa la lee.",
        spots: [
          ['[data-testid="tab-lista"]', "Tus compras del mes."],
          ['[data-testid^="compra-"]', "Cada compra con su suplidor, factura, total y si está pagada o a crédito."],
          ['[data-testid="nueva-compra"], [data-testid="tab-nueva"]', "Nueva compra: a mano o con la foto de la factura."],
          ['[data-testid="tab-pagar"]', "Por pagar: lo que debes a cada suplidor y cuándo vence."],
          ['[data-testid="tab-suplidores"]', "Tus suplidores, con su RNC y sus días de crédito."],
          ['[data-testid="tab-reporte"]', "Reporte del mes: lo comprado, el ITBIS, lo que debes y la ganancia aproximada."],
        ],
        pasos: [
          "Toca «Nueva compra» y elige el suplidor (o créalo).",
          "Toma la foto de la factura o escribe cada línea: cantidad, unidades por caja y costo.",
          "Revisa a qué producto va cada línea; lo que no exista se crea con su precio de venta.",
          "Elige cómo pagaste o «A crédito» y guarda.",
        ],
        tips: [
          "El costo nunca lo ven tus clientes ni el despachador.",
          "Si la ganancia de un producto queda por debajo de 10 %, Delywa te avisa.",
          "Esta parte está en el plan Full.",
        ],
      },
      {
        id: "ofertas", icono: "money", titulo: "Ofertas", ruta: "ofertas", cap: "ofertas",
        que: "Publica una oferta y sale arriba del chat de tu colmado y en el saludo del bot. A los clientes que aceptaron avisos les llega al celular.",
        spots: [
          ['[data-testid="texto-oferta"]', "Escribe la oferta, corta y clara."],
          ['[data-testid="publicar-oferta"]', "Publicar: elige si dura hoy, 3 días o una semana."],
          ['[data-testid^="oferta-"]', "Tus ofertas vigentes y a cuántos clientes se les avisó."],
        ],
        pasos: ["Abre «Ofertas».", "Escribe la oferta y elige cuánto dura.", "Pulsa «Publicar»."],
        tips: ["Se avisa una vez al día como máximo, para no cansar a tus clientes.", "Esta parte está en el plan Full."],
      },
      {
        id: "mi-plan", icono: "card", titulo: "Mi plan", ruta: "settings?seccion=plan", cap: "mi-plan",
        que: "Tu plan de Delywa, los días que te quedan y la comparación de los planes. Desde aquí el dueño elige su plan y lo paga con tarjeta, en dólares.",
        spots: [
          ['[data-testid="text-mi-plan"]', "Tu plan de ahora y cuántos días te quedan."],
          ['[data-testid="plan-basico"]', "Colmado: lo del día a día, con inteligencia artificial, mostrador y fiado."],
          ['[data-testid="plan-profesional"]', "Full: todo Delywa, sin límites."],
        ],
        pasos: [
          "Abre Configuración → Mi plan.",
          "En el plan que quieres toca «Elegir este plan» (o «Pagar el año» con 1 mes gratis).",
          "Paga con tu tarjeta en la página de Stripe. Al volver, tu plan ya está activo.",
        ],
        tips: [
          "Puedes cambiar de plan cuando quieras: se cobra o se abona la diferencia de los días que faltan.",
          "«Cambiar tarjeta o ver facturas» abre tus recibos. «Cancelar plan» no te vuelve a cobrar y lo usas hasta el final de lo pagado.",
          "Cuando termina tu plan tienes 3 días de gracia. Después la tienda y el chat no reciben pedidos hasta que elijas un plan; tus datos no se borran.",
          "Solo el dueño puede pagar el plan. Las sucursales usan el plan del negocio principal.",
        ],
        faq: [
          ["¿Me cobran solo al terminar la prueba?", "No. Al terminar la prueba no se cobra nada: tienes que elegir un plan."],
          ["¿Me devuelven lo pagado si cancelo?", "Lo pagado de un período que ya empezó no se devuelve, pero no se te vuelve a cobrar."],
        ],
      },
      {
        id: "mi-clave", icono: "lock", titulo: "Mi contraseña", ruta: "dashboard", cap: "mi-clave",
        que: "Cada persona cambia su propia contraseña. Al cambiarla se cierra su sesión en los demás teléfonos y computadoras.",
        spots: [
          ['[data-testid="input-clave-actual"]', "Tu contraseña de ahora."],
          ['[data-testid="input-clave-nueva"]', "La nueva: 10 letras o más, que no uses en otro sitio."],
          ['[data-testid="button-guardar-clave"]', "Cambiar contraseña."],
          ['[data-testid="button-cerrar-otras"]', "Cierra tu sesión en los demás equipos, sin cambiar la contraseña."],
        ],
        pasos: ["Abre «Mi contraseña» al final del menú (en el celular: Más).", "Escribe la actual y la nueva dos veces.", "Pulsa «Cambiar contraseña»."],
        tips: ["Si dejaste la sesión abierta en un equipo que no es tuyo, usa «Cerrar sesión en los demás equipos».", "Cuando el dueño le cambia la contraseña a un empleado, ese empleado tiene que volver a entrar en todos sus equipos."],
      },
    ],
  },

  // ============================================================ REPARTIDOR
  repartidor: {
    titulo: "Manual del repartidor",
    corto: "Repartidor",
    icono: "bike",
    color: "#1D4ED8",
    intro: "Cómo usar el portal de delivery desde tu celular: entrar, recibir pedidos, llegar al cliente, cobrar, devolver lo que no se entregó y cuadrar el efectivo.",
    url: "delywa.com/repartidor",
    empieza: ["entrar", "disponible", "entregas", "entregar", "cuadre"],
    grupos: [
      ["Empieza aquí", ["entrar", "disponible"]],
      ["Entregar", ["entregas", "entregar", "transferencia", "ruta", "no-entregado", "devolver"]],
      ["Al terminar", ["cuadre", "historial", "ganancias"]],
    ],
    modulos: [
      {
        id: "entrar", icono: "login", titulo: "Entrar al portal", cap: "r-entrar",
        que: "El colmado te manda un enlace por WhatsApp que entra solo. Si entras a mano, escribe tu número y el código de 6 letras que te dio el colmado.",
        spots: [
          ['[data-testid="input-whatsapp-login"]', "Tu número de WhatsApp, el mismo que registró el colmado."],
          ['[data-testid="input-codigo-login"]', "Tu código de 6 letras. Al escribir la sexta entra solo."],
          ['[data-testid="button-login-repartidor"]', "Entrar."],
        ],
        pasos: ["Abre el enlace que te mandó el colmado.", "Si te pide datos, escribe tu número y tu código.", "Guarda la página en la pantalla de inicio del celular para abrirla rápido."],
        tips: ["La próxima vez el portal te saluda por tu nombre y solo te pide el código."],
        faq: [["Me dice que el código no es válido", "Pídele al colmado que te mande el acceso otra vez: puede que te hayan cambiado el código."]],
      },
      {
        id: "disponible", icono: "pause", titulo: "Disponible o en descanso", cap: "r-entregas",
        que: "Arriba ves tu nombre, tu colmado y si estás disponible. Solo te asignan pedidos cuando estás Disponible.",
        spots: [
          ['[data-testid="titulo-portal-repartidor"]', "Estás en el portal de delivery de tu colmado."],
          ['[data-testid="button-toggle-disponibilidad"]', "Toca para tomar un descanso o volver a estar disponible."],
          ['[data-testid="resumen-por-entregar"]', "Pedidos que tienes por entregar."],
          ['[data-testid="resumen-por-cuadrar"]', "El efectivo que tienes que cuadrar con el colmado."],
          ['[data-testid="link-manual-repartidor"]', "Este manual, por si tienes una duda."],
          ['[data-testid="button-logout-repartidor"]', "Salir del portal."],
        ],
        tips: ["Tu turno termina una hora después de que cierra el colmado; al otro día vuelves a entrar."],
      },
      {
        id: "entregas", icono: "package", titulo: "Tus entregas", cap: "r-entregas",
        que: "Cada pedido que te asignan sale en Entregas con el cliente, la dirección, los productos, cuánto cobrar y la devuelta que llevas.",
        spots: [
          ['[data-testid^="pedido-card-"]', "El pedido: cliente, dirección y productos. El primero de la lista es el próximo."],
          ['[data-testid^="cobrar-"]', "Cuánto cobrar y la devuelta que llevas para el cliente (la que te dio el colmado)."],
          ['[data-testid="button-cuadrar"]', "Cuadrar: cuando termines, cuadra el efectivo con el colmado."],
          ['[data-testid="tab-rutas"]', "El menú de abajo: Entregas, Ruta, Cuadre e Historial."],
        ],
        tips: ["Si el cliente paga con transferencia o tarjeta, no cobras efectivo: la tarjeta te lo indica."],
      },
      {
        id: "entregar", icono: "check", titulo: "Llegar y entregar", cap: "r-entregar",
        que: "Más abajo en la tarjeta están la dirección y los botones para avisar que llegas, llamar y marcar el pedido entregado.",
        spots: [
          ['[data-testid^="ubicacion-link-"], [data-testid^="button-navegar-"]', "La dirección: toca para abrir el mapa del celular."],
          ['[data-testid^="telefono-link-"], [data-testid^="button-llamar-"]', "Llamar al cliente."],
          ['[data-testid^="btn-llegando-"], [data-testid^="button-llegando-"]', "«Ya estoy llegando»: el cliente recibe un aviso de que estás cerca."],
          ['[data-testid^="btn-entregado-"], [data-testid^="button-entregado-"]', "Marcar como entregado cuando el cliente lo recibe y paga."],
          ['[data-testid^="btn-retorno-"], [data-testid^="button-retorno-"]', "Retorno: si no pudiste entregarlo porque el cliente no está, no contesta o no lo quiere."],
        ],
        pasos: ["Revisa los productos antes de salir.", "Toca la dirección para llegar.", "Al acercarte, pulsa «Ya estoy llegando».", "Entrega, cobra y da la devuelta.", "Pulsa «Marcar como entregado»."],
      },
      {
        id: "transferencia", icono: "card", titulo: "Pedidos pagados por transferencia", cap: "r-transferencia",
        que: "Si el cliente paga por transferencia, el colmado tiene que aprobar el pago antes de que lo marques entregado. Mientras tanto la tarjeta te lo avisa y el botón de entregar queda bloqueado.",
        spots: [
          ['[data-testid="transferencia-sin-aprobar-10"]', "Transferencia sin aprobar: pídele al cliente el comprobante."],
          ['[data-testid="llamar-colmado-10"]', "Llama al colmado para que revise el comprobante y apruebe el pago."],
        ],
        pasos: ["Pídele al cliente que te enseñe el comprobante.", "Llama al colmado.", "Cuando lo aprueben, la tarjeta dice «Transferencia aprobada» y ya puedes marcarlo entregado."],
        tips: ["Si lo entregas sin aprobación y el comprobante resulta falso, ese dinero lo pagas tú.", "Con la transferencia aprobada no cobras efectivo."],
      },
      {
        id: "ruta", icono: "route", titulo: "Tu ruta", cap: "r-ruta",
        que: "En Ruta ves en el mapa los pedidos que te faltan, en el mejor orden. Los entregados ya no salen aquí: pasan a Historial.",
        spots: [
          ['[data-testid="mapa-ruta"]', "El mapa con tus paradas numeradas."],
          ['[data-testid="button-reoptimizar-ruta"], [data-testid="button-optimizar-ruta"]', "Recalcular el orden si te asignaron pedidos nuevos."],
          ['[data-testid^="parada-"]', "Las paradas en orden, con llamar y cómo llegar."],
        ],
        tips: ["Cuando no te quedan pendientes, Ruta te dice «Terminaste esta ruta»."],
      },
      {
        id: "no-entregado", icono: "undo", titulo: "No pude entregarlo (Retorno)", cap: "r-noentregado",
        que: "Si el cliente no está, no contesta o no quiere el pedido, pulsa «Retorno» en la tarjeta y elige el motivo. Al cliente le llega un aviso.",
        spots: [
          ['[data-testid="retorno-modal"] [data-testid^="btn-motivo-"]', "Toca el motivo: el pedido se marca como no entregado al momento y pasa a «Devolver al colmado»."],
          ['[data-testid="btn-motivo-otro"]', "¿Otro motivo? Escríbelo y confírmalo."],
        ],
        pasos: ["Llama al cliente antes de rendirte.", "Pulsa «Retorno».", "Toca el motivo."],
      },
      {
        id: "devolver", icono: "store", titulo: "Devolver al colmado", cap: "r-devolver",
        que: "Los pedidos no entregados salen en rojo con lo que tienes que llevar de vuelta y la devuelta que te dieron. Si el cliente aparece, todavía puedes entregarlo.",
        spots: [
          ['[data-testid="devolver-6"]', "El pedido, el motivo y los productos que llevas de vuelta."],
          ['[data-testid="ir-al-colmado-6"]', "Cómo llegar al colmado."],
          ['[data-testid="llamar-retorno-6"]', "Llamar al cliente por si quiere que se lo lleves."],
          ['[data-testid="entregar-retorno-6"]', "«Lo entregué»: si el cliente apareció y lo recibió."],
        ],
        pasos: ["Lleva los productos y la devuelta al colmado.", "El colmado pulsa «Recibir devolución» y el pedido sale de tu lista."],
        tips: ["La devuelta de un pedido devuelto se suma a lo que entregas en el cuadre."],
      },
      {
        id: "cuadre", icono: "clipboard", titulo: "Cuadrar el efectivo", cap: "r-cuadre",
        que: "Al terminar, cuadras con el colmado: lo que cobraste en efectivo, menos las devueltas que diste, más las devueltas de los pedidos devueltos.",
        spots: [
          ['[data-testid^="cuadre-pedido-"]', "Los pedidos entregados que vas a cuadrar."],
          ['[data-testid^="cuadre-retorno-"]', "Los pedidos devueltos: su devuelta vuelve al colmado."],
          ['[data-testid="input-notas-cuadre"]', "Una nota para el colmado, si hace falta."],
          ['[data-testid="button-confirmar-cuadre"]', "Enviar el cuadre. El colmado cuenta y lo confirma."],
        ],
        pasos: ["Pulsa «Cuadrar».", "Revisa los pedidos.", "Entrega el dinero al colmado.", "Pulsa «Enviar cuadre»."],
        tips: ["Mientras tengas un cuadre sin confirmar, el colmado no te puede asignar pedidos nuevos."],
      },
      {
        id: "historial", icono: "history", titulo: "Historial", cap: "r-historial",
        que: "Tus pedidos cerrados: entregados, cancelados y devueltos. Toca uno para ver el detalle. Abajo dice la versión de Delywa que tienes.",
        spots: [
          ['[data-testid^="historial-abrir-"]', "Toca un pedido para abrirlo."],
          ['[data-testid^="historial-detalle-"]', "El detalle: productos, forma de pago, lo cobrado, la devuelta, la dirección y el motivo si no se entregó."],
        ],
      },
      {
        id: "ganancias", icono: "money", titulo: "Mis ganancias y pagos", cap: "r-ganancias",
        que: "Lo que llevas ganado en el período, cuándo te pagan, tus pagos y adelantos. Nunca ves las ventas del colmado: solo lo tuyo.",
        spots: [
          ['[data-testid="ganado-periodo"]', "Lo ganado en el período: salario, comisiones y envíos."],
          ['[data-testid="ganado-hoy"]', "Lo de hoy."],
          ['[data-testid="saldo-cuadres"]', "Tu saldo de cuadres: si sale negativo, le debes al colmado."],
          ['[data-testid="adelantos"]', "Pedir un adelanto: hasta la mitad de lo que llevas ganado."],
          ['[data-testid^="pago-"]', "Tus pagos: tócalo para ver el detalle y el recibo, y confirma «Recibí mi pago»."],
          ['[data-testid="mis-numeros"]', "Mis números: entregas, % sin fallar y minutos promedio."],
        ],
        pasos: ["Abre la pestaña «Ganancias».", "Mira lo ganado y el día de pago.", "Cuando te paguen, abre el pago y toca «Recibí mi pago»."],
        tips: ["Las propinas son tuyas y salen aparte.", "Esta pestaña sale si el plan del colmado la incluye."],
      },
    ],
  },

  // ============================================================ CLIENTE
  cliente: {
    titulo: "Manual del cliente",
    corto: "Cliente",
    icono: "cart",
    color: "#0F766E",
    intro: "Cómo pedirle al colmado por su chat: escribes como en WhatsApp, mandas tu ubicación, eliges cómo pagar y el colmado te confirma el total.",
    url: "tucolmado.delywa.com",
    empieza: ["entrar", "pedir", "ubicacion", "pagar", "seguimiento"],
    grupos: [["Pedir", ["entrar", "pedir", "ubicacion", "pagar"]], ["Después", ["seguimiento"]]],
    modulos: [
      {
        id: "entrar", icono: "login", titulo: "Abrir el chat del colmado", cap: "c-entrar",
        que: "Abre el enlace o escanea el QR del colmado. Escribe tu nombre y tu teléfono una vez y ya puedes pedir.",
        spots: [
          ['[data-testid="text-nombre-colmado"]', "El colmado al que le estás escribiendo."],
          ['[data-testid="input-nombre-chat"]', "Tu nombre."],
          ['[data-testid="input-telefono-chat"]', "Tu teléfono: el colmado y el repartidor lo usan para llamarte."],
          ['[data-testid="button-entrar-chat"]', "Entrar al chat."],
        ],
        tips: [
          "Si vuelves el mismo día desde el mismo celular, sigues en la misma conversación.",
          "Después de 10 minutos sin escribir, por seguridad te pide tus datos otra vez.",
        ],
      },
      {
        id: "pedir", icono: "chat", titulo: "Hacer tu pedido", cap: "c-pedir",
        que: "Escribe lo que quieres como se lo dirías al colmadero: «2 libras de arroz, un aceite y 10 pesos de ajo». También puedes mandar una nota de voz.",
        spots: [
          ['[data-testid="lista-mensajes"]', "Tu conversación. El bot te va anotando el pedido."],
          ['[data-testid="opciones-rapidas"]', "Botones rápidos: «Eso es todo» o «Agregar más»."],
          ['[data-testid="input-mensaje"]', "Escribe aquí. Mantén el micrófono para una nota de voz."],
        ],
        pasos: ["Escribe los productos.", "Responde «¿Algo más?».", "Cuando termines, toca «Eso es todo»."],
        tips: [
          "El bot anota lo que escribes con tus mismas palabras (solo corrige la ortografía) y le pone un emoji a cada producto: 🍚 arroz, 🍺 fría, 🫒 aceite…",
          "«10 pesos de ajo» se anota como RD$10 de ajo, no como 10 ajos.",
          "Si hay botones pero prefieres escribir, escribe: el bot te contesta y después te repite la pregunta.",
          "Si el bot no entiende algo, el colmado lo lee y te responde.",
        ],
      },
      {
        id: "ubicacion", icono: "pin", titulo: "Tu ubicación", cap: "c-ubicacion",
        que: "El colmado te pide la ubicación en cada pedido, porque puedes estar en otro lugar. Si guardaste tu casa, toca «A mi casa».",
        spots: [
          ['[data-testid="opciones-rapidas"]', "«📍 Enviar mi ubicación» o «🏠 A mi casa» si ya la guardaste."],
          ['button[aria-label="Adjuntar ubicación o comprobante"]', "El botón + también tiene ubicación y foto del comprobante."],
        ],
        tips: ["Después de tu primer pedido, el bot te ofrece guardar tu casa. Tu dirección guardada nunca se muestra en el chat."],
      },
      {
        id: "pagar", icono: "card", titulo: "Cómo pagar", cap: "c-pagar",
        que: "Elige efectivo, tarjeta o transferencia. En efectivo, dile con cuánto vas a pagar para que el repartidor lleve tu devuelta. Por transferencia, te llegan las cuentas del colmado y envías la foto del comprobante con el botón «📸 Enviar comprobante».",
        spots: [
          ['[data-testid="opciones-rapidas"]', "Elige la forma de pago y, en efectivo, con cuánto pagas."],
          ['button[aria-label="Adjuntar ubicación o comprobante"]', "Transferencia: manda la foto del comprobante con el botón +."],
        ],
      },
      {
        id: "seguimiento", icono: "eye", titulo: "Confirmación y seguimiento", cap: "c-seguimiento",
        que: "El colmado revisa tu pedido y te manda los precios y el total. Después te avisa cuando va en camino, cuando está llegando y cuando se entregó.",
        spots: [
          ['[data-testid="estado-pedido"]', "El estado de tu pedido, siempre a la vista. Tócalo («Ver cómo va») para ver los pasos."],
          ['[data-testid="lista-mensajes"]', "Aquí te llegan el resumen, la confirmación con el total y los avisos de en camino y entregado."],
        ],
        tips: [
          "Arriba a la derecha, «Mis pedidos»: el pedido de ahora con sus pasos (enviado, confirmado, preparando, en camino, entregado) y los anteriores. «Volver al chat» te regresa a la conversación.",
          "Otro día, el saludo te ofrece «Repetir mi último pedido».",
          "Para cancelar, escribe «cancelar» antes de que salga.",
        ],
        faq: [["¿Por qué no veo mis pedidos de antes?", "Por seguridad, «Mis pedidos» muestra solo los que hiciste desde este mismo teléfono."]],
      },
    ],
  },
};

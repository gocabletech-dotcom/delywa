// @vitest-environment node
// Delywa por voz · Fase 1: entender frases del colmadero, hablar los pedidos y pasar la voz a texto en el servidor.
// Frases y datos inventados; nunca audio real ni datos de producción.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { colmados, configuracionSistema, pedidos, planes, vozFrases } from "@shared/schema";
import { comandoDeIA, historialHablado, nombreParecido, AYUDA, aplicarJerga, leerJerga, noEntendida, buscarProducto, datosNecesarios, parsearItems, dineroHablado, ejecutar, pedidoNuevoHablado, productosLista, type ContextoVoz, interpretar, numeroDePalabras, pedidoHablado, productosHablados, type PedidoVoz } from "@shared/voz";
import { createTestApp } from "./helpers";
import { createUser } from "../storage/users";
import { workersAI } from "../bot/ia";

describe("interpretar: frases dominicanas", () => {
  const casos: Array<[string, object]> = [
    ["Lee los pendientes", { intencion: "leer_pendientes" }],
    ["¿Qué tengo?", { intencion: "leer_pendientes" }],
    ["qué hay de nuevo", { intencion: "leer_pendientes" }],
    ["¿Cuántos pedidos tengo?", { intencion: "contar" }],
    ["cuántos hay", { intencion: "contar" }],
    ["el siguiente", { intencion: "siguiente" }],
    ["pasa al otro", { intencion: "siguiente" }],
    ["el anterior", { intencion: "anterior" }],
    ["léeme el pedido 214", { intencion: "leer_pedido", numero: 214 }],
    ["el pedido doscientos catorce", { intencion: "leer_pedido", numero: 214 }],
    ["el 7", { intencion: "leer_pedido", numero: 7 }],
    ["dime el pedido veinte", { intencion: "leer_pedido", numero: 20 }],
    ["el de Ana", { intencion: "leer_pedido", nombre: "ana" }],
    ["léeme el de doña Rosa", { intencion: "leer_pedido", nombre: "rosa" }],
    ["repite", { intencion: "repetir" }],
    ["otra vez", { intencion: "repetir" }],
    ["cállate", { intencion: "callar" }],
    ["silencio", { intencion: "callar" }],
    ["ayuda", { intencion: "ayuda" }],
    ["¿qué puedo decir?", { intencion: "ayuda" }],
    ["sí", { intencion: "si" }],
    ["dale", { intencion: "si" }],
    ["no", { intencion: "no" }],
  ];
  for (const [frase, esperado] of casos) it(`«${frase}»`, () => expect(interpretar(frase)).toMatchObject(esperado));
  it("lo que no entiende no se adivina", () => {
    for (const f of ["", "hola buenas", "cuánto cuesta el arroz", "asdf", "gracias por todo amigo"]) expect(interpretar(f).intencion).toBe("desconocido");
  });
  it("números en palabras y dígitos", () => {
    expect(numeroDePalabras("treinta y cinco")).toBe(35);
    expect(numeroDePalabras("mil doscientos")).toBe(1200);
    expect(numeroDePalabras("ciento dos")).toBe(102);
    expect(numeroDePalabras("214")).toBe(214);
    expect(numeroDePalabras("hola")).toBeNull();
  });
});

const p = (id: number, nombre: string, extra: Partial<PedidoVoz> = {}): PedidoVoz => ({
  id, clienteNombre: nombre, productos: JSON.stringify([{ nombre: "pollo", cantidad: 2 }, { nombre: "arroz", cantidad: 1 }, { nombre: "Presidente", cantidad: 3 }]),
  total: "0", totalConfirmado: null, tipoEntrega: "delivery", estado: "pendiente", ...extra,
});

describe("hablar y navegar los pedidos", () => {
  const lista = [p(10, "Ana"), p(11, "Pedro Pérez", { tipoEntrega: "pickup", totalConfirmado: "450.00", estado: "en_preparacion" }), p(12, "Ana María")];
  const base = { pedidos: lista, enfocadoId: null as number | null, ultima: "" };

  it("dice el pedido completo", () => {
    expect(pedidoHablado(lista[0])).toBe("Pedido 10 de Ana. Es delivery. dos pollo, un arroz y tres Presidente. El total está por confirmar. Está por preparar.");
    expect(pedidoHablado(lista[1])).toContain("Lo recogen en el negocio.");
    expect(pedidoHablado(lista[1])).toContain("Total, 450 pesos.");
    expect(pedidoHablado(lista[1])).toContain("en preparación");
  });
  it("dinero y productos en palabras", () => {
    expect(dineroHablado("450.00")).toBe("450 pesos");
    expect(dineroHablado("450.5")).toBe("450 con 50 pesos");
    expect(dineroHablado("0")).toBe("");
    expect(productosHablados("texto suelto")).toBe("texto suelto");
    expect(productosHablados("[]")).toBe("sin productos");
  });
  it("cuenta, lee el primero y recorre con siguiente y anterior", () => {
    expect(ejecutar({ intencion: "contar" }, base).respuesta).toBe("Tienes 3 pedidos activos.");
    const a = ejecutar({ intencion: "leer_pendientes" }, base);
    expect(a.enfocadoId).toBe(10);
    const b = ejecutar({ intencion: "siguiente" }, { ...base, enfocadoId: a.enfocadoId });
    expect(b.enfocadoId).toBe(11);
    const c = ejecutar({ intencion: "siguiente" }, { ...base, enfocadoId: 12 });
    expect(c.respuesta).toBe("Ese es el último pedido.");
    expect(c.enfocadoId).toBe(12);
    expect(ejecutar({ intencion: "anterior" }, { ...base, enfocadoId: 11 }).enfocadoId).toBe(10);
    expect(ejecutar({ intencion: "anterior" }, { ...base, enfocadoId: 10 }).respuesta).toBe("Ese es el primer pedido.");
  });
  it("busca por número y por nombre; si hay dos Ana, pregunta cuál", () => {
    expect(ejecutar({ intencion: "leer_pedido", numero: 11 }, base).enfocadoId).toBe(11);
    expect(ejecutar({ intencion: "leer_pedido", numero: 99 }, base).buscar).toEqual({ numero: 99, nombre: undefined }); // no está entre los activos: se busca en el historial
    expect(ejecutar({ intencion: "leer_pedido", nombre: "pedro" }, base).enfocadoId).toBe(11);
    const dos = ejecutar({ intencion: "leer_pedido", nombre: "ana" }, base);
    expect(dos.respuesta).toBe("Hay 2 pedidos de ana: el 10, el 12. Dime cuál.");
    expect(dos.enfocadoId).toBeNull();
    expect(ejecutar({ intencion: "leer_pedido", nombre: "luis" }, base).buscar).toEqual({ numero: undefined, nombre: "luis" });
  });
  it("sin pedidos, repetir, ayuda, callar y lo no entendido", () => {
    const vacio = { pedidos: [], enfocadoId: null, ultima: "" };
    expect(ejecutar({ intencion: "leer_pendientes" }, vacio).respuesta).toBe("No tienes pedidos activos ahora mismo.");
    expect(ejecutar({ intencion: "repetir" }, { ...base, ultima: "Hola" }).respuesta).toBe("Hola");
    expect(ejecutar({ intencion: "ayuda" }, base).respuesta).toBe(AYUDA);
    expect(ejecutar({ intencion: "callar" }, base).callar).toBe(true);
    expect(ejecutar({ intencion: "desconocido" }, base).respuesta).toContain("No te entendí");
  });
  it("anuncia un pedido nuevo y lista sus productos", () => {
    expect(pedidoNuevoHablado(p(30, "Rosa", { estado: "pendiente_confirmacion", tipoEntrega: "pickup" }))).toBe("Pedido nuevo, número 30, de Rosa. Lo recogen en el negocio. dos pollo, un arroz y tres Presidente. ¿En cuánto lo acepto? Di: acéptalo en, y el total.");
    expect(productosLista(p(1, "A").productos)).toEqual(["2 pollo", "1 arroz", "3 Presidente"]);
    expect(productosLista("texto suelto")).toEqual(["texto suelto"]);
    expect(productosLista("")).toEqual([]);
  });
  it("Fase 1 no cambia nada: «sí» sin nada pendiente no hace nada", () => {
    expect(ejecutar({ intencion: "si" }, base).respuesta).toBe("No tengo nada pendiente que confirmar.");
  });
});

describe("interpretar: órdenes que cambian pedidos", () => {
  const casos: Array<[string, object]> = [
    ["acéptalo en 450", { intencion: "aceptar", monto: 450 }],
    ["acepta el pedido 214 en cuatrocientos cincuenta", { intencion: "aceptar", numero: 214, monto: 450 }],
    ["confirma el de Ana por 1,200 pesos", { intencion: "aceptar", nombre: "ana", monto: 1200 }],
    ["acéptalo", { intencion: "aceptar" }],
    ["empieza a preparar", { intencion: "preparar" }],
    ["prepara el pedido 12", { intencion: "preparar", numero: 12 }],
    ["ese está listo", { intencion: "listo" }],
    ["márcalo listo", { intencion: "listo" }],
    ["ya está listo el de Pedro", { intencion: "listo", nombre: "pedro" }],
    ["mándalo con Juan", { intencion: "asignar", repartidor: "juan" }],
    ["asígnalo a Juan Pérez", { intencion: "asignar", repartidor: "juan perez" }],
    ["entregado", { intencion: "entregado" }],
    ["cancela el pedido 5", { intencion: "cancelar", numero: 5 }],
    ["cancélalo", { intencion: "cancelar" }],
    ["confirma el pago", { intencion: "pago" }],
    ["cuántos pedidos listos hay", { intencion: "contar" }],
  ];
  for (const [frase, esperado] of casos) it(`«${frase}»`, () => expect(interpretar(frase)).toMatchObject(esperado));
  it("«para» y «ya» solos callan, pero dentro de una orden no", () => {
    expect(interpretar("para").intencion).toBe("callar");
    expect(interpretar("ya").intencion).toBe("callar");
    expect(interpretar("mándalo para Juan").intencion).not.toBe("callar");
    expect(interpretar("ya está listo").intencion).toBe("listo");
  });
});

describe("ejecutar órdenes: confirmar, no adivinar y no pasarse", () => {
  const nuevo = p(20, "Lucía", { estado: "pendiente_confirmacion" });
  const porPreparar = p(21, "Mario", { estado: "pendiente" });
  const enCocina = p(22, "Nelly", { estado: "en_preparacion" });
  const listoDelivery = p(23, "Omar", { estado: "listo" });
  const listoPickup = p(24, "Paola", { estado: "listo", tipoEntrega: "pickup" });
  const pedidos = [nuevo, porPreparar, enCocina, listoDelivery, listoPickup];
  const repartidores = [{ id: 1, nombre: "Juan Pérez" }, { id: 2, nombre: "Juana Díaz" }, { id: 3, nombre: "Luis" }];
  const ctx = (extra: Partial<ContextoVoz> = {}): ContextoVoz => ({ pedidos, enfocadoId: null, ultima: "", repartidores, ...extra });

  it("sin pedido resaltado ni nombre, pregunta de cuál: nunca actúa sobre «el primero»", () => {
    const r = ejecutar({ intencion: "listo" }, ctx());
    expect(r.respuesta).toContain("¿De cuál pedido?");
    expect(r.correr).toBeUndefined(); expect(r.pedir).toBeUndefined();
  });
  it("confirmar con total: repite el monto y espera «sí»; solo entonces corre", () => {
    const r = ejecutar({ intencion: "aceptar", monto: 450 }, ctx({ enfocadoId: 20 }));
    expect(r.respuesta).toBe("¿Confirmo el pedido 20 de Lucía en 450 pesos, con el delivery incluido? Se le avisa al cliente. Di sí o no.");
    expect(r.pedir).toMatchObject({ tipo: "confirmar", pedidoId: 20, total: 450 });
    expect(r.correr).toBeUndefined();
    const si = ejecutar({ intencion: "si" }, ctx({ enfocadoId: 20, pendiente: r.pedir }));
    expect(si.correr).toMatchObject({ tipo: "confirmar", pedidoId: 20, total: 450 });
    expect(ejecutar({ intencion: "no" }, ctx({ enfocadoId: 20, pendiente: r.pedir })).respuesta).toBe("Listo, no hice nada.");
  });
  it("sin monto pregunta cuánto; un monto absurdo se rechaza", () => {
    expect(ejecutar({ intencion: "aceptar" }, ctx({ enfocadoId: 20 })).respuesta).toContain("¿En cuánto confirmo el pedido 20");
    expect(ejecutar({ intencion: "aceptar", monto: 9_999_999 }, ctx({ enfocadoId: 20 })).respuesta).toContain("No entendí bien el monto");
  });
  it("no confirma lo que ya está confirmado", () => {
    expect(ejecutar({ intencion: "aceptar", numero: 21, monto: 100 }, ctx()).respuesta).toBe("El pedido 21 ya está por preparar.");
  });
  it("preparar y listo corren directo en «importante» y preguntan en «todo»", () => {
    const a = ejecutar({ intencion: "preparar", numero: 21 }, ctx());
    expect(a.correr).toMatchObject({ tipo: "estado", pedidoId: 21, estado: "en_preparacion" });
    const b = ejecutar({ intencion: "listo", numero: 22 }, ctx());
    expect(b.correr).toMatchObject({ estado: "listo" });
    const c = ejecutar({ intencion: "listo", numero: 22 }, ctx({ confirmar: "todo" }));
    expect(c.correr).toBeUndefined();
    expect(c.pedir).toMatchObject({ estado: "listo" });
    expect(c.respuesta).toContain("Di sí o no");
  });
  it("respeta el orden de los estados", () => {
    expect(ejecutar({ intencion: "listo", numero: 21 }, ctx()).respuesta).toContain("está por preparar, así que no puedo marcarlo listo");
    expect(ejecutar({ intencion: "preparar", numero: 22 }, ctx()).correr).toBeUndefined();
    expect(ejecutar({ intencion: "entregado", numero: 21 }, ctx()).pedir).toBeUndefined();
  });
  it("entregar y cancelar siempre preguntan", () => {
    expect(ejecutar({ intencion: "entregado", numero: 24 }, ctx()).pedir).toMatchObject({ estado: "entregado" });
    const c = ejecutar({ intencion: "cancelar", numero: 23 }, ctx());
    expect(c.pedir).toMatchObject({ estado: "cancelado" });
    expect(c.respuesta).toBe("¿Cancelo el pedido 23 de Omar? Di sí o no.");
  });
  it("mandar con repartidor: busca por nombre, pregunta si hay dos y no manda pickup ni pedidos sin terminar", () => {
    const ok = ejecutar({ intencion: "asignar", numero: 23, repartidor: "luis" }, ctx());
    expect(ok.pedir).toMatchObject({ tipo: "asignar", pedidoId: 23, deliveryId: 3 });
    expect(ok.respuesta).toContain("Se le avisa al repartidor y al cliente");
    expect(ejecutar({ intencion: "asignar", numero: 23, repartidor: "juan" }, ctx()).respuesta).toBe("Hay 2 repartidores con ese nombre: Juan Pérez, Juana Díaz. Dime el nombre completo.");
    expect(ejecutar({ intencion: "asignar", numero: 23, repartidor: "pepe" }, ctx()).respuesta).toContain("No encuentro un repartidor");
    expect(ejecutar({ intencion: "asignar", numero: 23 }, ctx()).respuesta).toContain("¿Con cuál repartidor");
    expect(ejecutar({ intencion: "asignar", numero: 24, repartidor: "luis" }, ctx()).respuesta).toContain("no lleva repartidor");
    expect(ejecutar({ intencion: "asignar", numero: 22, repartidor: "luis" }, ctx()).respuesta).toContain("no puedo mandarlo con un repartidor");
  });
  it("«sí» vencido o sin pregunta no hace nada; el pago no se confirma por voz", () => {
    expect(ejecutar({ intencion: "si" }, ctx()).correr).toBeUndefined();
    expect(ejecutar({ intencion: "pago" }, ctx()).respuesta).toContain("en pantalla");
  });
});

describe("mostrador, fiado y consultas por voz", () => {
  const menu = [
    { id: 1, nombre: "Arroz", precio: "60", disponible: true, inventario: 20, inventarioMinimo: 5 },
    { id: 2, nombre: "Presidente grande", precio: "150", disponible: true, inventario: 3, inventarioMinimo: 6 },
    { id: 3, nombre: "Presidente pequeña", precio: "90", disponible: true, inventario: 10, inventarioMinimo: 2 },
    { id: 4, nombre: "Pan de agua", precio: "10", disponible: true, inventario: 0, inventarioMinimo: 5 },
    { id: 5, nombre: "Leche", precio: "70", disponible: false, inventario: null },
  ];
  const cuentas = [
    { id: 1, nombre: "Rosa Martínez", saldo: 1200, limite: 2000 },
    { id: 2, nombre: "Rosa Peña", saldo: 0, limite: null },
    { id: 3, nombre: "Pedro Pérez", saldo: 300, limite: null },
  ];
  const ctx = (extra: Partial<ContextoVoz> = {}): ContextoVoz => ({ pedidos: [], enfocadoId: null, ultima: "", menu, cuentas, ...extra });
  const dicho = (frase: string, extra: Partial<ContextoVoz> = {}) => ejecutar(interpretar(frase), ctx(extra));

  it("entiende las consultas del negocio", () => {
    expect(interpretar("¿Cuánto vendí hoy?").intencion).toBe("ventas_hoy");
    expect(interpretar("cómo van las ventas").intencion).toBe("ventas_hoy");
    expect(interpretar("qué se acabó").intencion).toBe("agotados");
    expect(interpretar("cuánto me deben").intencion).toBe("fiado_total");
    expect(interpretar("cuánto debe doña Rosa")).toMatchObject({ intencion: "deuda_de", nombre: "rosa" });
    expect(interpretar("cuántos pedidos hay").intencion).toBe("contar");
  });
  it("entiende abonos, fiados y ventas", () => {
    expect(interpretar("doña Rosa abonó 500")).toMatchObject({ intencion: "abono", monto: 500, nombre: "rosa" });
    expect(interpretar("Rosa me pagó trescientos")).toMatchObject({ intencion: "abono", monto: 300, nombre: "rosa" });
    expect(interpretar("fíale 500 a doña Rosa")).toMatchObject({ intencion: "fiar", monto: 500, nombre: "rosa" });
    expect(interpretar("véndele dos arroz y una Presidente grande")).toMatchObject({ intencion: "vender", metodo: "efectivo", items: [{ cantidad: 2, nombre: "arroz" }, { cantidad: 1, nombre: "presidente grande" }] });
    expect(interpretar("véndeme 3 pan en tarjeta")).toMatchObject({ intencion: "vender", metodo: "tarjeta" });
    expect(interpretar("vende dos arroz a Rosa fiado")).toMatchObject({ intencion: "vender", metodo: "fiado", nombre: "rosa" });
  });
  it("«y» no parte un nombre de producto", () => {
    expect(parsearItems("arroz con pollo y habichuelas")).toEqual([{ cantidad: 1, nombre: "arroz con pollo y habichuelas" }]);
    expect(parsearItems("dos arroz y tres leches")).toEqual([{ cantidad: 2, nombre: "arroz" }, { cantidad: 3, nombre: "leches" }]);
  });
  it("sabe qué datos pedir al servidor", () => {
    expect(datosNecesarios({ intencion: "ventas_hoy" })).toEqual(["ventas"]);
    expect(datosNecesarios({ intencion: "vender", metodo: "fiado" })).toEqual(["menu", "fiado"]);
    expect(datosNecesarios({ intencion: "listo" })).toEqual([]);
  });
  it("busca el producto sin adivinar entre dos", () => {
    expect("producto" in buscarProducto("arroces", menu)).toBe(true);
    expect("ambiguos" in buscarProducto("presidente", menu)).toBe(true);
    expect("producto" in buscarProducto("presidente grande", menu)).toBe(true);
    expect("ninguno" in buscarProducto("pizza", menu)).toBe(true);
  });
  it("contesta ventas, agotados y fiado", () => {
    expect(dicho("cuánto vendí hoy", { ventasHoy: { totalVentas: "12500", pedidosEntregados: 18, pedidosCancelados: 1 } }).respuesta).toContain("18 pedidos entregados");
    expect(dicho("cuánto vendí hoy", { ventasHoy: null }).respuesta).toContain("No pude consultar");
    const a = dicho("qué se acabó").respuesta;
    expect(a).toContain("Pan de agua"); expect(a).toContain("Leche"); expect(a).toContain("Presidente grande");
    expect(dicho("cuánto me deben").respuesta).toContain("Rosa Martínez");
    expect(dicho("cuánto debe Pedro").respuesta).toContain("Pedro Pérez debe");
    expect(dicho("cuánto debe Rosa").respuesta).toContain("2 cuentas");
    expect(dicho("cuánto debe Juan").respuesta).toContain("No encuentro");
    expect(dicho("cuánto me deben", { cuentas: undefined }).respuesta).toContain("No pude consultar el fiado");
  });
  it("un abono y un fiado preguntan antes y respetan los límites", () => {
    const r = dicho("doña Rosa Martínez abonó 500");
    expect(r.respuesta).toContain("¿Anoto un abono"); expect(r.correr).toBeUndefined();
    expect(r.pedir).toMatchObject({ tipo: "abono", cuentaId: 1, monto: 500 });
    expect(dicho("Pedro abonó 900").respuesta).toContain("más de lo que debe");
    expect(dicho("Rosa Peña abonó 100").respuesta).toContain("no debe nada");
    expect(dicho("Rosa abonó 100").respuesta).toContain("2 cuentas");
    expect(dicho("fíale 900 a Rosa Martínez").respuesta).toContain("No se le puede fiar tanto");
    expect(dicho("fíale 300 a Rosa Martínez").pedir).toMatchObject({ tipo: "cargo", cuentaId: 1, monto: 300 });
    expect(dicho("fíale 600000 a Pedro").respuesta).toContain("monto");
    const si = ejecutar(interpretar("sí"), ctx({ pendiente: r.pedir! }));
    expect(si.correr).toMatchObject({ tipo: "abono", monto: 500 });
  });
  it("una venta lee el total, pregunta y no registra nada si algo no cuadra", () => {
    const r = dicho("véndele dos arroz y una Presidente grande");
    expect(r.respuesta).toContain("270 pesos"); expect(r.respuesta).toContain("¿Registro la venta?");
    expect(r.pedir).toMatchObject({ tipo: "venta", metodo: "efectivo", monto: 270, items: [{ menuProductoId: 1, cantidad: 2 }, { menuProductoId: 2, cantidad: 1 }] });
    expect(r.pedir?.idLocal).toBeTruthy();
    expect(dicho("véndele cuatro presidente grande").respuesta).toContain("Solo quedan 3");
    expect(dicho("véndele un pan de agua").respuesta).toContain("agotado");
    expect(dicho("véndele una leche").respuesta).toContain("agotado");
    expect(dicho("véndele una pizza").respuesta).toContain("No encuentro");
    expect(dicho("véndele una presidente").respuesta).toContain("¿Cuál");
    expect(dicho("véndele dos arroz y una pizza").pedir).toBeUndefined();
    expect(dicho("véndele dos arroz", { menu: undefined }).respuesta).toContain("No pude leer el menú");
  });
  it("vender fiado exige cuenta clara y respeta el límite", () => {
    expect(dicho("vende dos arroz a Pedro fiado").pedir).toMatchObject({ tipo: "venta", metodo: "fiado", cuentaId: 3 });
    expect(dicho("vende dos arroz a Rosa fiado").respuesta).toContain("2 cuentas");
    expect(dicho("vende un arroz fiado").respuesta).toContain("¿A quién");
    expect(dicho("vende 20 arroz a Rosa Martínez fiado").respuesta).toContain("No se le puede fiar tanto");
  });
  it("la misma venta lleva siempre su propio identificador", () => {
    const a = dicho("véndele un arroz").pedir!, b = dicho("véndele un arroz").pedir!;
    expect(a.idLocal).not.toBe(b.idLocal);
  });
});

describe("jerga propia y frases no entendidas", () => {
  const jerga = [{ dicho: "dale pa'lla", significa: "está listo" }, { dicho: "la fria", significa: "presidente grande" }];
  it("cambia lo que dices por lo que significa, solo palabras completas", () => {
    expect(aplicarJerga("Dale pa'llá", jerga)).toBe("esta listo");
    expect(aplicarJerga("véndele dos la fría", jerga)).toBe("vendele dos presidente grande");
    expect(aplicarJerga("la friaje", jerga)).toBe("la friaje");
    expect(aplicarJerga("lee los pendientes", [])).toBe("lee los pendientes");
  });
  it("con la jerga la frase se entiende", () => {
    expect(noEntendida("dale pa'lla")).toBe(true);
    expect(noEntendida(aplicarJerga("dale pa'lla", jerga))).toBe(false);
    expect(interpretar(aplicarJerga("véndele dos la fría", jerga))).toMatchObject({ intencion: "vender", items: [{ cantidad: 2, nombre: "presidente grande" }] });
  });
  it("lee la jerga guardada sin romperse con datos malos", () => {
    expect(leerJerga("no es json")).toEqual([]);
    expect(leerJerga('[{"dicho":"a","significa":"b"},{"dicho":"","significa":"x"},5]')).toEqual([{ dicho: "a", significa: "b" }]);
    expect(leerJerga(Array.from({ length: 50 }, (_, i) => ({ dicho: `d${i}`, significa: "x" }))).length).toBe(30);
  });
});

describe("transcribir la voz en el servidor", () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;
  let colmado: typeof colmados.$inferSelect, otro: typeof colmados.$inferSelect;
  let dueno: ReturnType<Awaited<ReturnType<typeof createTestApp>>["client"]>;
  const runOriginal = workersAI.run;
  const audio = `data:audio/webm;base64,${btoa("audio de prueba")}`;
  beforeAll(async () => {
    t = await createTestApp();
    const idPlan = (await t.db.select().from(planes))[0].id;
    [colmado] = await t.db.insert(colmados).values({ nombre: "Colmado Voz", slug: "colmado-voz", whatsappNumero: "18094660020", direccion: "Calle 1", planId: idPlan } as any).returning();
    [otro] = await t.db.insert(colmados).values({ nombre: "Colmado Ajeno", slug: "colmado-ajeno", whatsappNumero: "18094660021", direccion: "Calle 2", planId: idPlan } as any).returning();
    const d = await createUser(t.db, { idPrefix: "owner", email: "voz@delywa.test", password: "voz-clave-12345", firstName: "Rosa", role: "colmado_owner", colmadoId: colmado.id } as any);
    await t.db.update(colmados).set({ ownerUserId: d.id }).where(eq(colmados.id, colmado.id));
    dueno = t.client();
    await dueno.request("POST", "/api/auth/login", { username: "voz@delywa.test", password: "voz-clave-12345" });
    workersAI.simulada = true;
    workersAI.run = async (_env, modelo) => (modelo.includes("whisper") ? { text: "lee los pendientes" } : { response: "" });
  }, 60_000);
  afterAll(async () => { workersAI.run = runOriginal; workersAI.simulada = false; await t?.dispose(); });

  it("devuelve el texto de lo que dijo", async () => {
    const r = await dueno.request("POST", `/api/colmados/${colmado.id}/voz/transcribir`, { audioData: audio });
    expect(r.status).toBe(200);
    expect(r.json.texto).toBe("lee los pendientes");
  });
  it("pide sesión y no deja usar la voz de otro negocio", async () => {
    expect((await t.client().request("POST", `/api/colmados/${colmado.id}/voz/transcribir`, { audioData: audio })).status).toBe(401);
    expect((await dueno.request("POST", `/api/colmados/${otro.id}/voz/transcribir`, { audioData: audio })).status).toBe(403);
  });
  it("rechaza audio mal formado o demasiado largo", async () => {
    expect((await dueno.request("POST", `/api/colmados/${colmado.id}/voz/transcribir`, { audioData: "hola" })).status).toBe(400);
    expect((await dueno.request("POST", `/api/colmados/${colmado.id}/voz/transcribir`, { audioData: `data:audio/webm;base64,${"A".repeat(2_100_000)}` })).status).toBe(413);
  });
  it("el interruptor del negocio la apaga y se cambia desde Configuración", async () => {
    const off = await dueno.request("PATCH", `/api/colmados/${colmado.id}`, { vozActiva: false });
    expect(off.status).toBe(200);
    expect((await dueno.request("POST", `/api/colmados/${colmado.id}/voz/transcribir`, { audioData: audio })).status).toBe(409);
    expect((await dueno.request("GET", `/api/colmados/${colmado.id}`)).json.vozActiva).toBe(false);
    await dueno.request("PATCH", `/api/colmados/${colmado.id}`, { vozActiva: true });
    expect((await dueno.request("PATCH", `/api/colmados/${colmado.id}`, { vozLeerNuevos: true })).status).toBe(200);
    expect((await dueno.request("GET", `/api/colmados/${colmado.id}`)).json.vozLeerNuevos).toBe(true);
    expect((await dueno.request("PATCH", `/api/colmados/${colmado.id}`, { vozConfirmar: "mucho" })).status).toBe(400);
    expect((await dueno.request("PATCH", `/api/colmados/${colmado.id}`, { vozConfirmar: "todo" })).status).toBe(200);
    expect((await dueno.request("GET", `/api/colmados/${colmado.id}`)).json.vozConfirmar).toBe("todo");
    expect((await dueno.request("POST", `/api/colmados/${colmado.id}/voz/transcribir`, { audioData: audio })).status).toBe(200);
  });
  it("sin voz de IA conectada avisa con claridad", async () => {
    workersAI.simulada = false;
    const r = await dueno.request("POST", `/api/colmados/${colmado.id}/voz/transcribir`, { audioData: audio });
    workersAI.simulada = true;
    expect(r.status).toBe(503);
  });
  it("cuenta lo entendido, guarda las frases que no y deja descartarlas", async () => {
    const url = `/api/colmados/${colmado.id}/voz`;
    expect((await t.client().request("POST", `${url}/resultado`, { entendida: true })).status).toBe(401);
    expect((await dueno.request("POST", `${url}/resultado`, {})).status).toBe(400);
    for (let i = 0; i < 3; i++) expect((await dueno.request("POST", `${url}/resultado`, { entendida: true })).status).toBe(200);
    await dueno.request("POST", `${url}/resultado`, { entendida: false, frase: "Dale pa'llá!" });
    await dueno.request("POST", `${url}/resultado`, { entendida: false, frase: "dale pa'lla" });
    const r = await dueno.request("GET", `${url}/resumen`);
    expect(r.json).toMatchObject({ entendidas: 3, noEntendidas: 2, porcentaje: 60 });
    expect(r.json.frases).toHaveLength(1);
    expect(r.json.frases[0]).toMatchObject({ frase: "dale pa'lla", veces: 2 });
    expect((await dueno.request("GET", `/api/colmados/${otro.id}/voz/resumen`)).status).toBe(403);
    expect((await dueno.request("DELETE", `${url}/frases/${r.json.frases[0].id}`)).status).toBe(200);
    expect((await dueno.request("GET", `${url}/resumen`)).json.frases).toHaveLength(0);
  });
  it("si apagas el aprendizaje solo cuenta y no guarda frases", async () => {
    await dueno.request("PUT", `/api/colmados/${colmado.id}/voz/ajustes`, { aprender: false });
    await dueno.request("POST", `/api/colmados/${colmado.id}/voz/resultado`, { entendida: false, frase: "algo privado" });
    expect(await t.db.select().from(vozFrases).where(eq(vozFrases.colmadoId, colmado.id))).toHaveLength(0);
    await dueno.request("PUT", `/api/colmados/${colmado.id}/voz/ajustes`, { aprender: true });
  });
  it("guarda la jerga, la lee y rechaza lo mal formado", async () => {
    const url = `/api/colmados/${colmado.id}/voz/ajustes`;
    expect((await t.client().request("GET", url)).status).toBe(401);
    expect((await dueno.request("GET", url)).json).toEqual({ aprender: true, jerga: [] });
    const ok = await dueno.request("PUT", url, { jerga: [{ dicho: "la fria", significa: "presidente grande" }] });
    expect(ok.status).toBe(200);
    expect((await dueno.request("GET", url)).json).toEqual({ aprender: true, jerga: [{ dicho: "la fria", significa: "presidente grande" }] });
    expect((await dueno.request("PUT", url, { aprender: false })).json.jerga).toHaveLength(1); // no pisa lo que no se manda
    await dueno.request("PUT", url, { aprender: true });
    expect((await dueno.request("PUT", url, { jerga: [{ dicho: "x", significa: "" }] })).status).toBe(400);
    expect((await dueno.request("PUT", url, { jerga: "hola" })).status).toBe(400);
    expect((await dueno.request("PUT", url, { jerga: Array.from({ length: 31 }, (_, i) => ({ dicho: `d${i}`, significa: "x" })) })).status).toBe(400);
    expect((await dueno.request("GET", `/api/colmados/${otro.id}/voz/ajustes`)).status).toBe(403);
    expect((await dueno.request("PUT", `/api/colmados/${otro.id}/voz/ajustes`, { aprender: false })).status).toBe(403);
  });

  describe("buscar en todo el historial y la ayuda inteligente con cuota diaria", () => {
    let ordenIA: unknown = { intencion: "leer_pedido", nombre: "wally", ultimo: true };
    beforeAll(async () => {
      await t.db.insert(pedidos).values([
        { colmadoId: colmado.id, clienteNombre: "Wally Prueba", clienteWhatsapp: "18095550901", clienteUbicacion: "Calle 1", productos: JSON.stringify([{ nombre: "Arroz", cantidad: 3 }]), total: "108", montoPago: "0", estado: "entregado" },
        { colmadoId: colmado.id, clienteNombre: "Wally Prueba", clienteWhatsapp: "18095550901", clienteUbicacion: "Calle 1", productos: JSON.stringify([{ nombre: "Pan", cantidad: 1 }]), total: "25", montoPago: "0", estado: "entregado" },
        { colmadoId: otro.id, clienteNombre: "Wally Ajeno", clienteWhatsapp: "18095550902", clienteUbicacion: "Calle 2", productos: "[]", total: "1", montoPago: "0", estado: "pendiente" },
      ] as any);
      workersAI.run = async (_env, modelo) => (modelo.includes("whisper") ? { text: "lee los pendientes" } : { response: JSON.stringify(ordenIA), usage: { prompt_tokens: 600, completion_tokens: 30 } });
    });
    it("encuentra el último pedido de un cliente, también los entregados, aunque el nombre llegue mal escrito", async () => {
      const url = `/api/colmados/${colmado.id}/voz/buscar`;
      expect((await t.client().request("GET", `${url}?nombre=wally`)).status).toBe(401);
      const r = await dueno.request("GET", `${url}?nombre=${encodeURIComponent("Gualy")}`);
      expect(r.status).toBe(200);
      expect(r.json.pedidos).toHaveLength(2);
      expect(r.json.pedidos[0].clienteNombre).toBe("Wally Prueba");
      expect(r.json.pedidos[0].id).toBeGreaterThan(r.json.pedidos[1].id); // el más reciente primero
      expect(r.json.pedidos.some((p: any) => p.clienteNombre === "Wally Ajeno")).toBe(false); // nunca de otro negocio
      expect(historialHablado(r.json.pedidos, { nombre: "wally" })).toContain(`El último pedido de Wally Prueba es el ${r.json.pedidos[0].id}`);
      expect((await dueno.request("GET", `${url}?numero=${r.json.pedidos[1].id}`)).json.pedidos).toHaveLength(1);
      expect((await dueno.request("GET", url)).status).toBe(400);
    });
    it("la IA dice cuál orden es y gasta una de la cuota; al acabarse avisa y queda en manual", async () => {
      await t.db.insert(configuracionSistema).values({ clave: "ia_voz_ordenes_diarias", valor: "2" } as any);
      const url = `/api/colmados/${colmado.id}/voz`;
      expect((await dueno.request("GET", `${url}/cuota`)).json).toMatchObject({ cuota: 2, restantes: 2 });
      const r1 = await dueno.request("POST", `${url}/entender`, { texto: "wally cuál fue su compra" });
      expect(r1.json).toEqual({ comando: { intencion: "leer_pedido", nombre: "wally", ultimo: true }, restantes: 1 });
      ordenIA = { intencion: "borrar_todo", monto: 99999999 };
      expect((await dueno.request("POST", `${url}/entender`, { texto: "borra todo" })).json.comando).toEqual({ intencion: "desconocido" });
      expect((await dueno.request("POST", `${url}/entender`, { texto: "otra cosa" })).json).toEqual({ agotada: true, cuota: 2 });
      expect((await dueno.request("GET", `${url}/cuota`)).json.restantes).toBe(0);
      // La cuota es de cada negocio: el otro no se ve afectado ni se puede usar.
      expect((await dueno.request("POST", `/api/colmados/${otro.id}/voz/entender`, { texto: "hola" })).status).toBe(403);
    });
  });
});

describe("buscar sin buscar: relleno, nombres parecidos y respuesta de la IA", () => {
  const casos: Array<[string, object]> = [
    ["búscame el último pedido de Wally", { intencion: "leer_pedido", nombre: "wally", ultimo: true }],
    ["Oye, tráeme lo de Wally por favor", { intencion: "leer_pedido", nombre: "wally" }],
    ["¿qué pidió doña Rosa ayer?", { intencion: "leer_pedido", nombre: "rosa", ultimo: true }],
    ["el último de Ana", { intencion: "leer_pedido", nombre: "ana", ultimo: true }],
    ["búscame el pedido 214", { intencion: "leer_pedido", numero: 214 }],
    ["por favor, lee los pendientes", { intencion: "leer_pendientes" }],
    ["el de Wally ponlo listo", { intencion: "listo", nombre: "wally" }],
  ];
  for (const [frase, esperado] of casos) it(`«${frase}»`, () => expect(interpretar(frase)).toMatchObject(esperado));
  it("no confunde una orden con una búsqueda", () => {
    expect(interpretar("cancela el de Ana").intencion).toBe("cancelar");
    expect(interpretar("los pedidos de hoy").intencion).not.toBe("leer_pedido");
  });
  it("nombres que el dictado escribe mal", () => {
    expect(nombreParecido("wali", "Wally Moya")).toBe(true);
    expect(nombreParecido("gualy", "Wally")).toBe(true);
    expect(nombreParecido("rosa", "Rosaura Díaz")).toBe(true);
    expect(nombreParecido("pedro", "Pablo")).toBe(false);
  });
  it("el último pedido de alguien que no está activo se busca en el historial", () => {
    const base: ContextoVoz = { pedidos: [], enfocadoId: null, ultima: "" };
    expect(ejecutar({ intencion: "leer_pedido", nombre: "wally", ultimo: true }, base).buscar).toEqual({ nombre: "wally" });
    expect(historialHablado([], { nombre: "wally" })).toBe("No encuentro pedidos de wally.");
  });
  it("lo que diga la IA se limpia: solo órdenes conocidas y números razonables", () => {
    expect(comandoDeIA({ intencion: "listo", nombre: "Ana", numero: null })).toEqual({ intencion: "listo", nombre: "Ana" });
    expect(comandoDeIA({ intencion: "hackear" })).toEqual({ intencion: "desconocido" });
    expect(comandoDeIA({ intencion: "aceptar", monto: -5 })).toEqual({ intencion: "aceptar" });
    expect(comandoDeIA({ intencion: "vender" })).toEqual({ intencion: "desconocido" });
    expect(comandoDeIA("basura")).toEqual({ intencion: "desconocido" });
  });
});

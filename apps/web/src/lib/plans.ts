/**
 * Los planes que CrediSmart ofrecerá a los prestamistas. IMPORTANTE (honestidad): hoy NO hay cobro ni límites
 * automáticos; los planes describen lo que se ofrecerá y los precios se confirman con los prestamistas piloto.
 */
export interface Plan {
  id: string;
  name: string;
  forWhom: string;
  loans: string;
  users: string;
  features: string[];
  highlight?: boolean;
}

export const PLANS: Plan[] = [
  {
    id: "prueba",
    name: "Prueba",
    forWhom: "Para conocer el sistema",
    loans: "Hasta 5 préstamos activos",
    users: "1 usuario",
    features: ["Cartera, cobros y recibos con QR", "Contabilidad que cuadra sola", "Bitácora inalterable"],
  },
  {
    id: "basico",
    name: "Básico",
    forWhom: "Prestamista independiente",
    loans: "Hasta 50 préstamos activos",
    users: "2 usuarios",
    features: ["Todo lo de Prueba", "Guía de riesgo explicable", "Ruta de cobro del día", "Portal para tus clientes"],
    highlight: true,
  },
  {
    id: "profesional",
    name: "Profesional",
    forWhom: "Con cobradores y contador",
    loans: "Hasta 300 préstamos activos",
    users: "6 usuarios",
    features: ["Todo lo de Básico", "Conciliación bancaria", "Cobro sin internet", "Roles: dueño, cobrador y contador"],
  },
  {
    id: "empresarial",
    name: "Empresarial",
    forWhom: "Varias sucursales",
    loans: "Sin tope de préstamos",
    users: "A medida",
    features: ["Todo lo de Profesional", "Soporte prioritario", "Acompañamiento en la migración del cuaderno"],
  },
];

export const ADD_ONS = [
  "Avisos automáticos por WhatsApp",
  "Lectura automática de comprobantes",
  "Marca propia en el portal y los documentos",
  "Migración de tu cuaderno al sistema (pago único)",
];

/** Texto legal corto que acompaña a todas las páginas públicas. */
export const PLATFORM_NOTICE =
  "CrediSmart es una plataforma tecnológica: no presta dinero, no capta ahorros, no custodia fondos y no garantiza a ningún prestamista. El contrato es siempre entre el prestamista y su cliente.";

/**
 * Los planes de CrediSmart para los prestamistas. Los límites de préstamos abiertos y de usuarios SÍ se aplican (los valores
 * salen de PLAN_LIMITS en @app/contracts, los mismos que usa el servidor). IMPORTANTE (honestidad): hoy todos los planes incluyen
 * todas las funciones, no hay cobro automático y los precios se confirman con los prestamistas piloto.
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
    loans: "Hasta 3 préstamos activos o por firmar",
    users: "1 usuario",
    features: ["Cartera, cobros y recibos con QR", "Contabilidad que cuadra sola", "Bitácora inalterable"],
  },
  {
    id: "basico",
    name: "Básico",
    forWhom: "Prestamista independiente",
    loans: "Hasta 50 préstamos activos o por firmar",
    users: "2 usuarios",
    features: ["Todo lo de Prueba", "Guía de riesgo explicable", "Ruta de cobro del día", "Portal para tus clientes"],
    highlight: true,
  },
  {
    id: "profesional",
    name: "Profesional",
    forWhom: "Con cobradores y contador",
    loans: "Hasta 300 préstamos activos o por firmar",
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
  "Avisos automáticos por WhatsApp (próximamente)",
  "Lectura automática de comprobantes",
  "Marca propia en el portal y los documentos",
  "Migración de tu cuaderno al sistema (pago único)",
];

/** Texto legal corto que acompaña a todas las páginas públicas. */
export const PLATFORM_NOTICE =
  "CrediSmart es una plataforma tecnológica: no presta dinero, no capta ahorros, no custodia fondos y no garantiza a ningún prestamista. El contrato es siempre entre el prestamista y su cliente.";

import { Money, type LateFeeConfig } from "@app/domain";
import type { Services } from "../http/services";
import type { RequestContext } from "../shared/application/ports";
import type { RelojDelEscenario } from "./escenario-diciembre";

/**
 * Carga de volumen para grabar el video: cientos de clientes, préstamos, ventas a plazos, cobros y recibos repartidos entre
 * agosto y el día de hoy, con cuentas de personal y de clientes con contraseñas conocidas.
 *
 * Todo pasa por los mismos casos de uso que usa el sistema (no se escribe nada directo en la base), así que los recibos, la
 * contabilidad y la bitácora salen coherentes. Los nombres, documentos y teléfonos son inventados. Es determinista: con el mismo
 * punto de partida produce siempre lo mismo.
 */

export interface Credencial {
  negocio: string;
  quien: string;
  entraCon: string;
  contrasena: string;
  nota: string;
}

export interface ResumenDeVolumen {
  credenciales: Credencial[];
  avisos: string[];
}

type Frecuencia = "WEEKLY" | "BIWEEKLY" | "MONTHLY";
type Metodo = "FLAT" | "DECLINING" | "INTEREST_ONLY";
type Perfil = "AL_DIA" | "ATRASADO" | "MORA" | "PARCIAL" | "PRORROGA";

const CLAVE_DEL_PERSONAL = "Equipo-2026-clave";
const CLAVE_DE_CLIENTES = "Cliente-2026-clave";

// ------------------------------------------------------------------------------------------------
// Azar repetible y datos inventados
// ------------------------------------------------------------------------------------------------

function crearAzar(semilla: number): () => number {
  let estado = semilla >>> 0;
  return () => {
    estado = (estado + 0x6d2b79f5) >>> 0;
    let t = estado;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Azar = () => number;
const elegir = <T>(lista: readonly T[], azar: Azar): T => lista[Math.floor(azar() * lista.length)]!;
const entre = (min: number, max: number, azar: Azar) => min + Math.floor(azar() * (max - min + 1));

const NOMBRES = ["José", "María", "Carlos", "Ana", "Luis", "Rosa", "Pedro", "Gloria", "Marvin", "Daniela", "Wilmer", "Karla", "Óscar", "Lidia", "Julio", "Reina", "Mario", "Sandra", "Héctor", "Dilcia", "Rigoberto", "Yesenia", "Santos", "Norma", "Edwin", "Suyapa", "Nelson", "Iris", "Tomás", "Blanca", "Elvin", "Marlen", "Alexis", "Cindy", "Rafael", "Lesly", "Denis", "Maribel", "Allan", "Fátima"] as const;
const APELLIDOS = ["Hernández", "Martínez", "López", "Rodríguez", "García", "Pérez", "Flores", "Gómez", "Reyes", "Mejía", "Cruz", "Ramos", "Aguilar", "Castellanos", "Zelaya", "Maldonado", "Sandoval", "Cárcamo", "Bonilla", "Navarro", "Ordóñez", "Pineda", "Villalta", "Santos", "Ponce", "Alvarado", "Cáceres", "Lara", "Portillo", "Euceda", "Matute", "Girón", "Orellana", "Paz", "Funes", "Carranza"] as const;
const BARRIOS = ["Barrio El Centro", "Barrio El Calvario", "Barrio Las Flores", "Colonia Nueva", "Barrio San José", "Barrio Los Ángeles", "Aldea El Sauce", "Aldea Los Planes", "Aldea La Peña", "Colonia Kennedy", "Barrio Concepción", "Aldea El Rosario"] as const;
const MUNICIPIOS = ["San Nicolás", "Santa Rita", "Corquín", "Cabañas", "Copán Ruinas", "La Entrada", "Florida", "Dulce Nombre"] as const;
const PARENTESCOS = ["Madre", "Hermano", "Esposa", "Tía", "Hermana", "Amigo", "Vecina", "Primo"] as const;
const PARA_QUE = [
  "Capital de trabajo para su pulpería",
  "Compra de mercadería para su venta",
  "Reparación de su vehículo de trabajo",
  "Insumos para su cosecha",
  "Gastos de escuela de sus hijos",
  "Mejoras en su vivienda",
  "Herramienta para su taller",
  "Surtir su tienda para las fiestas",
] as const;

const hoyMas = (fecha: string, dias: number) => new Date(Date.parse(`${fecha}T12:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10);
const dias = (desde: string, hasta: string) => Math.round((Date.parse(`${hasta}T12:00:00Z`) - Date.parse(`${desde}T12:00:00Z`)) / 86_400_000);

interface Persona {
  nombre: string;
  dni: string;
  telefono: string;
  direccion: string;
}

function personaNumero(prefijo: string, telefonoBase: number, n: number, azar: Azar): Persona {
  const nombre = `${elegir(NOMBRES, azar)} ${elegir(APELLIDOS, azar)} ${elegir(APELLIDOS, azar)}`;
  return {
    nombre,
    dni: `0000-${entre(1965, 2002, azar)}-${prefijo}${String(n).padStart(4, "0")}`,
    telefono: String(telefonoBase + n),
    direccion: `${elegir(BARRIOS, azar)}, ${elegir(MUNICIPIOS, azar)}, Copán`,
  };
}

// ------------------------------------------------------------------------------------------------
// Cola de sucesos con fecha: se ejecutan en orden de día, como pasaron «de verdad»
// ------------------------------------------------------------------------------------------------

interface Suceso {
  fecha: string;
  orden: number;
  correr: () => Promise<void>;
}

class Cola {
  private readonly items: Array<Suceso & { seq: number }> = [];
  private seq = 0;
  constructor(private readonly reloj: RelojDelEscenario, private readonly avisos: string[], private readonly limite: string) {}

  agregar(suceso: Suceso): void {
    if (suceso.fecha > this.limite) {
      return;
    }
    const nuevo = { ...suceso, seq: this.seq++ };
    let i = this.items.length;
    while (i > 0 && (this.items[i - 1]!.fecha > nuevo.fecha || (this.items[i - 1]!.fecha === nuevo.fecha && this.items[i - 1]!.orden > nuevo.orden))) {
      i -= 1;
    }
    this.items.splice(i, 0, nuevo);
  }

  async vaciar(): Promise<void> {
    while (this.items.length > 0) {
      const suceso = this.items.shift()!;
      this.reloj.date = suceso.fecha;
      try {
        await suceso.correr();
      } catch (error) {
        this.avisos.push(`${suceso.fecha}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
}

const ORDEN = { alta: 0, mora: 1, cobro: 2, contacto: 3, otro: 4 } as const;

// ------------------------------------------------------------------------------------------------
// Lo que hace cada negocio con un crédito ya creado: cobrarlo según el perfil del cliente
// ------------------------------------------------------------------------------------------------

interface Prestamo {
  borrowerId: string;
  loanId: string;
  perfil: Perfil;
  userId: string | null;
}

interface Entorno {
  services: Services;
  reloj: RelojDelEscenario;
  cola: Cola;
  azar: Azar;
  hoy: string;
  /** Quién registra los cobros de ese cliente (el cobrador de su cartera o el dueño). */
  quienCobra: (borrowerId: string) => RequestContext;
  dueno: RequestContext;
  /** Prefijo de los códigos de idempotencia (único por negocio). */
  etiqueta: string;
}

function elegirPerfil(azar: Azar): Perfil {
  const x = azar();
  if (x < 0.5) return "AL_DIA";
  if (x < 0.68) return "ATRASADO";
  if (x < 0.82) return "MORA";
  if (x < 0.9) return "PARCIAL";
  return "PRORROGA";
}

/** Programa los cobros (y, si no pagan, las llamadas de cobranza) de un crédito recién creado. */
async function programarCobros(entorno: Entorno, prestamo: Prestamo): Promise<{ ultimoCobro: string | null }> {
  const { services, cola, azar, hoy } = entorno;
  const detalle = await services.loanQueries.get(entorno.dueno, prestamo.loanId);
  const cuotas = detalle.installmentsDetail;
  const intervalo = cuotas.length > 1 ? Math.max(7, dias(cuotas[0]!.dueDate, cuotas[1]!.dueDate)) : 30;
  const retrasoMaximo = Math.max(1, Math.min(8, intervalo - 3));
  const corrida = prestamo.perfil === "PRORROGA" ? 7 : 0;
  const pagaHasta = prestamo.perfil === "MORA" ? entre(0, Math.max(0, Math.floor(cuotas.length / 2)), azar) : prestamo.perfil === "PARCIAL" ? 2 : cuotas.length;
  let ultimoCobro: string | null = null;
  let primeraSinPagar: { numero: number; vence: string } | null = null;

  if (prestamo.perfil === "PRORROGA" && cuotas.length >= 3) {
    const vence = cuotas[0]!.dueDate;
    cola.agregar({
      fecha: hoyMas(vence, 1),
      orden: ORDEN.otro,
      correr: async () => {
        await services.extendLoan.execute(entorno.dueno, { loanId: prestamo.loanId, fromInstallment: 2, days: 7, waiveLateFees: false, reason: "Pidió una semana más por gastos imprevistos del hogar; viene pagando a tiempo." });
      },
    });
  }

  for (const cuota of cuotas) {
    const numero = cuota.number;
    if (numero > pagaHasta) {
      primeraSinPagar = { numero, vence: cuota.dueDate };
      break;
    }
    const base = numero >= 2 ? hoyMas(cuota.dueDate, corrida) : cuota.dueDate;
    const fecha = prestamo.perfil === "ATRASADO" ? hoyMas(base, entre(1, retrasoMaximo, azar)) : base;
    const fraccion = prestamo.perfil === "PARCIAL" && numero === 2 ? 0.5 : 1;
    const metodo = azar() < 0.55 ? "CASH" : "TRANSFER";
    if (fecha > hoy) {
      break;
    }
    ultimoCobro = fecha;
    cola.agregar({
      fecha,
      orden: ORDEN.cobro,
      correr: async () => {
        const hoyDetalle = await services.loanQueries.get(entorno.dueno, prestamo.loanId);
        const fila = hoyDetalle.installmentsDetail.find((item) => item.number === numero);
        if (!fila || fila.outstandingCents <= 0) {
          return;
        }
        const monto = fraccion === 1 ? fila.outstandingCents : Math.round(fila.outstandingCents * fraccion);
        await services.registerPayment.execute(entorno.quienCobra(prestamo.borrowerId), {
          loanId: prestamo.loanId,
          amount: Money.fromCents(monto),
          method: metodo,
          reference: metodo === "TRANSFER" ? `TRF-${hoyDetalle.code.slice(-5)}-${numero}` : undefined,
          receivedOn: fecha,
          idempotencyKey: `${entorno.etiqueta}-${hoyDetalle.code}-${numero}`,
        });
      },
    });
  }

  // Quien dejó de pagar: llamadas, mensajes y promesas, como lo haría quien cobra.
  if (primeraSinPagar && (prestamo.perfil === "MORA" || prestamo.perfil === "PARCIAL")) {
    const { numero, vence } = primeraSinPagar;
    const guion: Array<{ en: number; medio: "CALL" | "WHATSAPP" | "VISIT"; resultado: "NO_ANSWER" | "SPOKE" | "PROMISED" | "REFUSED"; nota: string }> = [
      { en: 3, medio: "WHATSAPP", resultado: "NO_ANSWER", nota: `Se le escribió por la cuota ${numero}; no respondió.` },
      { en: 9, medio: "CALL", resultado: azar() < 0.6 ? "PROMISED" : "SPOKE", nota: "Dice que se atrasó por falta de ingresos este mes." },
      { en: 17, medio: "VISIT", resultado: azar() < 0.5 ? "PROMISED" : "REFUSED", nota: "Se le visitó en su casa." },
    ];
    for (const paso of guion) {
      const fecha = hoyMas(vence, paso.en);
      cola.agregar({
        fecha,
        orden: ORDEN.contacto,
        correr: async () => {
          const hoyDetalle = await services.loanQueries.get(entorno.dueno, prestamo.loanId);
          const fila = hoyDetalle.installmentsDetail.find((item) => item.number === numero);
          if (!fila || fila.outstandingCents <= 0) {
            return;
          }
          const promete = paso.resultado === "PROMISED";
          await services.logContact.execute(entorno.quienCobra(prestamo.borrowerId), {
            loanId: prestamo.loanId,
            channel: paso.medio,
            outcome: paso.resultado,
            note: paso.nota,
            promisedOn: promete ? hoyMas(fecha, 7) : undefined,
            promisedAmount: promete ? Money.fromCents(fila.outstandingCents) : undefined,
          });
        },
      });
    }
  }
  return { ultimoCobro };
}

// ------------------------------------------------------------------------------------------------
// Crédito Inteligente (prestamista)
// ------------------------------------------------------------------------------------------------

const MONTOS = ["1500", "2000", "2500", "3000", "4000", "5000", "6000", "8000", "10000", "12000", "15000", "20000"] as const;

function mora(azar: Azar): LateFeeConfig {
  const x = azar();
  if (x < 0.4) return { type: "PERCENT_PER_DAY", rateBp: 10 };
  if (x < 0.8) return { type: "PERCENT_OF_OVERDUE", rateBp: 500 };
  return { type: "NONE" };
}

export interface DatosDelPrestamista {
  organizationId: string;
  ownerId: string;
  /** Cobrador que ya existía (si lo hay). */
  collectorId?: string;
}

export async function cargarPrestamista(services: Services, reloj: RelojDelEscenario, datos: DatosDelPrestamista, hoy: string, avisos: string[], clientes = 120): Promise<Credencial[]> {
  const dueno: RequestContext = { organizationId: datos.organizationId, actorId: datos.ownerId };
  const azar = crearAzar(20261211);
  const credenciales: Credencial[] = [];
  const cola = new Cola(reloj, avisos, hoy);

  // Personal nuevo con contraseña conocida: otro cobrador (con su propia cartera) y una contadora.
  reloj.date = "2026-08-01";
  const cobradorNuevo = await services.createUser.execute({ organizationId: datos.organizationId, role: "COLLECTOR", fullName: "Marlon Escoto Lara", email: "cobrador.norte@credismart.app", password: CLAVE_DEL_PERSONAL });
  const contadora = await services.createUser.execute({ organizationId: datos.organizationId, role: "ACCOUNTANT", fullName: "Sandra Lagos Portillo", email: "contabilidad@credismart.app", password: CLAVE_DEL_PERSONAL });
  credenciales.push(
    { negocio: "Crédito Inteligente", quien: "Marlon Escoto (cobrador, zona norte)", entraCon: "cobrador.norte@credismart.app", contrasena: CLAVE_DEL_PERSONAL, nota: "Ve y cobra solo su cartera" },
    { negocio: "Crédito Inteligente", quien: "Sandra Lagos (contadora)", entraCon: "contabilidad@credismart.app", contrasena: CLAVE_DEL_PERSONAL, nota: "Solo lectura de contabilidad y reportes" },
  );
  void contadora;
  const carteras: Array<{ id: string } | null> = [datos.collectorId ? { id: datos.collectorId } : null, { id: cobradorNuevo.id }, null];
  const cobrador = (indice: number): RequestContext | null => (carteras[indice] ? { organizationId: datos.organizationId, actorId: carteras[indice]!.id } : null);

  // Capital: el negocio creció y el dueño puso más dinero para poder prestar.
  await services.recordCapitalMovement.execute(dueno, { type: "CONTRIBUTION", amount: Money.fromLempiras("1500000"), method: "TRANSFER", note: "Ampliación de capital (cuenta bancaria)" });
  await services.recordCapitalMovement.execute(dueno, { type: "CONTRIBUTION", amount: Money.fromLempiras("300000"), method: "CASH", note: "Ampliación de capital (efectivo)" });
  cola.agregar({ fecha: "2026-11-28", orden: ORDEN.otro, correr: async () => void (await services.recordCapitalMovement.execute(dueno, { type: "WITHDRAWAL", amount: Money.fromLempiras("60000"), method: "TRANSFER", note: "Retiro del propietario" })) });

  const carteraDe = new Map<string, number>();
  const registro: Prestamo[] = [];
  const entorno: Entorno = {
    services,
    reloj,
    cola,
    azar,
    hoy,
    dueno,
    etiqueta: "vol-ci",
    quienCobra: (borrowerId) => {
      const indice = carteraDe.get(borrowerId);
      return indice === undefined ? dueno : (cobrador(indice) ?? dueno);
    },
  };

  const abrirCredito = async (fecha: string, borrowerId: string, userId: string | null, repetir: boolean): Promise<void> => {
    const frecuencia: Frecuencia = elegir(["WEEKLY", "WEEKLY", "BIWEEKLY", "MONTHLY"] as const, azar);
    const cuotas = frecuencia === "WEEKLY" ? entre(4, 10, azar) : frecuencia === "BIWEEKLY" ? entre(3, 8, azar) : entre(3, 8, azar);
    const metodoInteres: Metodo = elegir(["FLAT", "FLAT", "DECLINING", "INTEREST_ONLY"] as const, azar);
    const perfil = repetir ? "AL_DIA" : elegirPerfil(azar);
    const prestamo = await services.approveLoan.execute(dueno, {
      borrowerId,
      terms: { principal: Money.fromLempiras(elegir(MONTOS, azar)), rateBp: elegir([300, 400, 500], azar), ratePeriod: "MONTHLY", paymentFrequency: frecuencia, installments: cuotas, interestMethod: metodoInteres, startDate: fecha },
      lateFee: mora(azar),
      graceDays: elegir([0, 2, 3], azar),
    });
    await services.disburseLoan.execute(dueno, { loanId: prestamo.id, method: azar() < 0.6 ? "CASH" : "TRANSFER" });
    const nuevo: Prestamo = { borrowerId, loanId: prestamo.id, perfil, userId };
    registro.push(nuevo);
    const { ultimoCobro } = await programarCobros(entorno, nuevo);
    // Quien pagó todo a tiempo y ya tiene historia, pide otro préstamo unos días después de terminar.
    if (!repetir && perfil === "AL_DIA" && ultimoCobro && azar() < 0.4) {
      const siguiente = hoyMas(ultimoCobro, 3);
      cola.agregar({ fecha: siguiente, orden: ORDEN.alta, correr: () => abrirCredito(siguiente, borrowerId, userId, true) });
    }
  };

  for (let i = 0; i < clientes; i += 1) {
    const fecha = hoyMas("2026-08-03", Math.floor((i / clientes) * 115) + entre(0, 2, azar));
    const persona = personaNumero("2", 97_200_000, i + 1, azar);
    const conAcceso = i % 4 === 0;
    const indiceCartera = i % 10 < 4 ? 0 : i % 10 < 8 ? 1 : 2;
    cola.agregar({
      fecha,
      orden: ORDEN.alta,
      correr: async () => {
        const cliente = await services.createBorrower.execute(dueno, { fullName: persona.nombre, nationalId: persona.dni, phone: persona.telefono, address: persona.direccion, privacyConsent: true });
        if (azar() < 0.5) {
          await services.borrowerReferences.add(dueno, { borrowerId: cliente.id, fullName: `${elegir(NOMBRES, azar)} ${elegir(APELLIDOS, azar)}`, phone: String(96_000_000 + entre(0, 999_999, azar)), relationship: elegir(PARENTESCOS, azar) });
        }
        if (indiceCartera < 2 && cobrador(indiceCartera)) {
          await services.assignPortfolio.execute(dueno, { borrowerIds: [cliente.id], collectorId: carteras[indiceCartera]!.id });
          carteraDe.set(cliente.id, indiceCartera);
        }
        let userId: string | null = null;
        if (conAcceso) {
          const cuenta = await services.createUser.execute({ organizationId: datos.organizationId, role: "CLIENT", fullName: persona.nombre, phone: persona.telefono, password: CLAVE_DE_CLIENTES, borrowerId: cliente.id });
          userId = cuenta.id;
          credenciales.push({ negocio: "Crédito Inteligente", quien: `${persona.nombre} (cliente)`, entraCon: persona.telefono, contrasena: CLAVE_DE_CLIENTES, nota: "Portal del cliente" });
        }
        await abrirCredito(fecha, cliente.id, userId, false);
      },
    });
  }

  // Cada lunes se calcula la mora de los atrasados, como haría el cálculo automático del sistema.
  for (let dia = "2026-08-10"; dia <= hoy; dia = hoyMas(dia, 7)) {
    cola.agregar({ fecha: dia, orden: ORDEN.mora, correr: async () => void (await services.accrueLateFees.execute(dueno)) });
  }
  cola.agregar({ fecha: hoy, orden: ORDEN.mora, correr: async () => void (await services.accrueLateFees.execute(dueno)) });

  await cola.vaciar();

  // ---- Lo que queda «vivo» hoy: avisos de pago por revisar, pedidos de clientes y constancias.
  reloj.date = hoyMas(hoy, -1);
  const conAcceso = registro.filter((item) => item.userId);
  let reportes = 0;
  for (const item of conAcceso) {
    if (reportes >= 9) break;
    try {
      const detalle = await services.loanQueries.get(dueno, item.loanId);
      const fila = detalle.installmentsDetail.find((cuota) => cuota.outstandingCents > 0);
      if (!fila || detalle.status === "PAID_OFF") continue;
      const ctx = { organizationId: datos.organizationId, actorId: item.userId! };
      const reporte = await services.reportPayment.execute(ctx, {
        borrowerId: item.borrowerId,
        loanId: item.loanId,
        amount: Money.fromCents(fila.outstandingCents),
        method: "TRANSFER",
        reference: `BAC-${entre(100000, 999999, azar)}`,
        paidOn: hoyMas(hoy, -1),
        note: "Hice la transferencia desde mi cuenta.",
      });
      reportes += 1;
      // Los primeros ya se revisaron: unos se aprobaron (con su recibo) y uno se rechazó con motivo. Los demás esperan al dueño.
      if (reportes <= 3) {
        reloj.date = hoy;
        await services.decidePaymentReport.execute(dueno, { reportId: reporte.id, decision: "APPROVE" });
      } else if (reportes === 4) {
        reloj.date = hoy;
        await services.decidePaymentReport.execute(dueno, { reportId: reporte.id, decision: "REJECT", note: "No encontramos la transferencia en el banco. Envía una foto del comprobante." });
      }
      reloj.date = hoyMas(hoy, -1);
    } catch (error) {
      avisos.push(`aviso de pago: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  // Pedidos de préstamo hechos desde el portal en los últimos días (clientes nuevos que todavía no tienen crédito).
  const pedidos = [
    { monto: "7000", cuotas: 6, frecuencia: "BIWEEKLY" as const, decision: null },
    { monto: "12000", cuotas: 8, frecuencia: "WEEKLY" as const, decision: null },
    { monto: "4500", cuotas: 4, frecuencia: "WEEKLY" as const, decision: null },
    { monto: "18000", cuotas: 6, frecuencia: "MONTHLY" as const, decision: null },
    { monto: "9000", cuotas: 6, frecuencia: "BIWEEKLY" as const, decision: null },
    { monto: "3000", cuotas: 4, frecuencia: "WEEKLY" as const, decision: null },
    { monto: "6000", cuotas: 6, frecuencia: "BIWEEKLY" as const, decision: "APPROVE" as const },
    { monto: "10000", cuotas: 8, frecuencia: "WEEKLY" as const, decision: "APPROVE" as const },
    { monto: "50000", cuotas: 12, frecuencia: "MONTHLY" as const, decision: "REJECT" as const },
    { monto: "35000", cuotas: 10, frecuencia: "MONTHLY" as const, decision: "REJECT" as const },
  ];
  for (const [indice, pedido] of pedidos.entries()) {
    try {
      const fecha = hoyMas(hoy, -(1 + (indice % 5)));
      reloj.date = fecha;
      const persona = personaNumero("5", 97_500_000, indice + 1, azar);
      const cliente = await services.createBorrower.execute(dueno, { fullName: persona.nombre, nationalId: persona.dni, phone: persona.telefono, address: persona.direccion, privacyConsent: true });
      const cuenta = await services.createUser.execute({ organizationId: datos.organizationId, role: "CLIENT", fullName: persona.nombre, phone: persona.telefono, password: CLAVE_DE_CLIENTES, borrowerId: cliente.id });
      const hecho = await services.loanRequests.request({ organizationId: datos.organizationId, actorId: cuenta.id }, { borrowerId: cliente.id, amount: Money.fromLempiras(pedido.monto), installments: pedido.cuotas, paymentFrequency: pedido.frecuencia, purpose: elegir(PARA_QUE, azar) });
      if (indice < 2) {
        credenciales.push({ negocio: "Crédito Inteligente", quien: `${persona.nombre} (cliente nuevo con un pedido por revisar)`, entraCon: persona.telefono, contrasena: CLAVE_DE_CLIENTES, nota: `Pidió L ${pedido.monto}` });
      }
      if (pedido.decision) {
        reloj.date = hoy;
        await services.loanRequests.decide(dueno, {
          id: hecho.id,
          decision: pedido.decision,
          note: pedido.decision === "REJECT" ? "Por ser cliente nuevo, el primer préstamo es de hasta L 10,000. Vuelve a pedir ese monto y lo revisamos." : "Aprobado. Puede pasar a firmar y recoger el dinero.",
        });
      }
    } catch (error) {
      avisos.push(`pedido: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  // Constancias de pagos para quienes ya pagaron todo.
  let constancias = 0;
  reloj.date = hoy;
  for (const item of registro) {
    if (constancias >= 4) break;
    try {
      const detalle = await services.loanQueries.get(dueno, item.loanId);
      if (detalle.outstandingCents === 0 && item.perfil === "AL_DIA") {
        await services.certificates.issue(dueno, item.borrowerId);
        constancias += 1;
      }
    } catch (error) {
      avisos.push(`constancia: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  reloj.date = hoy;
  return credenciales;
}

// ------------------------------------------------------------------------------------------------
// Comercial La Económica (casa comercial)
// ------------------------------------------------------------------------------------------------

const ARTICULOS_NUEVOS = [
  { name: "Cocina de 4 hornillas", sku: "COC-4", lempiras: "7500", costo: "5400" },
  { name: "Cama matrimonial con colchón", sku: "CAMA-M", lempiras: "9800", costo: "7000" },
  { name: "Ventilador de pedestal", sku: "VEN-P", lempiras: "1800", costo: "1100" },
  { name: "Licuadora de 10 velocidades", sku: "LIC-10", lempiras: "1500", costo: "900" },
  { name: "Computadora portátil", sku: "LAP-15", lempiras: "16500", costo: "12400" },
] as const;

export async function cargarCasaComercial(services: Services, reloj: RelojDelEscenario, datos: { organizationId: string; ownerId: string; slug: string }, hoy: string, avisos: string[], ventas = 45): Promise<Credencial[]> {
  const dueno: RequestContext = { organizationId: datos.organizationId, actorId: datos.ownerId };
  const azar = crearAzar(20261212);
  const credenciales: Credencial[] = [];
  const cola = new Cola(reloj, avisos, hoy);

  reloj.date = "2026-08-20";
  for (const item of ARTICULOS_NUEVOS) {
    await services.productCatalog.create(dueno, { name: item.name, sku: item.sku, priceCents: Money.fromLempiras(item.lempiras).toCents(), costCents: Money.fromLempiras(item.costo).toCents(), trackStock: true });
  }
  // Los artículos que ya tenía el negocio (de una carga anterior) no llevaban existencias ni costo: se les activa.
  const COSTOS: Record<string, string> = { "REF-14": "13000", "LAV-18": "9000", "TV-50": "10200", "MOTO-125": "36000" };
  for (const producto of await services.productCatalog.list(dueno)) {
    if (!producto.trackStock) {
      const costo = producto.sku ? COSTOS[producto.sku] : undefined;
      await services.productCatalog.update(dueno, producto.id, { trackStock: true, ...(costo && producto.costCents === null ? { costCents: Money.fromLempiras(costo).toCents() } : {}) });
    }
  }
  reloj.date = "2026-08-25";
  for (const producto of await services.productCatalog.list(dueno)) {
    await services.stockKeeper.record(dueno, producto.id, { kind: "RECEIPT", units: 14, note: "Compra a proveedor (llegó mercadería)" });
  }
  const productos = (await services.productCatalog.list(dueno)).filter((item) => item.trackStock);

  const entorno: Entorno = { services, reloj, cola, azar, hoy, dueno, etiqueta: "vol-co", quienCobra: () => dueno };

  for (let i = 0; i < ventas; i += 1) {
    const pendiente = i >= ventas - 5;
    const fecha = pendiente ? hoyMas(hoy, -(1 + (i % 4))) : hoyMas("2026-09-01", Math.floor((i / (ventas - 5)) * 90) + entre(0, 2, azar));
    const persona = personaNumero("3", 96_300_000, i + 1, azar);
    const conAcceso = i % 5 === 0;
    cola.agregar({
      fecha,
      orden: ORDEN.alta,
      correr: async () => {
        const cliente = await services.createBorrower.execute(dueno, { fullName: persona.nombre, nationalId: persona.dni, phone: persona.telefono, address: persona.direccion, privacyConsent: true });
        let userId: string | null = null;
        if (conAcceso) {
          const cuenta = await services.createUser.execute({ organizationId: datos.organizationId, role: "CLIENT", fullName: persona.nombre, phone: persona.telefono, password: CLAVE_DE_CLIENTES, borrowerId: cliente.id });
          userId = cuenta.id;
          if (credenciales.length < 6) {
            credenciales.push({ negocio: "Comercial La Económica", quien: `${persona.nombre} (cliente)`, entraCon: `${persona.telefono} en /login?negocio=${datos.slug}`, contrasena: CLAVE_DE_CLIENTES, nota: "Portal del cliente (compras a plazos)" });
          }
        }
        const producto = productos[i % productos.length]!;
        const frecuencia: Frecuencia = elegir(["WEEKLY", "BIWEEKLY", "BIWEEKLY", "MONTHLY"] as const, azar);
        const cuotas = frecuencia === "WEEKLY" ? entre(6, 12, azar) : frecuencia === "BIWEEKLY" ? entre(4, 10, azar) : entre(3, 8, azar);
        const venta = await services.createInstallmentSale.execute(dueno, {
          productId: producto.id,
          borrowerId: cliente.id,
          downPaymentCents: Math.round((producto.priceCents * entre(10, 25, azar)) / 100),
          rateBp: azar() < 0.5 ? 0 : elegir([150, 200, 250], azar),
          ratePeriod: "MONTHLY",
          paymentFrequency: frecuencia,
          installments: cuotas,
          interestMethod: "FLAT",
          startDate: fecha,
          lateFee: { type: "NONE" },
          graceDays: 2,
        });
        if (pendiente) {
          return;
        }
        await services.deliverSale.execute(dueno, venta.id, { downPaymentMethod: azar() < 0.5 ? "CASH" : "TRANSFER" });
        const perfil = elegirPerfil(azar);
        await programarCobros(entorno, { borrowerId: cliente.id, loanId: venta.id, perfil, userId });
      },
    });
  }
  await cola.vaciar();

  // Un artículo agotado: el conteo físico de bodega deja en cero lo que se puede vender de la motocicleta.
  reloj.date = hoy;
  try {
    const moto = (await services.productCatalog.list(dueno)).find((item) => item.sku === "MOTO-125");
    if (moto && moto.availableUnits && moto.availableUnits > 0) {
      await services.stockKeeper.record(dueno, moto.id, { kind: "ADJUSTMENT", units: -moto.availableUnits, note: "Conteo físico de bodega: el resto se vendió de contado en la tienda" });
    }
  } catch (error) {
    avisos.push(`agotado: ${error instanceof Error ? error.message : String(error)}`);
  }
  return credenciales;
}

// ------------------------------------------------------------------------------------------------
// Cooperativa Empleados Copán (empresa con planilla)
// ------------------------------------------------------------------------------------------------

export async function cargarCooperativa(services: Services, reloj: RelojDelEscenario, datos: { organizationId: string; ownerId: string }, hoy: string, avisos: string[], colaboradores = 28): Promise<void> {
  const dueno: RequestContext = { organizationId: datos.organizationId, actorId: datos.ownerId };
  const azar = crearAzar(20261213);
  reloj.date = "2026-08-25";
  await services.recordCapitalMovement.execute(dueno, { type: "CONTRIBUTION", amount: Money.fromLempiras("1200000"), method: "TRANSFER", note: "Fondo de crédito de la cooperativa" });

  for (let i = 0; i < colaboradores; i += 1) {
    try {
      const fecha = hoyMas("2026-09-01", Math.floor((i / colaboradores) * 28));
      reloj.date = fecha;
      const persona = personaNumero("4", 95_400_000, i + 1, azar);
      const cliente = await services.createBorrower.execute(dueno, { fullName: persona.nombre, nationalId: persona.dni, phone: persona.telefono, address: persona.direccion, privacyConsent: true, employeeCode: `EMP-${String(210 + i).padStart(4, "0")}` });
      const prestamo = await services.approveLoan.execute(dueno, {
        borrowerId: cliente.id,
        terms: { principal: Money.fromLempiras(elegir(["3000", "5000", "6000", "8000", "10000", "12000", "15000", "20000"] as const, azar)), rateBp: 200, ratePeriod: "MONTHLY", paymentFrequency: "BIWEEKLY", installments: elegir([6, 8, 10, 12], azar), interestMethod: "FLAT", startDate: fecha },
        lateFee: { type: "NONE" },
        graceDays: 0,
      });
      await services.disburseLoan.execute(dueno, { loanId: prestamo.id, method: "TRANSFER" });
    } catch (error) {
      avisos.push(`colaborador ${i + 1}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  // Las planillas de las quincenas pasadas ya se aplicaron; la de hoy queda por aplicar en vivo.
  for (const dia of ["2026-09-30", "2026-10-15", "2026-10-31", "2026-11-15"]) {
    if (dia > hoy) continue;
    try {
      reloj.date = dia;
      await services.applyPayroll.execute(dueno, dia);
    } catch (error) {
      avisos.push(`planilla ${dia}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  reloj.date = hoy;
}

// ------------------------------------------------------------------------------------------------
// Plataforma: planes y facturas de la suscripción mes a mes
// ------------------------------------------------------------------------------------------------

export async function cargarFacturacion(
  services: Services,
  reloj: RelojDelEscenario,
  admin: RequestContext,
  negocios: Array<{ organizationId: string; plan: "BASICO" | "PROFESIONAL" | "EMPRESARIAL" | "PRUEBA"; porModulos?: boolean; desdeMes?: string }>,
  hoy: string,
  avisos: string[],
): Promise<void> {
  reloj.date = "2026-08-31";
  for (const negocio of negocios) {
    await services.setLenderPlan.execute(admin, negocio.organizationId, negocio.plan);
  }
  const meses = ["2026-09", "2026-10", "2026-11", "2026-12"].filter((mes) => `${mes}-01` <= hoy);
  for (const mes of meses) {
    reloj.date = `${mes}-01`;
    for (const negocio of negocios) {
      if (negocio.porModulos && negocio.desdeMes === mes) {
        await services.businessProfiles.setBillingModel(admin, negocio.organizationId, "MODULES");
      }
    }
    await services.billingAdmin.generate(admin, mes);
    const { invoices } = await services.billingAdmin.list({ status: "PENDING" }, 100, 0);
    for (const factura of invoices.filter((item) => item.period === mes)) {
      // Septiembre y octubre se pagaron por transferencia; en noviembre queda una vencida y en diciembre todo está pendiente.
      const pagada = mes === "2026-09" || mes === "2026-10" || (mes === "2026-11" && factura.organizationId !== negocios[negocios.length - 1]!.organizationId);
      if (!pagada) continue;
      try {
        reloj.date = hoyMas(`${mes}-01`, 3 + (factura.amountCents % 5));
        await services.billingAdmin.pay(admin, factura.id, { paidOn: reloj.date, method: "TRANSFER", reference: `PAGO-${mes}-${factura.id.slice(0, 6)}` });
      } catch (error) {
        avisos.push(`factura ${mes}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }
  reloj.date = hoy;
}

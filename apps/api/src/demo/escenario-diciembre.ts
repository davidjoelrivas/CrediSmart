import { Money, type LateFeeConfig } from "@app/domain";
import type { Services } from "../http/services";
import type { Clock, RequestContext } from "../shared/application/ports";

/** Reloj que se mueve a mano: permite contar la historia día por día (octubre y noviembre) con sus fechas reales. */
export class RelojDelEscenario implements Clock {
  constructor(public date: string) {}
  today(): string {
    return this.date;
  }
}

/** Día hasta el que cuenta el escenario: el corte es el 1 de diciembre de 2026. */
export const CORTE_DEL_ESCENARIO = "2026-12-01";

/** Verde azulado de la identidad de CrediSmart; solo se usa si el negocio todavía no eligió su color. */
const COLOR_DE_MARCA_DE_EJEMPLO = "#1c4a7e";

export interface ClienteDelEscenario {
  nombre: string;
  /** Con qué entra al portal. */
  acceso: string;
  contrasenaProvisional: string;
  /** Qué pasó con su préstamo, en una frase. */
  situacion: string;
}

export interface ResumenDelEscenario {
  clientes: ClienteDelEscenario[];
  capitalCents: number;
  cajaCents: number;
  disponibleCents: number;
  prestamosActivos: number;
  prestamosPagados: number;
  prestamosEnMora: number;
  /** Cuántos clientes quedaron en la cartera del cobrador (los demás quedan sin cobrador, para que el dueño los asigne). */
  clientesDelCobrador: number;
  /** Códigos de las constancias de pagos emitidas (Luis Enrique, que pagó todo, y Carlos Alberto, que va al día). */
  constancias: string[];
  /** Una clave de API de ejemplo (solo lectura). Se muestra SOLO ahora; después ya no se puede ver. */
  claveDeApi: string;
  /** Color de la marca del negocio: el que ya tenía, o uno de ejemplo si no tenía. */
  colorDeMarca: string;
}

interface Persona {
  nombre: string;
  dni: string;
  telefono: string;
  direccion: string;
  referencias?: Array<{ nombre: string; telefono: string; parentesco: string }>;
}

/**
 * Diez clientes ficticios con una historia coherente, como si un prestamista ya estuviera trabajando con el sistema:
 * capital de L 500,000 desde el 1 de octubre y, hasta el 1 de diciembre, pedidos del cliente, aprobaciones,
 * entregas, cobros a tiempo, cobros con algo de atraso, mora, promesas de pago, un aviso de pago por revisar, una
 * prórroga, un préstamo ya pagado por completo, uno aprobado que aún no se entrega, un pedido por revisar y uno rechazado.
 *
 * Todo pasa por los mismos casos de uso que usa el sistema de verdad (no se escribe nada directo en la base), así que
 * los recibos, la contabilidad y la bitácora salen coherentes. Los documentos y teléfonos son inventados.
 */
export async function cargarEscenarioDeDiciembre(
  services: Services,
  clock: RelojDelEscenario,
  ids: { organizationId: string; ownerId: string; collectorId?: string },
): Promise<ResumenDelEscenario> {
  const dueno: RequestContext = { organizationId: ids.organizationId, actorId: ids.ownerId };
  const cobrador: RequestContext = { organizationId: ids.organizationId, actorId: ids.collectorId ?? ids.ownerId };
  const clientes: ClienteDelEscenario[] = [];
  const borrowerIds: string[] = [];

  /** Ejecuta algo «ese día»: el reloj del sistema marca esa fecha mientras dura. */
  const el = async <T>(fecha: string, trabajo: () => Promise<T>): Promise<T> => {
    clock.date = fecha;
    return trabajo();
  };

  const darDeAlta = (fecha: string, persona: Persona) =>
    el(fecha, async () => {
      const borrower = await services.createBorrower.execute(dueno, {
        fullName: persona.nombre,
        nationalId: persona.dni,
        phone: persona.telefono,
        address: persona.direccion,
        privacyConsent: true,
      });
      const acceso = await services.createPortalAccess.execute(dueno, borrower.id);
      for (const referencia of persona.referencias ?? []) {
        await services.borrowerReferences.add(dueno, { borrowerId: borrower.id, fullName: referencia.nombre, phone: referencia.telefono, relationship: referencia.parentesco });
      }
      return { borrowerId: borrower.id, ctx: { organizationId: ids.organizationId, actorId: acceso.user.id } as RequestContext, acceso: acceso.login, contrasena: acceso.temporaryPassword };
    });

  const pedir = (fecha: string, cliente: Awaited<ReturnType<typeof darDeAlta>>, pedido: { monto: string; cuotas: number; frecuencia: "WEEKLY" | "BIWEEKLY" | "MONTHLY"; para: string }) =>
    el(fecha, () => services.loanRequests.request(cliente.ctx, { borrowerId: cliente.borrowerId, amount: Money.fromLempiras(pedido.monto), installments: pedido.cuotas, paymentFrequency: pedido.frecuencia, purpose: pedido.para }));

  const decidir = (fecha: string, id: string, decision: "APPROVE" | "REJECT", nota?: string) => el(fecha, () => services.loanRequests.decide(dueno, { id, decision, note: nota }));

  const crearPrestamo = (
    fecha: string,
    cliente: Awaited<ReturnType<typeof darDeAlta>>,
    prestamo: { monto: string; tasaBp: number; frecuencia: "WEEKLY" | "BIWEEKLY" | "MONTHLY"; cuotas: number; metodo: "FLAT" | "DECLINING" | "INTEREST_ONLY"; mora: LateFeeConfig; gracia: number },
  ) =>
    el(fecha, () =>
      services.approveLoan.execute(dueno, {
        borrowerId: cliente.borrowerId,
        terms: { principal: Money.fromLempiras(prestamo.monto), rateBp: prestamo.tasaBp, ratePeriod: "MONTHLY", paymentFrequency: prestamo.frecuencia, installments: prestamo.cuotas, interestMethod: prestamo.metodo, startDate: fecha },
        lateFee: prestamo.mora,
        graceDays: prestamo.gracia,
      }),
    );

  const entregar = (fecha: string, loanId: string, metodo: "CASH" | "TRANSFER") => el(fecha, () => services.disburseLoan.execute(dueno, { loanId, method: metodo }));

  /** Cobra la cuota completa (lo que se debe de esa cuota ese día), como lo haría el cobrador. */
  const cobrar = (fecha: string, loanId: string, cuota: number, metodo: "CASH" | "TRANSFER", referencia?: string) =>
    el(fecha, async () => {
      const detalle = await services.loanQueries.get(cobrador, loanId);
      const fila = detalle.installmentsDetail.find((item) => item.number === cuota);
      if (!fila || fila.outstandingCents <= 0) {
        throw new Error(`La cuota ${cuota} de ${detalle.code} no tiene nada por cobrar el ${fecha}`);
      }
      await services.registerPayment.execute(cobrador, {
        loanId,
        amount: Money.fromCents(fila.outstandingCents),
        method: metodo,
        reference: referencia,
        receivedOn: fecha,
        idempotencyKey: `escenario-${detalle.code}-cuota-${cuota}`,
      });
    });

  const contactar = (fecha: string, loanId: string, contacto: { medio: "CALL" | "WHATSAPP" | "VISIT" | "OTHER"; resultado: "NO_ANSWER" | "SPOKE" | "PROMISED" | "REFUSED"; nota: string; prometioPara?: string; prometioMonto?: string }) =>
    el(fecha, () =>
      services.logContact.execute(cobrador, {
        loanId,
        channel: contacto.medio,
        outcome: contacto.resultado,
        note: contacto.nota,
        promisedOn: contacto.prometioPara,
        promisedAmount: contacto.prometioMonto ? Money.fromLempiras(contacto.prometioMonto) : undefined,
      }),
    );

  const mora = (porDiaBp: number): LateFeeConfig => ({ type: "PERCENT_PER_DAY", rateBp: porDiaBp });
  const moraSobreAtraso = (bp: number): LateFeeConfig => ({ type: "PERCENT_OF_OVERDUE", rateBp: bp });
  const anotar = (persona: Persona, c: Awaited<ReturnType<typeof darDeAlta>>, situacion: string) => {
    borrowerIds.push(c.borrowerId);
    clientes.push({ nombre: persona.nombre, acceso: c.acceso, contrasenaProvisional: c.contrasena, situacion });
  };

  // ---------------------------------------------------------------------------------------------
  // 1 de octubre: el dueño aporta el capital con el que va a prestar.
  // ---------------------------------------------------------------------------------------------
  await el("2026-10-01", async () => {
    await services.recordCapitalMovement.execute(dueno, { type: "CONTRIBUTION", amount: Money.fromLempiras("350000"), method: "TRANSFER", note: "Capital inicial del negocio (cuenta bancaria)" });
    await services.recordCapitalMovement.execute(dueno, { type: "CONTRIBUTION", amount: Money.fromLempiras("150000"), method: "CASH", note: "Capital inicial del negocio (efectivo)" });
  });

  // ---------------------------------------------------------------------------------------------
  // 1) Luis Enrique: préstamo corto, ya pagado por completo.
  // ---------------------------------------------------------------------------------------------
  const luis: Persona = { nombre: "Luis Enrique Ordóñez Pineda", dni: "0000-1988-00101", telefono: "99000101", direccion: "Barrio El Calvario, San Nicolás, Copán", referencias: [{ nombre: "Marta Pineda", telefono: "99000201", parentesco: "Madre" }] };
  const cLuis = await darDeAlta("2026-10-10", luis);
  const pLuis = await pedir("2026-10-10", cLuis, { monto: "2500", cuotas: 4, frecuencia: "WEEKLY", para: "Compra de mercadería para su venta de ropa" });
  await decidir("2026-10-11", pLuis.id, "APPROVE", "Adelante, es un monto pequeño y ya lo conocemos.");
  const lLuis = await crearPrestamo("2026-10-12", cLuis, { monto: "2500", tasaBp: 500, frecuencia: "WEEKLY", cuotas: 4, metodo: "FLAT", mora: mora(10), gracia: 3 });
  await entregar("2026-10-12", lLuis.id, "CASH");
  for (const [cuota, fecha] of [[1, "2026-10-19"], [2, "2026-10-26"], [3, "2026-11-02"], [4, "2026-11-09"]] as const) {
    await cobrar(fecha, lLuis.id, cuota, "CASH");
  }
  anotar(luis, cLuis, "Pagó su préstamo completo, siempre a tiempo.");

  // ---------------------------------------------------------------------------------------------
  // 2) Pedro Antonio: dejó de pagar; hay mora, llamadas y una promesa incumplida.
  // ---------------------------------------------------------------------------------------------
  const pedro: Persona = { nombre: "Pedro Antonio Zelaya Maldonado", dni: "0000-1979-00102", telefono: "99000102", direccion: "Aldea Los Planes, Santa Rita, Copán", referencias: [{ nombre: "Julio Zelaya", telefono: "99000202", parentesco: "Hermano" }] };
  const cPedro = await darDeAlta("2026-10-26", pedro);
  const pPedro = await pedir("2026-10-26", cPedro, { monto: "6000", cuotas: 6, frecuencia: "WEEKLY", para: "Insumos para su taller de carpintería" });
  await decidir("2026-10-27", pPedro.id, "APPROVE");
  const lPedro = await crearPrestamo("2026-10-28", cPedro, { monto: "6000", tasaBp: 500, frecuencia: "WEEKLY", cuotas: 6, metodo: "FLAT", mora: mora(10), gracia: 2 });
  await entregar("2026-10-28", lPedro.id, "CASH");
  await cobrar("2026-11-04", lPedro.id, 1, "CASH");
  await cobrar("2026-11-11", lPedro.id, 2, "CASH");
  await contactar("2026-11-20", lPedro.id, { medio: "WHATSAPP", resultado: "NO_ANSWER", nota: "Se le escribió por la cuota del 18 de noviembre; no respondió." });
  await contactar("2026-11-24", lPedro.id, { medio: "CALL", resultado: "PROMISED", nota: "Dice que se atrasó porque le pagaron tarde un trabajo.", prometioPara: "2026-11-28", prometioMonto: "1300" });
  await contactar("2026-12-01", lPedro.id, { medio: "VISIT", resultado: "PROMISED", nota: "Se le visitó en el taller. Pidió unos días más; no pagó lo prometido el 28.", prometioPara: "2026-12-04", prometioMonto: "2600" });
  anotar(pedro, cPedro, "Atrasado: debe 2 cuotas (la del 18 y la del 25 de noviembre). Tiene mora y una promesa de pago incumplida.");

  // ---------------------------------------------------------------------------------------------
  // 3) Gloria Isabel: cuota mensual vencida; avisó un pago que está por revisar.
  // ---------------------------------------------------------------------------------------------
  const gloria: Persona = { nombre: "Gloria Isabel Sandoval Flores", dni: "0000-1984-00103", telefono: "99000103", direccion: "Barrio Las Flores, Corquín, Copán", referencias: [{ nombre: "Rosa Flores", telefono: "99000203", parentesco: "Tía" }, { nombre: "Anaí Sandoval", telefono: "99000303", parentesco: "Hija" }] };
  const cGloria = await darDeAlta("2026-10-18", gloria);
  const pGloria = await pedir("2026-10-18", cGloria, { monto: "12000", cuotas: 4, frecuencia: "MONTHLY", para: "Capital de trabajo para su tienda de abarrotes" });
  await decidir("2026-10-19", pGloria.id, "APPROVE");
  const lGloria = await crearPrestamo("2026-10-20", cGloria, { monto: "12000", tasaBp: 400, frecuencia: "MONTHLY", cuotas: 4, metodo: "DECLINING", mora: moraSobreAtraso(500), gracia: 3 });
  await entregar("2026-10-20", lGloria.id, "TRANSFER");
  await contactar("2026-11-24", lGloria.id, { medio: "CALL", resultado: "SPOKE", nota: "Dice que se atrasó por las pocas ventas de noviembre. Va a hacer una transferencia." });
  const cuotaGloria = (await el("2026-11-30", () => services.loanQueries.get(cobrador, lGloria.id))).installmentsDetail[0]!;
  await el("2026-11-30", () =>
    services.reportPayment.execute(cGloria.ctx, { borrowerId: cGloria.borrowerId, loanId: lGloria.id, amount: Money.fromCents(cuotaGloria.outstandingCents), method: "TRANSFER", reference: "BAC-774120", paidOn: "2026-11-30", note: "Transferencia desde mi cuenta de BAC." }),
  );
  anotar(gloria, cGloria, "Cuota vencida el 20 de noviembre. Avisó una transferencia el 30 de noviembre que está por revisar.");

  // ---------------------------------------------------------------------------------------------
  // 4) Carlos Alberto: va muy bien, pagos semanales a tiempo.
  // ---------------------------------------------------------------------------------------------
  const carlos: Persona = { nombre: "Carlos Alberto Reyes Mejía", dni: "0000-1990-00104", telefono: "99000104", direccion: "Colonia Nueva, San Nicolás, Copán", referencias: [{ nombre: "Dina Mejía", telefono: "99000204", parentesco: "Madre" }] };
  const cCarlos = await darDeAlta("2026-11-03", carlos);
  const pCarlos = await pedir("2026-11-03", cCarlos, { monto: "5000", cuotas: 8, frecuencia: "WEEKLY", para: "Compra de herramienta para su negocio de reparaciones" });
  await decidir("2026-11-03", pCarlos.id, "APPROVE");
  const lCarlos = await crearPrestamo("2026-11-04", cCarlos, { monto: "5000", tasaBp: 400, frecuencia: "WEEKLY", cuotas: 8, metodo: "DECLINING", mora: mora(10), gracia: 2 });
  await entregar("2026-11-04", lCarlos.id, "TRANSFER");
  for (const [cuota, fecha] of [[1, "2026-11-11"], [2, "2026-11-18"], [3, "2026-11-25"]] as const) {
    await cobrar(fecha, lCarlos.id, cuota, "TRANSFER", `TRF-C${cuota}`);
  }
  anotar(carlos, cCarlos, "Al día: lleva 3 cuotas pagadas a tiempo. Próxima cuota el 2 de diciembre.");

  // ---------------------------------------------------------------------------------------------
  // 5) Ana Patricia: préstamo mayor, aún no vence su primera cuota.
  // ---------------------------------------------------------------------------------------------
  const ana: Persona = { nombre: "Ana Patricia Mejía Cárcamo", dni: "0000-1982-00105", telefono: "99000105", direccion: "Barrio El Centro, San Nicolás, Copán", referencias: [{ nombre: "Reina Cárcamo", telefono: "99000205", parentesco: "Madre" }, { nombre: "Óscar Mejía", telefono: "99000305", parentesco: "Hermano" }] };
  const cAna = await darDeAlta("2026-11-01", ana);
  const pAna = await pedir("2026-11-01", cAna, { monto: "20000", cuotas: 6, frecuencia: "MONTHLY", para: "Ampliar su negocio de venta de granos básicos" });
  await decidir("2026-11-02", pAna.id, "APPROVE", "Aprobado; solo pagará interés cada mes y el capital al final.");
  const lAna = await crearPrestamo("2026-11-02", cAna, { monto: "20000", tasaBp: 300, frecuencia: "MONTHLY", cuotas: 6, metodo: "INTEREST_ONLY", mora: moraSobreAtraso(500), gracia: 3 });
  await entregar("2026-11-02", lAna.id, "CASH");
  anotar(ana, cAna, "Al día: su primera cuota vence el 2 de diciembre. Paga solo interés cada mes.");

  // ---------------------------------------------------------------------------------------------
  // 6) José Ramón: pagó la primera y pidió una prórroga de la segunda.
  // ---------------------------------------------------------------------------------------------
  const jose: Persona = { nombre: "José Ramón Aguilar Santos", dni: "0000-1976-00106", telefono: "99000106", direccion: "Aldea El Sauce, Cabañas, Copán", referencias: [{ nombre: "Lidia Santos", telefono: "99000206", parentesco: "Esposa" }] };
  const cJose = await darDeAlta("2026-11-06", jose);
  const pJose = await pedir("2026-11-06", cJose, { monto: "10000", cuotas: 4, frecuencia: "BIWEEKLY", para: "Compra de fertilizante para su cosecha" });
  await decidir("2026-11-07", pJose.id, "APPROVE");
  const lJose = await crearPrestamo("2026-11-09", cJose, { monto: "10000", tasaBp: 500, frecuencia: "BIWEEKLY", cuotas: 4, metodo: "FLAT", mora: mora(10), gracia: 3 });
  await entregar("2026-11-09", lJose.id, "TRANSFER");
  await cobrar("2026-11-23", lJose.id, 1, "TRANSFER", "TRF-J1");
  await el("2026-12-01", () => services.extendLoan.execute(dueno, { loanId: lJose.id, fromInstallment: 2, days: 7, waiveLateFees: false, reason: "Pidió una semana más por gastos de la escuela de sus hijos; ha pagado a tiempo." }));
  anotar(jose, cJose, "Al día. Pidió una prórroga de 7 días para su segunda cuota y se le dio.");

  // ---------------------------------------------------------------------------------------------
  // 7) Marvin Josué: se atrasó un par de días, pero está al día y pagó hoy.
  // ---------------------------------------------------------------------------------------------
  const marvin: Persona = { nombre: "Marvin Josué Villalta Ramos", dni: "0000-1993-00107", telefono: "99000107", direccion: "Barrio San José, San Nicolás, Copán" };
  const cMarvin = await darDeAlta("2026-11-09", marvin);
  const pMarvin = await pedir("2026-11-09", cMarvin, { monto: "4000", cuotas: 4, frecuencia: "WEEKLY", para: "Reparar su moto, que usa para repartir pedidos" });
  await decidir("2026-11-09", pMarvin.id, "APPROVE");
  const lMarvin = await crearPrestamo("2026-11-10", cMarvin, { monto: "4000", tasaBp: 500, frecuencia: "WEEKLY", cuotas: 4, metodo: "FLAT", mora: mora(10), gracia: 3 });
  await entregar("2026-11-10", lMarvin.id, "CASH");
  await cobrar("2026-11-17", lMarvin.id, 1, "CASH");
  await cobrar("2026-11-26", lMarvin.id, 2, "CASH");
  await cobrar("2026-12-01", lMarvin.id, 3, "CASH");
  anotar(marvin, cMarvin, "Al día. Pagó la segunda cuota con 2 días de atraso (dentro de la gracia) y la tercera hoy, 1 de diciembre.");

  // ---------------------------------------------------------------------------------------------
  // 8) Rosa Elena: aprobada, todavía no ha pasado a recoger el dinero.
  // ---------------------------------------------------------------------------------------------
  const rosa: Persona = { nombre: "Rosa Elena Castellanos Bonilla", dni: "0000-1987-00108", telefono: "99000108", direccion: "Barrio Los Ángeles, Santa Rita, Copán", referencias: [{ nombre: "Karla Bonilla", telefono: "99000208", parentesco: "Hermana" }] };
  const cRosa = await darDeAlta("2026-11-29", rosa);
  const pRosa = await pedir("2026-11-29", cRosa, { monto: "8000", cuotas: 6, frecuencia: "BIWEEKLY", para: "Surtir su pulpería para las fiestas de fin de año" });
  await decidir("2026-11-30", pRosa.id, "APPROVE", "Aprobado. Puede pasar a firmar y recoger el dinero.");
  await crearPrestamo("2026-12-01", cRosa, { monto: "8000", tasaBp: 400, frecuencia: "BIWEEKLY", cuotas: 6, metodo: "DECLINING", mora: moraSobreAtraso(500), gracia: 3 });
  anotar(rosa, cRosa, "Aprobada; el préstamo está pendiente de firma y de entregarle el dinero.");

  // ---------------------------------------------------------------------------------------------
  // 9) Daniela Suyapa: acaba de hacer su pedido y espera respuesta.
  // ---------------------------------------------------------------------------------------------
  const daniela: Persona = { nombre: "Daniela Suyapa Cruz Navarro", dni: "0000-1995-00109", telefono: "99000109", direccion: "Barrio El Centro, Corquín, Copán" };
  const cDaniela = await darDeAlta("2026-12-01", daniela);
  await pedir("2026-12-01", cDaniela, { monto: "7500", cuotas: 6, frecuencia: "BIWEEKLY", para: "Capital de trabajo para su pulpería" });
  anotar(daniela, cDaniela, "Pedido nuevo del 1 de diciembre, por revisar.");

  // ---------------------------------------------------------------------------------------------
  // 10) Wilmer Antonio: pidió más de lo que se presta a un cliente nuevo; se le rechazó con explicación.
  // ---------------------------------------------------------------------------------------------
  const wilmer: Persona = { nombre: "Wilmer Antonio Ponce Ordóñez", dni: "0000-1991-00110", telefono: "99000110", direccion: "Aldea La Peña, San Nicolás, Copán" };
  const cWilmer = await darDeAlta("2026-11-25", wilmer);
  const pWilmer = await pedir("2026-11-25", cWilmer, { monto: "30000", cuotas: 12, frecuencia: "MONTHLY", para: "Comprar una camioneta usada" });
  await decidir("2026-11-26", pWilmer.id, "REJECT", "Por ser cliente nuevo, el primer préstamo es de hasta L 10,000. Vuelve a pedir ese monto y lo revisamos.");
  anotar(wilmer, cWilmer, "Su pedido de L 30,000 se rechazó con explicación: el primer préstamo es de hasta L 10,000.");

  // ---------------------------------------------------------------------------------------------
  // Cierre del día 1 de diciembre: se calcula la mora de los atrasados.
  // ---------------------------------------------------------------------------------------------
  await el(CORTE_DEL_ESCENARIO, () => services.accrueLateFees.execute(dueno));
  const tablero = await el(CORTE_DEL_ESCENARIO, () => services.getDashboard.execute(dueno));
  const capacidad = await services.loanQueries.capacity(dueno);

  // La cartera del cobrador: los seis primeros clientes. Los otros cuatro quedan sin cobrador, a la vista del dueño, para mostrar cómo se asignan.
  const carteraDelCobrador = ids.collectorId ? borrowerIds.slice(0, 6) : [];
  if (ids.collectorId) {
    await services.assignPortfolio.execute(dueno, { borrowerIds: carteraDelCobrador, collectorId: ids.collectorId });
  }

  // Lo que se construyó después: la constancia de pagos que controla el cliente, la marca del negocio y una clave de API de solo lectura.
  const constancias = [];
  for (const indice of [0, 3]) {
    constancias.push((await el(CORTE_DEL_ESCENARIO, () => services.certificates.issue(dueno, borrowerIds[indice]!))).code);
  }
  const marcaActual = await services.branding.get(dueno);
  const colorDeMarca = marcaActual.color ?? (await el(CORTE_DEL_ESCENARIO, () => services.branding.setColor(dueno, COLOR_DE_MARCA_DE_EJEMPLO))).color!;
  const claveDeApi = (await el(CORTE_DEL_ESCENARIO, () => services.apiKeys.create(dueno, "Contabilidad (ejemplo)"))).secret;

  return {
    constancias,
    claveDeApi,
    colorDeMarca,
    clientes,
    capitalCents: tablero.capital.totalCents,
    cajaCents: tablero.capital.cashCents,
    disponibleCents: capacidad.availableCents,
    prestamosActivos: tablero.loans.active,
    prestamosPagados: tablero.loans.paidOff,
    prestamosEnMora: tablero.risk.overdueLoans,
    clientesDelCobrador: carteraDelCobrador.length,
  };
}

/**
 * La red de confianza en el negocio de ejemplo: Kevin Josué recibió L 5,000 el 2 de octubre, nunca pagó y dejó de contestar; el
 * 30 de noviembre el dueño castigó el préstamo y lo reportó a la red. Así, al registrar de nuevo ese DNI (en este negocio o en
 * cualquier otro) aparece la alerta de incumplimiento. Se carga aparte del escenario principal para no cambiar sus números.
 */
export async function cargarAlertaDeEjemplo(
  services: Services,
  clock: RelojDelEscenario,
  ids: { organizationId: string; ownerId: string },
): Promise<{ nombre: string; dni: string }> {
  const dueno: RequestContext = { organizationId: ids.organizationId, actorId: ids.ownerId };
  const persona = { nombre: "Kevin Josué Paz Hernández", dni: "0000-1994-00111" };
  const hoy = clock.date;
  clock.date = "2026-10-02";
  const borrower = await services.createBorrower.execute(dueno, {
    fullName: persona.nombre,
    nationalId: persona.dni,
    phone: "99000111",
    address: "Aldea El Rosario, San Nicolás, Copán",
    privacyConsent: true,
  });
  const loan = await services.approveLoan.execute(dueno, {
    borrowerId: borrower.id,
    terms: { principal: Money.fromLempiras("5000"), rateBp: 500, ratePeriod: "MONTHLY", paymentFrequency: "BIWEEKLY", installments: 4, interestMethod: "FLAT", startDate: "2026-10-02" },
    lateFee: { type: "NONE" },
    graceDays: 3,
  });
  await services.disburseLoan.execute(dueno, { loanId: loan.id, method: "CASH" });
  clock.date = "2026-10-20";
  await services.logContact.execute(dueno, { loanId: loan.id, channel: "CALL", outcome: "NO_ANSWER", note: "No pagó la primera cuota. No contesta." });
  clock.date = "2026-11-10";
  await services.logContact.execute(dueno, { loanId: loan.id, channel: "VISIT", outcome: "REFUSED", note: "Se le visitó: dice que no va a pagar. Ya no vive en la dirección que dio." });
  clock.date = "2026-11-30";
  await services.writeOffLoan.execute(dueno, { loanId: loan.id, reason: "Nunca pagó ninguna cuota, se negó a pagar y cambió de domicilio." });
  await services.defaultAlerts.report(dueno, loan.id);
  clock.date = hoy;
  return persona;
}

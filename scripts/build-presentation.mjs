/**
 * Genera docs/presentacion.html: la presentación de CrediSmart para la feria, en un solo archivo que se abre sin internet.
 *
 * Uso:  node scripts/build-presentation.mjs
 *
 * Las capturas salen de docs/evidencias/presentacion y se incrustan en el HTML. Son las mismas de docs/evidencias
 * (del sistema real con datos de ejemplo), guardadas como PNG de 256 colores para que el archivo pese menos de 1.1 MB:
 * el verificador del curso solo lee los primeros 1200 KB, y lo que quede después no cuenta.
 * Todo lo que se afirma aquí debe existir en el sistema; lo que falta va en la diapositiva «Lo que falta».
 * Para agregar a las personas del equipo, edita la lista TEAM.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const VERIFICATION_CODE = "LEARN-CAP-00A9235F";
const LIVE_URL = "https://credismart-98y5.onrender.com";
const REPO_URL = "https://github.com/davidjoelrivas/CrediSmart";

/** Personas del equipo: nombre y qué hizo. */
const TEAM = [{ name: "David Rivas", role: "Producto, diseño y desarrollo full stack" }];

const image = (file) => `data:image/png;base64,${readFileSync(join(root, "docs", "evidencias", "presentacion", file)).toString("base64")}`;

const shot = (file, alt, caption) => `<figure><img class="shot" alt="${alt}" src="${image(file)}"><figcaption>${caption}</figcaption></figure>`;

const slides = [
  // 1. Portada
  `<section class="slide cover">
  <span class="muted">Ingeniería de Software II · Feria de innovación · Honduras</span>
  <h1>CrediSmart</h1>
  <p class="lead">La plataforma para dar crédito en cuotas: prestamistas, casas comerciales y empresas.<br>El lugar donde pedir un crédito con <strong>costos claros</strong>.</p>
  <p class="muted">Plataforma tecnológica: no presta dinero, no capta ahorros y no garantiza a ningún prestamista.</p>
</section>`,

  // 2. El problema
  `<section class="slide" id="problema">
  <h2>El problema tiene dos lados</h2>
  <div class="two">
    <div class="card"><h3>Quien da crédito (prestamista o casa comercial)</h3><ul>
      <li>Lleva la cartera en un cuaderno y una calculadora.</li>
      <li>No sabe con exactitud cuánto capital tiene colocado, cuánto gana ni quién está atrasado.</li>
      <li>No entrega recibos: ante una disputa, «yo ya pagué» no tiene respaldo.</li>
      <li>Consigue clientes solo por recomendación.</li></ul></div>
    <div class="card"><h3>Quien necesita un crédito</h3><ul>
      <li>No sabe cuánto le va a costar de verdad: cada prestamista anuncia su tasa a su manera.</li>
      <li>«3.5 % al mes» parece más barato que «5 % al mes»… y puede costar más.</li>
      <li>Para comparar tiene que ir de uno en uno y entregar su DNI a todos.</li></ul></div>
  </div>
</section>`,

  // 3. La solución
  `<section class="slide" id="solucion">
  <h2>La solución: una plataforma con dos puertas</h2>
  <div class="two">
    <div>
      <div class="card"><h3>Para quien da crédito: su sistema</h3><p>Cartera, cobros con recibo verificable por QR, mora automática, contabilidad que cuadra sola, riesgo explicado y cobro sin internet. Lo arma módulo por módulo y con su propia marca.</p></div>
      <div class="card"><h3>Para quien pide: un mercado de ofertas</h3><p>Pide dinero o un artículo a plazos, recibe ofertas de negocios <strong>verificados</strong> de su zona, todas con el <strong>costo real al año calculado igual</strong>, y elige.</p></div>
    </div>
    ${shot("48-portada-dos-puertas.png", "Portada de CrediSmart", "La portada pública: una puerta para cada lado")}
  </div>
</section>`,

  // 4. El momento clave
  `<section class="slide">
  <h2>La tasa más baja no siempre es la más barata</h2>
  <div class="two">
    ${shot("55-seguimiento-del-pedido.png", "Ofertas comparadas por costo real", "Juan pidió L 15,000 en 6 cuotas y recibió tres ofertas (datos de ejemplo)")}
    <div>
      <table>
        <tr><th>Oferta</th><th>Costo real al año</th><th>Total a pagar</th></tr>
        <tr><td>3.5 % al mes, interés fijo</td><td class="bad">112.29 %</td><td>L 16,575.00</td></tr>
        <tr><td>5 % al mes, sobre saldo</td><td>90.36 %</td><td>L 16,339.49</td></tr>
        <tr><td>4 % al mes, sobre saldo</td><td class="good">67.58 %</td><td>L 16,067.32</td></tr>
      </table>
      <p class="big">L 507.68</p>
      <p>es lo que Juan se ahorra frente a la oferta que «parecía» más barata. CrediSmart calcula la TEA con el <strong>mismo motor</strong> que genera las cuotas y los recibos: el prestamista no la escribe.</p>
    </div>
  </div>
</section>`,

  // 5. Cómo funciona el mercado
  `<section class="slide">
  <h2>Cómo funciona el mercado de ofertas</h2>
  <div class="flow">
    <span class="step">1 · Pide dinero o un artículo, en 4 pasos</span><span class="arrow">→</span>
    <span class="step">2 · Aviso a negocios verificados del departamento</span><span class="arrow">→</span>
    <span class="step">3 · Ofertas con TEA y total</span><span class="arrow">→</span>
    <span class="step">4 · Compara y elige</span><span class="arrow">→</span>
    <span class="step">5 · Datos solo al elegido</span><span class="arrow">→</span>
    <span class="step">6 · Sigue su pedido</span>
  </div>
  <div class="two">
    <ul>
      <li><strong>Antes de registrarse:</strong> «¿Cuánto te costaría?» en la portada calcula el total, la cuota y la TEA con las condiciones de al menos 3 ofertas reales del mercado.</li>
      <li><strong>Lo de dinero llega a prestamistas; lo de artículos, a casas comerciales.</strong> Su situación va por rangos (ingresos, otras deudas, fiador) y orienta, no decide.</li>
      <li><strong>Privacidad primero:</strong> los negocios ven monto, plazo, para qué y la zona. El nombre, el teléfono y el DNI se entregan <strong>solo</strong> al prestamista que la persona elige, con su consentimiento.</li>
      <li>La persona <strong>nunca paga</strong> a CrediSmart.</li>
      <li>Después de elegir, ve si su pedido está en revisión, aprobado o rechazado con el motivo.</li>    </ul>
    ${shot("49-comparar-ofertas.png", "Comparar ofertas", "María compara tres ofertas ordenadas por costo real (datos de ejemplo)")}
  </div>
</section>`,

  // 6. Para el prestamista
  `<section class="slide" id="funcionalidades">
  <h2>Funcionalidades para el prestamista: del cuaderno a un sistema completo</h2>
  <div class="shots">
    ${shot("52-tablero-barra-superior.png", "Tablero del prestamista", "Tablero: capital, intereses, cobrado, vencido y cartera en riesgo")}
    ${shot("50-mercado-del-prestamista.png", "Mercado del prestamista", "Mercado: solicitudes de su zona sin datos personales; ofrece, corrige o retira")}
  </div>
  <p class="muted">Clientes y préstamos · contrato y pagaré en PDF · cobros con recibo QR · mora automática · contabilidad de partida doble · conciliación bancaria · ruta de cobro · guía de riesgo explicada · portal para sus clientes · cobro sin internet.</p>
</section>`,

  // 6a. Casas comerciales
  `<section class="slide">
  <h2>Un motor, tres tipos de negocio: la casa comercial vende a plazos</h2>
  <div class="shots">
    ${shot("62-catalogo-casa-comercial.png", "Catálogo de una casa comercial", "Su catálogo con precios; el menú dice «Ventas a plazos» y no «Préstamos» (datos de ejemplo)")}
    ${shot("63-venta-a-plazos.png", "Venta a plazos", "Un televisor vendido con prima, entregado y con sus primeras cuotas pagadas (datos de ejemplo)")}
  </div>
  <p class="muted">Vende un artículo con prima y cuotas · «Entregar el artículo» en lugar de «Desembolsar»: no sale dinero de caja, la prima entra y la venta va al estado de resultados (cuenta 4103), con la partida doble cuadrada · si lleva existencias, no se vende lo que no hay y cada entrega descuenta una unidad; con el costo de cada artículo sale la ganancia de lo entregado · el mismo contrato, recibo QR, mora, cobranza y portal que un préstamo · la empresa que presta a sus colaboradores usa el mismo motor y cobra por planilla.</p>
</section>`,

  // 6a2. Arma tu sistema
  `<section class="slide">
  <h2>Arma tu sistema: cada negocio paga solo lo que usa</h2>
  <div class="two">
    ${shot("64-arma-tu-sistema.png", "Arma tu sistema", "Núcleo y módulos con su precio mensual en la página de planes (precios sugeridos)")}
    <ul>
      <li><strong>Tres tipos de negocio:</strong> prestamista, casa comercial y empresa que presta a su gente. El menú y los títulos usan las palabras de cada uno.</li>
      <li><strong>Núcleo y 8 módulos:</strong> equipo, contabilidad, precalificación, mercado, catálogo, planilla, marca propia y API. Un módulo apagado se quita en el servidor (responde 403), no solo en el menú; sus datos no se borran.</li>
      <li><strong>Con su marca:</strong> su nombre comercial, logo y color en el panel, el portal, los PDF y los correos a sus clientes («Juan Créditos (vía CrediSmart)»), con «Con tecnología de CrediSmart» al pie.</li>
      <li>El dueño ve sus módulos en «Mi sistema» y pide los que le falten; la plataforma los enciende.</li>
    </ul>
  </div>
</section>`,

  // 6a3. La empresa: planilla
  `<section class="slide">
  <h2>La empresa que presta a su gente cobra por planilla</h2>
  <div class="shots">
    ${shot("67-planilla-de-deducciones.png", "Planilla de deducciones", "Lo que se descuenta a cada colaborador el día de pago, por código de empleado, con el CSV para Recursos Humanos (datos de ejemplo)")}
    ${shot("68-planilla-aplicada.png", "Planilla aplicada", "La planilla aplicada: un pago y un recibo por colaborador, en una sola operación (datos de ejemplo)")}
  </div>
  <p class="muted">Código de empleado por colaborador · la planilla de cada día de pago con capital, interés y mora, en CSV para Recursos Humanos · «Aplicar planilla» cobra todo de una vez, con recibo y asiento, y aplicarla dos veces no cobra de nuevo · cláusula «autorizo la deducción por planilla» en el contrato.</p>
</section>`,

  // 6b. Equipo y marca
  `<section class="slide">
  <h2>Tu negocio, con tu marca y tu equipo</h2>
  <div class="shots">
    ${shot("56-marca-del-negocio.png", "Marca del negocio", "Logo y color del prestamista: salen en la página de sus clientes, en los recibos y en el contrato")}
    ${shot("60-resultados-por-cobrador.png", "Resultados por cobrador", "Resultados del mes por cobrador: cada uno ve solo su cartera; el dueño ve las de todos")}
  </div>
  <p class="muted">Verificación en dos pasos con la app autenticadora (obligatoria para el administrador de la plataforma) · cada cobrador solo ve y toca los clientes que se le asignaron.</p>
</section>`,

  // 6c. Menos papeleo
  `<section class="slide">
  <h2>Menos papeleo, más confianza</h2>
  <div class="two">
    ${shot("61-lector-de-comprobantes.png", "Lector de comprobantes", "El cliente sube la foto del comprobante; el sistema sugiere monto, fecha y referencia y él confirma")}
    <div>
      <ul>
        <li><strong>Lee comprobantes en el propio equipo:</strong> la foto no sale del teléfono para leerla; es una sugerencia que la persona revisa, no un dato automático.</li>
        <li><strong>Constancia de pagos que controla el cliente:</strong> un papel con código verificable que él decide a quién enseñar y puede anular.</li>
        <li><strong>Conexión con la contabilidad:</strong> claves de solo lectura para que otro programa lea los datos del negocio, sin teléfonos ni direcciones, y que se revocan al instante.</li>
        <li><strong>Pagar la suscripción por transferencia:</strong> el prestamista avisa su pago con el comprobante y la plataforma lo confirma.</li>
      </ul>
    </div>
  </div>
</section>`,

  // 7. Confianza
  `<section class="slide">
  <h2>Confianza que se puede comprobar</h2>
  <div class="two">
    ${shot("05-verificacion-qr-recibo.png", "Verificación del recibo", "Cualquiera escanea el QR del recibo y comprueba que es auténtico")}
    <div class="grid">
      <div class="card"><h3>Prestamistas verificados</h3><p>Nadie entra al mercado sin que la plataforma lo revise; se puede suspender.</p></div>
      <div class="card"><h3>El dinero no se edita</h3><p>Pagos, asientos y bitácora son inmutables; un error se corrige con un reverso.</p></div>
      <div class="card"><h3>Bitácora encadenada</h3><p>Si alguien altera el pasado, la cadena se rompe y se avisa.</p></div>
      <div class="card"><h3>Datos protegidos</h3><p>DNI cifrado, seguridad por fila en todas las tablas y cada negocio aislado de los demás.</p></div>
    </div>
  </div>
</section>`,

  // 7b. La red de confianza
  `<section class="slide">
  <h2>La red de confianza: lo que un negocio solo no puede tener</h2>
  <div class="two">
    ${shot("65-ranking-de-confianza.png", "Ranking de confianza", "Ranking público: negocios verificados por su Índice de Confianza, con los pesos a la vista (datos de ejemplo)")}
    <div>
      <ul>
        <li><strong>Alerta de incumplimiento:</strong> un crédito castigado o con más de 90 días de atraso se reporta con consentimiento. Otro negocio ve un conteo, sin monto ni quién reportó; el sistema avisa y <strong>decide una persona</strong>. Se quita al pagar, vence a los 2 años y se puede disputar.</li>
        <li><strong>Identidad:</strong> un DNI es una sola cuenta; foto del DNI y selfie que revisa una persona, y aviso si alguien usa tu DNI.</li>
        <li><strong>Índice de Confianza</strong> de 0 a 100 con datos del sistema y pesos públicos. Nadie paga por subir.</li>
      </ul>
      <p><span class="tag warn">Honesto</span> Compartir incumplimientos se parece a una central de riesgo: un abogado debe validarlo antes de usarlo con datos reales.</p>
    </div>
  </div>
</section>`,

  // 8. Plataforma que se opera
  `<section class="slide">
  <h2>Una plataforma que se opera con datos</h2>
  <div class="two">
    ${shot("51-plataforma-metricas.png", "Métricas de la plataforma", "Panel de la plataforma: métricas del mercado y oferta y demanda por zona (datos de ejemplo)")}
    <ul>
      <li><strong>Verificación</strong> de cada prestamista antes de entrar.</li>
      <li><strong>Métricas en vivo:</strong> % de solicitudes con oferta, % que terminan en elección, TEA ofrecida frente a elegida y tiempo hasta la primera oferta.</li>
      <li><strong>Oferta y demanda por departamento:</strong> muestra dónde hay personas pidiendo crédito y ningún prestamista.</li>
      <li><strong>Moderación:</strong> cerrar una solicitud con un motivo que la persona recibe.</li>
      <li><strong>Soporte:</strong> restablecer contraseñas y suspender cuentas abusivas, con bitácora.</li>
    </ul>
  </div>
</section>`,

  // 9. Modelo de negocio
  `<section class="slide">
  <h2>Modelo de negocio: paga el negocio, nunca quien pide</h2>
  <div class="two">
    <div>
      <table>
        <tr><th>Plan</th><th>Préstamos abiertos</th><th>Equipo</th></tr>
        <tr><td>Prueba</td><td>3</td><td>1 persona</td></tr>
        <tr><td>Básico</td><td>50</td><td>2 personas</td></tr>
        <tr><td>Profesional</td><td>300</td><td>6 personas</td></tr>
        <tr><td>Empresarial</td><td>sin tope</td><td>a medida</td></tr>
      </table>
      <p>Los límites <strong>ya se aplican</strong> en el sistema. Además, cada negocio puede <strong>armar su sistema</strong>: el núcleo y los módulos que use, con un precio mensual en dólares que fija la plataforma (sugerido: núcleo US$ 15). Complementos por venir: avisos por WhatsApp y migración asistida del cuaderno.</p>
      <p><span class="tag warn">Honesto</span> Los precios se confirman con los prestamistas piloto. La plataforma elige por negocio si la factura sale por plan o por módulos (núcleo más lo encendido, con el detalle en cada factura). Hoy el negocio paga por transferencia y la plataforma confirma el pago; el cobro automático con tarjeta todavía no existe.</p>
    </div>
    ${shot("54-planes.png", "Planes", "La página pública de planes")}
  </div>
</section>`,

  // 10. A quién va dirigido
  `<section class="slide">
  <h2>A quién va dirigido</h2>
  <div class="two">
    <div>
      <div class="card"><h3>Negocios que dan crédito en cuotas</h3><p>Prestamistas con permiso municipal que prestan con su propio capital, casas comerciales que venden a plazos y empresas que prestan a sus colaboradores: de 1 a cientos de créditos, en cualquier departamento de Honduras. Empiezan con el plan Prueba y suben cuando crecen.</p></div>
      <div class="card"><h3>Personas que necesitan crédito</h3><p>Emprendedores, pulperías y familias que hoy piden prestado o compran a plazos sin saber cuánto les cuesta. Solo necesitan un teléfono.</p></div>
    </div>
    ${shot("66-cuanto-te-costaria.png", "¿Cuánto te costaría?", "La portada: la calculadora con ofertas reales y los tres tipos de negocio (datos de ejemplo)")}
  </div>
  <div class="card"><h3>Dónde empezamos</h3><p>Con un prestamista piloto real en Copán (Crédito Inteligente): el sistema se construyó con su forma de trabajar. Antes de usarlo con dinero real falta la revisión legal. El siguiente paso es sumar más prestamistas piloto, con su permiso por escrito, y dimensionar el mercado con fuentes oficiales.</p></div>
</section>`,

  // 11. Valor agregado
  `<section class="slide">
  <h2>Qué nos hace distintos</h2>
  <table>
    <tr><th></th><th>Cuaderno o Excel</th><th>Software para bancos</th><th>CrediSmart</th></tr>
    <tr><td>Hecho para el prestamista pequeño</td><td>sí</td><td>no (caro y complejo)</td><td class="good">sí, con planes según su tamaño</td></tr>
    <tr><td>Recibo verificable por QR</td><td>no</td><td>a veces</td><td class="good">sí</td></tr>
    <tr><td>Cobro sin internet</td><td>sí (en papel)</td><td>no</td><td class="good">sí, sin duplicar pagos</td></tr>
    <tr><td>Trae clientes nuevos</td><td>no</td><td>no</td><td class="good">sí, el mercado de ofertas</td></tr>
    <tr><td>Quien pide compara el costo real</td><td>no</td><td>no</td><td class="good">sí, misma fórmula para todos</td></tr>
    <tr><td>Constancia de pagos que controla el cliente</td><td>no</td><td>no</td><td class="good">sí, con código verificable y anulable</td></tr>
    <tr><td>Saber si alguien le quedó mal a otro negocio</td><td>no</td><td>buró, solo para bancos</td><td class="good">sí, con consentimiento, aviso y disputa</td></tr>
    <tr><td>Vender a plazos desde un catálogo</td><td>a mano</td><td>otro sistema</td><td class="good">sí, con el mismo motor y contabilidad</td></tr>
  </table>
</section>`,

  // 12. En el teléfono
  `<section class="slide">
  <h2>En el teléfono, como una app</h2>
  <div class="two">
    ${shot("53-ofertas-en-el-telefono.png", "Ofertas en el teléfono", "Las ofertas en un teléfono")}
    <ul>
      <li>Se adapta a teléfono, tableta y computadora (revisado de 360 a 1440 px).</li>
      <li>Se <strong>instala</strong> como aplicación en el escritorio o en el teléfono (PWA).</li>
      <li>El prestamista cobra donde no hay señal: el cobro se guarda y se envía solo, sin duplicarse.</li>
      <li>Modo claro y oscuro, y accesibilidad revisada automáticamente.</li>
    </ul>
  </div>
</section>`,

  // 13. Calidad
  `<section class="slide">
  <h2>Calidad en números</h2>
  <div class="grid">
    <div class="card"><div class="big">1,713</div><p>pruebas automáticas (dominio, API, integración con PostgreSQL real, web, contratos y herramientas)</p></div>
    <div class="card"><div class="big">44</div><p>pasos de una prueba de punta a punta en un navegador real, de la portada a la venta a plazos y la planilla</p></div>
    <div class="card"><div class="big">93 %</div><p>cobertura de líneas en todo el proyecto</p></div>
    <div class="card"><div class="big">0</div><p>violaciones de arquitectura: una prueba hace cumplir los límites entre módulos</p></div>
  </div>
  <p class="muted">Análisis de calidad con SonarCloud en cada cambio · integración continua en GitHub · accesibilidad revisada con axe-core · 39 migraciones de base de datos versionadas · en producción en la nube.</p>
</section>`,

  // 14. Arquitectura
  `<section class="slide" id="arquitectura">
  <h2>Arquitectura: cómo está construido</h2>
  <table>
    <tr><th>Decisión</th><th>Por qué</th></tr>
    <tr><td>Motor financiero puro, sin framework ni base de datos</td><td>Se prueba a fondo; cuotas, mora y TEA salen de un solo lugar</td></tr>
    <tr><td>Monolito modular con arquitectura hexagonal</td><td>Cada módulo (préstamos, mercado, plataforma…) habla con puertos; se cambian piezas sin romper el resto</td></tr>
    <tr><td>Un sistema, muchos prestamistas (multi-tenant)</td><td>Cada negocio aislado de los demás, comprobado con pruebas</td></tr>
    <tr><td>PostgreSQL con SQL escrito a mano, sin ORM</td><td>Control total de triggers, índices y seguridad por fila (restricción del curso)</td></tr>
    <tr><td>Dinero en centavos enteros, tasas en puntos base</td><td>El dinero nunca pierde centavos</td></tr>
    <tr><td>React + TypeScript; API en Fastify</td><td>Un solo lenguaje de punta a punta, con tipos compartidos</td></tr>
  </table>
</section>`,

  // 14b. Tecnologías
  `<section class="slide" id="tecnologias">
  <h2>Tecnologías</h2>
  <div class="grid">
    <div class="card"><h3>Pantallas</h3><p>React 19 y TypeScript, Vite, TanStack Query y React Router. Se instala como aplicación (PWA) y lee comprobantes con Tesseract.js dentro del navegador.</p></div>
    <div class="card"><h3>Servidor</h3><p>Node.js 24 con Fastify 5, validación con Zod, PDF con PDFKit y códigos QR. Protección con Helmet y límite de intentos.</p></div>
    <div class="card"><h3>Datos</h3><p>PostgreSQL en Supabase, con SQL escrito a mano (sin ORM), migraciones versionadas y seguridad por fila.</p></div>
    <div class="card"><h3>Nube</h3><p>Docker en Render, que se actualiza solo al fusionar en la rama principal. Correos con Brevo.</p></div>
    <div class="card"><h3>Calidad</h3><p>Vitest, Testing Library, fast-check (pruebas de propiedades), axe-core (accesibilidad) y Playwright para el recorrido de punta a punta.</p></div>
    <div class="card"><h3>Control del código</h3><p>GitHub Actions en cada cambio, SonarCloud, CodeQL y Dependabot. Un solo repositorio (pnpm) con dominio, contratos, API y web.</p></div>
  </div>
</section>`,

  // 14c. Manual de uso paso a paso
  `<section class="slide" id="manual">
  <h2>Manual de uso paso a paso</h2>
  <div class="two">
    <div class="card"><h3>Si das crédito</h3><ol>
      <li>Pulsa <strong>Solicitar acceso</strong>; la plataforma revisa tu negocio y te da tu acceso.</li>
      <li>Entra con tu correo o teléfono y tu contraseña.</li>
      <li><strong>Contabilidad → Aporte o retiro de capital</strong>: registra el dinero con el que prestas.</li>
      <li><strong>Clientes → Nuevo cliente</strong>, con su aviso de privacidad.</li>
      <li><strong>Préstamos → Nuevo préstamo</strong> → <strong>Aprobar préstamo</strong>; el sistema calcula las cuotas y la TEA.</li>
      <li>Abre <strong>Contrato y pagaré</strong> (PDF) y pulsa <strong>Desembolsar</strong>.</li>
      <li><strong>Registrar pago</strong>: el sistema reparte mora, interés y capital y genera el recibo con QR.</li>
      <li>Mira el <strong>Tablero</strong>: capital, cobrado, atrasados y cartera en riesgo.</li>
      <li>Si vendes a plazos: <strong>Catálogo → Agregar artículo → Vender a plazos</strong>, y al llevarse el artículo, <strong>Entregar el artículo</strong>.</li>
    </ol></div>
    <div class="card"><h3>Si necesitas un crédito</h3><ol>
      <li>Entra a <strong>Necesito un crédito</strong> y crea tu cuenta.</li>
      <li>Di si necesitas dinero o un artículo, cuánto, en cuántas cuotas y en qué zona.</li>
      <li>Recibe ofertas de negocios verificados, todas con el costo real al año y su Índice de Confianza.</li>
      <li>Compara y elige. Solo el negocio elegido recibe tus datos, con tu consentimiento.</li>
      <li>Sigue tu pedido: en revisión, aprobado o rechazado con el motivo.</li>
      <li>Si ya eres cliente, entra por la dirección de tu prestamista: ves tus cuotas, dónde pagar y tus recibos, y puedes avisar un pago con la foto del comprobante.</li>
    </ol></div>
  </div>
</section>`,

  // 15. IA
  `<section class="slide">
  <h2>Cómo se usó la IA, con honestidad</h2>
  <ul>
    <li>La IA escribió código y documentación; <strong>la persona revisó, decidió y subió cada cambio</strong> con su cuenta. Todo está en <code>docs/bitacora-ia.md</code>.</li>
    <li>La IA <strong>se equivocó</strong> y quedó registrado: suposiciones equivocadas, textos que prometían más de lo que había, errores que las pruebas atraparon antes de llegar a producción.</li>
    <li>Las pruebas automáticas y SonarCloud fueron el control: nada se fusiona si no pasan.</li>
  </ul>
</section>`,

  // 16. Lo que falta
  `<section class="slide">
  <h2>Lo que falta, dicho con claridad</h2>
  <div class="two">
    <div class="card"><h3>Antes de abrir el mercado a todo el público</h3><ul>
      <li>Un abogado debe revisar las condiciones de uso, el aviso de privacidad, el contrato (hoy son un <strong>borrador</strong>) y la alerta de incumplimiento compartida.</li>
      <li>Sumar más prestamistas piloto reales, con su permiso.</li>
      <li>Pasar los servidores a un plan pagado (el gratuito se duerme si no se usa).</li></ul></div>
    <div class="card"><h3>Siguientes funciones</h3><ul>
      <li>Avisos por WhatsApp o SMS (los avisos y la recuperación de contraseña por correo ya funcionan en producción).</li>
      <li>Para empresas: conectar la planilla con su sistema de nómina (hoy se intercambia un CSV).</li>
      <li>Cobro automático con tarjeta de la suscripción (hoy se paga por transferencia y la plataforma confirma).</li>
      <li>Para casas comerciales: compras a proveedores, el asiento contable del inventario y la factura fiscal (las existencias y el margen ya existen).</li>
      <li>Un dominio propio y revisión legal de los textos.</li></ul></div>
  </div>
</section>`,

  // 17. Cliente
  `<section class="slide" id="cliente">
  <h2>Cliente</h2>
  <div class="card"><h3>Mauricio Mejía · Crédito Inteligente</h3><p>Prestamista independiente de San Nicolás, Copán. Es el cliente real del proyecto: el sistema se construyó con su forma de trabajar (su cuaderno, sus cobros, su cartera) y lo prueba como prestamista piloto.</p></div>
</section>`,

  // 17b. Autor
  `<section class="slide" id="autor">
  <h2>Autor</h2>
  <div class="grid">
    ${TEAM.map((person) => `<div class="card"><h3>${person.name}</h3><p>${person.role}</p><p class="muted">Ingeniería de Software II</p></div>`).join("\n    ")}
  </div>
</section>`,

  // 18. Cierre
  `<section class="slide cover">
  <span class="muted">Gracias</span>
  <h1>CrediSmart</h1>
  <p class="lead">Pruébalo en vivo: <a href="${LIVE_URL}"><strong>${LIVE_URL}</strong></a></p>
  <p class="muted">Código y documentación: <a href="${REPO_URL}">${REPO_URL}</a></p>
</section>`,
];

const html = `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>CrediSmart: presentación</title>
<meta name="verification" content="${VERIFICATION_CODE}">
<!-- Código de verificación del proyecto: ${VERIFICATION_CODE} -->
<!-- Generado con scripts/build-presentation.mjs: no edites este archivo a mano. -->
<style>
  :root { --bg:#08111e; --panel:#0e1b2e; --ink:#e8eef7; --muted:#9db0cc; --accent:#ff8f7f; --warn:#f1c35b; --bad:#ff8a80; --line:#223755; }
  @media (prefers-color-scheme: light) {
    :root:not([data-theme="dark"]) { --bg:#f6f8fb; --panel:#ffffff; --ink:#10223a; --muted:#4f5e76; --accent:#c93a26; --warn:#7d5200; --bad:#b3261e; --line:#dae1ea; }
  }
  * { box-sizing:border-box; }
  html, body { margin:0; height:100%; background:var(--bg); color:var(--ink); font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif; }
  .deck { height:100%; overflow:hidden; position:relative; }
  section.slide { position:absolute; inset:0; padding:5vh 6vw 10vh; display:none; flex-direction:column; justify-content:center; gap:2vh; overflow:auto; }
  section.slide.active { display:flex; }
  section.cover { align-items:flex-start; }
  h1 { font-size:clamp(2.4rem,6vw,4.6rem); margin:0; letter-spacing:-.02em; line-height:1.05; }
  h2 { font-size:clamp(1.4rem,3.1vw,2.4rem); margin:0 0 .3em; letter-spacing:-.01em; color:var(--accent); }
  h3 { margin:0 0 .35em; font-size:clamp(1.02rem,1.8vw,1.35rem); }
  p, li { font-size:clamp(.98rem,1.7vw,1.3rem); line-height:1.45; margin:.2em 0; }
  .lead { font-size:clamp(1.2rem,2.6vw,2rem); }
  ul { padding-left:1.2em; margin:0; }
  .muted { color:var(--muted); }
  .two { display:grid; gap:2.4vw; grid-template-columns:repeat(auto-fit,minmax(min(420px,100%),1fr)); align-items:start; }
  .grid { display:grid; gap:1.6vw; grid-template-columns:repeat(auto-fit,minmax(min(230px,100%),1fr)); }
  .card { background:var(--panel); border:1px solid var(--line); border-radius:16px; padding:1.1em 1.4em; margin-bottom:1.2vh; }
  .big { font-size:clamp(2rem,4.6vw,3.4rem); font-weight:800; color:var(--accent); letter-spacing:-.02em; margin:.2em 0 0; }
  .good { color:var(--accent); font-weight:700; } .bad { color:var(--bad); font-weight:700; }
  .tag { display:inline-block; padding:.1em .7em; border-radius:999px; background:var(--line); font-size:.85rem; margin-right:.4em; }
  .tag.warn { color:var(--warn); }
  img.shot { max-width:100%; max-height:58vh; border-radius:12px; border:1px solid var(--line); box-shadow:0 10px 40px rgba(0,0,0,.3); object-fit:contain; display:block; }
  .shots { display:grid; gap:2vw; grid-template-columns:repeat(auto-fit,minmax(min(380px,100%),1fr)); align-items:start; }
  figure { margin:0; } figcaption { color:var(--muted); font-size:.92rem; margin-top:.5em; }
  .flow { display:flex; flex-wrap:wrap; gap:.5em; align-items:center; margin-bottom:1vh; }
  .flow .step { background:var(--panel); border:1px solid var(--line); border-radius:12px; padding:.5em .9em; font-weight:600; font-size:clamp(.85rem,1.4vw,1.05rem); }
  .flow .arrow { color:var(--accent); font-size:1.4rem; }
  table { border-collapse:collapse; width:100%; font-size:clamp(.88rem,1.5vw,1.15rem); }
  th, td { border-bottom:1px solid var(--line); padding:.5em .6em; text-align:left; vertical-align:top; }
  th { color:var(--muted); font-weight:600; }
  a { color:var(--accent); }
  ol { padding-left:1.3em; margin:0; }
  code { background:var(--line); padding:.1em .4em; border-radius:6px; }
  nav.controls { position:fixed; left:0; right:0; bottom:0; display:flex; align-items:center; justify-content:space-between; padding:1.2vh 2vw; background:linear-gradient(transparent,var(--bg) 40%); z-index:5; color:var(--muted); font-size:.95rem; }
  nav.controls button { background:var(--panel); color:var(--ink); border:1px solid var(--line); border-radius:10px; padding:.5em 1em; cursor:pointer; font-size:1rem; }
  .bar { height:4px; background:var(--accent); position:fixed; left:0; top:0; transition:width .2s; z-index:6; }
  .code { position:fixed; right:12px; top:10px; margin:0; font:11px/1.2 monospace; opacity:.55; z-index:7; }
  @media print { section.slide { position:static; display:flex !important; min-height:100vh; page-break-after:always; } nav.controls, .bar { display:none; } }
</style>
</head>
<body>
<div class="bar" id="bar"></div>
<main class="deck" id="deck">
${slides.map((slide, index) => (index === 0 ? slide.replace('class="slide', 'class="slide active') : slide)).join("\n\n")}
</main>
<nav class="controls"><button id="prev" aria-label="Anterior">←</button><span id="count"></span><button id="next" aria-label="Siguiente">→</button></nav>
<p class="code">Código de verificación: ${VERIFICATION_CODE}</p>
<script>
  (function () {
    var slides = Array.prototype.slice.call(document.querySelectorAll("section.slide"));
    var index = 0;
    try { index = Math.min(Math.max(parseInt(location.hash.slice(1), 10) - 1 || 0, 0), slides.length - 1); } catch (e) {}
    function show(n) {
      index = Math.min(Math.max(n, 0), slides.length - 1);
      slides.forEach(function (slide, i) { slide.classList.toggle("active", i === index); });
      document.getElementById("count").textContent = (index + 1) + " / " + slides.length;
      document.getElementById("bar").style.width = ((index + 1) / slides.length * 100) + "%";
      try { history.replaceState(null, "", "#" + (index + 1)); } catch (e) {}
    }
    document.getElementById("prev").onclick = function () { show(index - 1); };
    document.getElementById("next").onclick = function () { show(index + 1); };
    document.addEventListener("keydown", function (event) {
      if (event.key === "ArrowRight" || event.key === " " || event.key === "PageDown") { event.preventDefault(); show(index + 1); }
      if (event.key === "ArrowLeft" || event.key === "PageUp") { event.preventDefault(); show(index - 1); }
      if (event.key === "Home") show(0);
      if (event.key === "End") show(slides.length - 1);
    });
    window.addEventListener("hashchange", function () { var n = parseInt(location.hash.slice(1), 10); if (n && n - 1 !== index) show(n - 1); });
    show(index);
  })();
</script>
</body>
</html>
`;

writeFileSync(join(root, "docs", "presentacion.html"), html, "utf8");
console.log(`docs/presentacion.html listo: ${slides.length} diapositivas, ${Math.round(html.length / 1024)} KB`);

import type { PublicFormView } from "@app/contracts";
import {
  BUSINESS_TYPES,
  BUSINESS_TYPE_LABELS,
  FREQUENCIES,
  PORTFOLIO_SIZES,
  formatUsdPrice,
  type BusinessType,
  type CreditKind,
  type Frequency,
  type LenderPlan,
  type PlanPricesView,
} from "@app/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useRef, useState, type CSSProperties, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { CountUp, SplitWords, useParallax, useSmoothScroll } from "../components/motion";
import { PublicShell } from "../components/PublicShell";
import { DepartmentField, HoneypotField, TermsConsent } from "../components/form-parts";
import { Badge, Button, Card, Field, Loading, MoneyInput } from "../components/ui";
import { ApiError, api, messageOf } from "../lib/api";
import { integerText, phoneText, rtnText } from "../lib/input-filters";
import { ADD_ONS, PLANS, type Plan } from "../lib/plans";
import { brandStyle, LenderLogo, useLenderBrand } from "../lib/brand";
import { RankingList } from "../components/trust";
import { PlanBuilder } from "../components/my-system";
import { MarketCostEstimate, saveCreditDraft, useMarketCost } from "../components/credit-wizard";
import { FREQUENCY_LABELS } from "../lib/format";
import { parseLempiras } from "../lib/money-input";
import { usePublicStats, useRanking } from "./RankingPage";

/** Precio de cada plan (en dólares), fijado por la plataforma. Mientras un plan no tenga precio se dice «a confirmar». */
function usePlanPrices() {
  return useQuery({ queryKey: ["plan-prices"], queryFn: () => api<{ prices: PlanPricesView }>("/public/plan-prices"), select: (data) => data.prices, retry: false });
}

function Check() {
  return (
    <svg className="lp-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

function Arrow() {
  return (
    <svg className="arr" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

/** El código QR de los recibos, dibujado como adorno (el de verdad lo genera el sistema en cada recibo). */
function QrStandIn() {
  return (
    <div className="lp-qr" aria-hidden="true">
      <svg viewBox="0 0 21 21" shapeRendering="crispEdges">
        <path
          fill="currentColor"
          d="M0 0h7v7H0zM14 0h7v7h-7zM0 14h7v7H0zM2 2h3v3H2zM16 2h3v3h-3zM2 16h3v3H2zM9 0h2v2H9zM9 3h1v2H9zM11 4h2v2h-2zM8 8h2v2H8zM11 8h3v1h-3zM15 9h2v3h-2zM18 8h3v2h-3zM9 11h2v2H9zM12 11h2v2h-2zM8 14h2v2H8zM11 15h3v2h-3zM15 14h2v2h-2zM18 13h3v3h-3zM9 18h3v3H9zM14 18h2v3h-2zM18 18h3v3h-3z"
        />
      </svg>
    </div>
  );
}

const lempiras = (value: number) => `L ${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Portada: una promesa clara, dos puertas, lo que se deja de hacer a mano y los planes. */
export function LandingPage() {
  const hero = useRef<HTMLElement>(null);
  const cluster = useRef<HTMLDivElement>(null);
  useParallax(hero, cluster);
  useSmoothScroll();
  const prices = usePlanPrices();

  return (
    <PublicShell wide>
      <div className="lp-progress" aria-hidden="true" />
      <section className="lp-hero" ref={hero}>
        <div className="lp-wrap lp-hero-grid">
          <div className="lp-hero-copy">
            <h1>
              <SplitWords text="Presta con orden." /> <em><SplitWords text="Cobra con pruebas." from={3} /></em>
            </h1>
            <p className="lp-lead enter" style={{ "--d": 2 } as CSSProperties}>
              La plataforma para dar crédito en cuotas: prestamistas, casas comerciales y empresas arman su sistema con su propia marca. Y quien pide un
              crédito ve cuánto le cuesta de verdad.
            </p>
            <div className="lp-actions enter" style={{ "--d": 4 } as CSSProperties}>
              <Link className="btn accent large" to="/prestamistas/solicitar">
                Solicitar acceso
                <Arrow />
              </Link>
              <Link className="btn secondary large" to="/credito">
                Necesito un crédito
              </Link>
            </div>
            <ul className="lp-trust enter" style={{ "--d": 5 } as CSSProperties}>
              <li>
                <Check />
                Hecho en Honduras, en lempiras
              </li>
              <li>
                <Check />
                Recibos con QR verificable
              </li>
              <li>
                <Check />
                Plan de prueba gratis
              </li>
            </ul>
          </div>
          <div className="lp-cluster enter" style={{ "--d": 3 } as CSSProperties} ref={cluster} aria-hidden="true">
            <div className="lp-card-a">
              <span className="lp-mini">Capital total · ejemplo</span>
              <CountUp className="lp-big num" value={500806.84} format={lempiras} />
              <div className="lp-rows">
                <div>
                  <span>Rosa Elena Aguilar</span>
                  <small>Cuota 4 · vence 8 dic</small>
                  <b className="num">L 1,050.00</b>
                </div>
                <div>
                  <span>Daniel Cáceres Mejía</span>
                  <small>Cuota 6 · vence 9 dic</small>
                  <b className="num">L 1,075.00</b>
                </div>
                <div>
                  <span>Karla Funes Reyes</span>
                  <small>17 días de atraso</small>
                  <Badge tone="warn">En mora</Badge>
                </div>
              </div>
            </div>
            <div className="lp-card-b">
              <QrStandIn />
              <div>
                <Badge tone="ok">Recibo auténtico</Badge>
                <b className="num">L 1,050.00</b>
                <small>Cuota 4 · 7 dic 2026</small>
              </div>
            </div>
          </div>
        </div>
      </section>

      <CreditCalculatorSection />

      <section className="lp-section">
        <div className="lp-wrap">
          <h2 className="lp-h2 reveal">Una puerta para cada quien.</h2>
          <div className="lp-doors">
            <article className="lp-door dark reveal">
              <h3>Soy prestamista</h3>
              <ul>
                <li>
                  <Check />
                  Sabes cuánto tienes y quién se atrasó
                </li>
                <li>
                  <Check />
                  Cada pago queda probado con un recibo y su QR
                </li>
                <li>
                  <Check />
                  La contabilidad cuadra sola
                </li>
              </ul>
              <Link className="btn accent" to="/prestamistas">
                Ver cómo funciona
                <Arrow />
              </Link>
            </article>
            <article className="lp-door light reveal">
              <h3>Necesito un crédito</h3>
              <ul>
                <li>
                  <Check />
                  Ves el costo real antes de aceptar
                </li>
                <li>
                  <Check />
                  Tus pagos quedan con recibos que puedes verificar
                </li>
                <li>
                  <Check />
                  Nunca pagas nada a CrediSmart
                </li>
              </ul>
              <Link className="btn" to="/credito">
                Saber cómo pedirlo
                <Arrow />
              </Link>
            </article>
          </div>
        </div>
      </section>

      <section className="lp-section tight">
        <div className="lp-wrap">
          <h2 className="lp-h2 reveal">Lo que hoy haces a mano, hecho por ti.</h2>
          <p className="lp-sub reveal">Un cuaderno o una hoja de Excel no te dicen quién se atrasó, no prueban un pago y no cuadran solos. CrediSmart sí.</p>
          <div className="lp-compare reveal" role="table" aria-label="Cuaderno o Excel frente a CrediSmart">
            <div className="lp-compare-head" role="row">
              <span role="columnheader">Lo que necesitas</span>
              <span role="columnheader">Cuaderno o Excel</span>
              <span role="columnheader">CrediSmart</span>
            </div>
            {COMPARE.map(([need, old, now]) => (
              <div className="lp-compare-row" role="row" key={need}>
                <b role="cell">{need}</b>
                <span role="cell" className="old">
                  {old}
                </span>
                <span role="cell" className="now">
                  <Check />
                  {now}
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="lp-section tight">
        <div className="lp-wrap">
          <div className="lp-feature reveal">
            <div className="lp-feature-text">
              <h3>Sabes quién se atrasó, hoy.</h3>
              <p>Mora, promesas de pago y la ruta del día para quien cobra, siempre al día.</p>
            </div>
            <div className="lp-visual" aria-hidden="true">
              <div className="lp-rows plain">
                <div>
                  <span>Pedro Antonio Zelaya</span>
                  <Badge tone="warn">19 días</Badge>
                  <b className="num">L 3,263.71</b>
                </div>
                <div>
                  <span>Gloria Isabel Sandoval</span>
                  <Badge tone="warn">17 días</Badge>
                  <b className="num">L 3,471.17</b>
                </div>
                <div>
                  <span>Carlos Alberto Reyes</span>
                  <Badge tone="danger">Promesa incumplida</Badge>
                  <b className="num">L 656.70</b>
                </div>
              </div>
            </div>
          </div>
          <div className="lp-feature reveal">
            <div className="lp-feature-text">
              <h3>La contabilidad cuadra sola.</h3>
              <p>Capital, intereses y mora coinciden en cada asiento. Si algo no cuadra, el sistema lo dice.</p>
            </div>
            <div className="lp-visual" aria-hidden="true">
              <table className="lp-ledger">
                <thead>
                  <tr>
                    <th>Asiento</th>
                    <th>Debe</th>
                    <th>Haber</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>Caja · pago cuota 4</td>
                    <td className="num">1,050.00</td>
                    <td />
                  </tr>
                  <tr>
                    <td>Cartera de préstamos</td>
                    <td />
                    <td className="num">1,000.00</td>
                  </tr>
                  <tr>
                    <td>Intereses ganados</td>
                    <td />
                    <td className="num">50.00</td>
                  </tr>
                </tbody>
              </table>
              <Badge tone="ok">La contabilidad cuadra</Badge>
            </div>
          </div>
          <div className="lp-feature reveal">
            <div className="lp-feature-text">
              <h3>Cada recibo se puede verificar.</h3>
              <p>El QR confirma que el pago existe. Los pagos no se editan: se corrigen con un reverso.</p>
            </div>
            <div className="lp-visual receipt" aria-hidden="true">
              <QrStandIn />
              <div>
                <Badge tone="ok">Recibo auténtico</Badge>
                <b className="num">L 1,050.00</b>
                <small>Rosa Elena Aguilar · cuota 4</small>
              </div>
            </div>
          </div>
          <div className="lp-feature reveal">
            <div className="lp-feature-text">
              <h3>Comprobantes que se leen solos.</h3>
              <p>Subes la foto de la transferencia y el sistema sugiere monto, fecha y referencia. Tú confirmas.</p>
            </div>
            <div className="lp-visual" aria-hidden="true">
              <div className="lp-drop">
                <span>transferencia-banco.jpg</span>
                <small>Se lee en tu teléfono: la foto no sale de él</small>
              </div>
              <div className="lp-chips">
                <div>
                  <small>Monto</small>
                  <b className="num">L 12,500.00</b>
                </div>
                <div>
                  <small>Fecha</small>
                  <b>30 nov 2026</b>
                </div>
                <div>
                  <small>Referencia</small>
                  <b className="num">11203948</b>
                </div>
              </div>
            </div>
          </div>
          <p className="lp-example reveal">Las pantallas de ejemplo usan datos inventados.</p>
          <div className="lp-also reveal">
            {["Verificación en dos pasos", "Tu marca en cada papel", "Cartera por cobrador", "Claves de solo lectura", "Constancia de pagos", "Cobro sin internet"].map((item) => (
              <Badge key={item}>{item}</Badge>
            ))}
          </div>
        </div>
      </section>

      <TrustNetworkSection />

      <section className="lp-section dark">
        <div className="lp-wrap">
          <h2 className="lp-h2 reveal">Si pides un crédito, aquí te sientes seguro.</h2>
          <div className="lp-safe">
            {SAFE.map(([title, text]) => (
              <article className="reveal" key={title}>
                <h3>{title}</h3>
                <p>{text}</p>
              </article>
            ))}
          </div>
          <Link className="btn accent large reveal" to="/credito">
            Pedir un crédito
            <Arrow />
          </Link>
        </div>
      </section>

      <section className="lp-section" id="planes">
        <div className="lp-wrap">
          <h2 className="lp-h2 reveal">Planes que crecen contigo.</h2>
          <p className="lp-sub reveal">Quien pide un crédito nunca paga. Tú pagas un plan al mes, por transferencia y sin tarjeta.</p>
          <div className="lp-plans">
            {PLANS.map((plan) => (
              <PlanCard key={plan.id} plan={plan} price={prices.data?.[plan.id.toUpperCase() as LenderPlan]} />
            ))}
          </div>
        </div>
      </section>

      <section className="lp-section tight">
        <div className="lp-wrap">
          <div className="lp-final reveal">
            <h2>Deja el cuaderno. Empieza esta semana.</h2>
            <Link className="btn accent large" to="/prestamistas/solicitar">
              Solicitar acceso
              <Arrow />
            </Link>
          </div>
        </div>
      </section>
    </PublicShell>
  );
}

const COMPARE: Array<[string, string, string]> = [
  ["Cuotas, mora y recargos", "Cuentas a mano, con errores", "Calculados solos, siempre igual"],
  ["Prueba de cada pago", "Una foto en WhatsApp", "Recibo con QR que cualquiera verifica"],
  ["Contabilidad", "Se descuadra sin que lo notes", "Partida doble que cuadra sola"],
  ["Cambios y trampas", "Todo se puede borrar", "Bitácora que nadie puede alterar"],
  ["Cobradores en la calle", "Papeles y llamadas", "Cartera por cobrador y cobro sin internet"],
  ["Comprobantes de transferencia", "Los lees y los escribes tú", "El sistema sugiere monto, fecha y referencia"],
];

const SAFE: Array<[string, string]> = [
  ["Ves el costo real", "Las cuotas y el costo total, calculados siempre de la misma forma, antes de que aceptes."],
  ["Prestamistas revisados", "Una persona de CrediSmart revisa a cada prestamista antes de darle acceso."],
  ["Recibos que verificas", "Cada pago queda con un recibo y un QR que confirma que existe."],
  ["Tus datos, cuidados", "Tu DNI se guarda cifrado y solo lo conoce el prestamista que tú elijas."],
  ["Nunca pagas a CrediSmart", "El servicio lo pagan los prestamistas. Pedir un crédito aquí no te cuesta."],
  ["Tu constancia es tuya", "Quien paga bien puede llevar una constancia con código verificable, y decide a quién se la muestra."],
];

/** La red de confianza en la portada: números reales de la plataforma y los 3 primeros del ranking. */
/**
 * «¿Cuánto me costaría?»: dinero o un artículo, con el costo medido en ofertas reales del mercado. Lo escrito pasa al asistente
 * de la solicitud aunque la persona cree su cuenta en medio.
 */
function CreditCalculatorSection() {
  const navigate = useNavigate();
  const [kind, setKind] = useState<CreditKind>("MONEY");
  const [amount, setAmount] = useState("10,000");
  const [installments, setInstallments] = useState("6");
  const [paymentFrequency, setPaymentFrequency] = useState<Frequency>("MONTHLY");
  const cost = useMarketCost({ kind, amountCents: parseLempiras(amount), installments: Number(installments || 0), paymentFrequency });

  function start(to: string) {
    saveCreditDraft({ kind, amount, installments, paymentFrequency });
    navigate(to);
  }

  return (
    <section className="lp-section" aria-labelledby="calculadora">
      <div className="lp-wrap">
        <h2 id="calculadora" className="lp-h2 reveal">
          ¿Cuánto te costaría?
        </h2>
        <div className="lp-calc">
          <div className="lp-calc-toggle" role="group" aria-label="¿Qué necesitas?">
            <button type="button" aria-pressed={kind === "MONEY"} onClick={() => setKind("MONEY")}>
              Necesito dinero
            </button>
            <button type="button" aria-pressed={kind === "ITEM"} onClick={() => setKind("ITEM")}>
              Necesito un artículo
            </button>
          </div>
          <div className="form-grid">
            <Field label={kind === "ITEM" ? "Precio del artículo" : "¿Cuánto necesitas?"}>{(props) => <MoneyInput {...props} value={amount} onChange={setAmount} />}</Field>
            <Field label="Cuotas">{(props) => <input {...props} inputMode="numeric" value={installments} onChange={(event) => setInstallments(integerText(event.target.value, 2))} />}</Field>
            <Field label="Pagos">
              {(props) => (
                <select {...props} value={paymentFrequency} onChange={(event) => setPaymentFrequency(event.target.value as Frequency)}>
                  {FREQUENCIES.map((frequency) => (
                    <option key={frequency} value={frequency}>
                      {FREQUENCY_LABELS[frequency]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </div>
          <MarketCostEstimate cost={cost.data} pending={cost.isFetching} />
          <div className="row">
            <Button onClick={() => start("/credito/registro")}>Publicar mi solicitud</Button>
            <Button variant="secondary" onClick={() => start("/login?negocio=plataforma")}>
              Ya tengo cuenta
            </Button>
          </div>
          <p className="small muted" style={{ margin: 0 }}>
            {kind === "ITEM" ? "Las casas comerciales verificadas de tu departamento" : "Los prestamistas verificados de tu departamento"} te envían su oferta y tú eliges. Gratis, siempre.
          </p>
        </div>
        <div className="lp-business-types" style={{ marginTop: 24 }}>
          <Card title="Prestamistas y financieras">Cartera, cobros con recibo, mora y contabilidad. Reciben solicitudes de dinero de su zona.</Card>
          <Card title="Casas comerciales">El mismo sistema dice «Ventas a plazos». Reciben solicitudes de artículos y cobran con recibo.</Card>
          <Card title="Empresas que prestan a su gente">Créditos a sus colaboradores, con las palabras de su empresa y su propia marca.</Card>
        </div>
        <p style={{ marginTop: 16 }}>
          <Link to="/planes">Arma tu sistema: paga solo los módulos que usas →</Link>
        </p>
      </div>
    </section>
  );
}

function TrustNetworkSection() {
  const stats = usePublicStats();
  const ranking = useRanking("", 3);
  const count = (value: number) => Math.round(value).toLocaleString("es-HN");
  const figures: [string, number][] = stats.data
    ? [
        ["negocios verificados", stats.data.verifiedBusinesses],
        ["créditos pagados completos", stats.data.completedLoans],
        ["recibos emitidos", stats.data.receiptsIssued],
        ["solicitudes con oferta", stats.data.requestsAnswered],
      ]
    : [];
  return (
    <section className="lp-section">
      <div className="lp-wrap">
        <h2 className="lp-h2 reveal">Una red donde la confianza se mide.</h2>
        <p className="lp-sub reveal">
          Cada negocio gana su Índice de Confianza con números: créditos pagados, costo frente al mercado, rapidez y opinión de sus clientes. Y si alguien deja de
          pagar en un negocio, los demás lo saben antes de prestarle.
        </p>
        {figures.length > 0 ? (
          <div className="stats" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 16, margin: "16px 0" }}>
            {figures.map(([label, value]) => (
              <div key={label} className="card" style={{ padding: 16 }}>
                <CountUp className="lp-big num" value={value} format={count} />
                <div className="muted small">{label}</div>
              </div>
            ))}
          </div>
        ) : null}
        {ranking.data && ranking.data.entries.length > 0 ? <RankingList entries={ranking.data.entries} compact /> : null}
        <Link className="btn secondary large reveal" to="/ranking" style={{ marginTop: 16 }}>
          Ver el ranking completo
          <Arrow />
        </Link>
      </div>
    </section>
  );
}

/** Una tarjeta de plan: precio en dólares, límites y la forma de empezar. */
function PlanCard({ plan, price, heading: Heading = "h3" }: { plan: Plan; price: number | null | undefined; heading?: "h2" | "h3" }) {
  return (
    <article className={`lp-plan reveal${plan.highlight ? " hot" : ""}`}>
      <header>
        <Heading>{plan.name}</Heading>
        {plan.highlight ? <Badge tone="warn">Recomendado</Badge> : null}
      </header>
      <p className="muted">{plan.forWhom}</p>
      <p className="lp-price">
        {price === 0 ? (
          <strong>Gratis</strong>
        ) : typeof price === "number" ? (
          <>
            <strong>{formatUsdPrice(price)}</strong>
            <small> al mes</small>
          </>
        ) : (
          <span className="lp-tbc">Precio: a confirmar</span>
        )}
      </p>
      <p className="lp-limits">
        <b>{plan.loans}</b>
        <span>{plan.users}</span>
      </p>
      <ul>
        {plan.features.map((feature) => (
          <li key={feature}>
            <Check />
            {feature}
          </li>
        ))}
      </ul>
      <Link className={`btn${plan.highlight ? " accent" : " secondary"}`} to="/prestamistas/solicitar">
        {price === 0 ? "Empezar gratis" : "Solicitar acceso"}
      </Link>
    </article>
  );
}

/** «Soy prestamista»: qué recibe, cómo se verifica y cómo pedir acceso. */
export function LenderInfoPage() {
  return (
    <PublicShell>
      <section className="pub-hero">
        <h1>Tu negocio de préstamos, con orden y con pruebas.</h1>
        <p>CrediSmart es el sistema con el que un prestamista lleva su cartera completa, de la solicitud al último pago.</p>
        <div className="pub-hero-actions">
          <Link className="btn accent large" to="/prestamistas/solicitar">
            Solicitar acceso
            <Arrow />
          </Link>
          <Link className="btn secondary large" to="/planes">
            Ver planes
          </Link>
        </div>
      </section>
      <section>
        <h2 className="section-title">Cómo entras</h2>
        <ol className="lp-steps">
          <li>
            <strong>Solicitas acceso</strong> con los datos de tu negocio (RTN y permiso municipal, si los tienes).
          </li>
          <li>
            <strong>Una persona de CrediSmart revisa tu solicitud</strong> y te escribe al correo que indicaste. Es una revisión previa; la legalidad de tu negocio sigue siendo tu responsabilidad.
          </li>
          <li>
            <strong>Recibes tu acceso</strong> con una contraseña provisional y tu propio espacio: tus clientes, tu cartera y tu contabilidad no se mezclan con las de nadie.
          </li>
          <li>
            <strong>Registras tu capital y empiezas</strong>: clientes, préstamos, cobros y recibos.
          </li>
        </ol>
      </section>
      <section className="grid-3">
        <Card title="Tu negocio, aislado">Cada prestamista ve solo lo suyo. Hay pruebas automáticas que lo comprueban.</Card>
        <Card title="Sin depender del internet">Los cobros se guardan en el teléfono y se envían cuando vuelve la señal, sin duplicarse.</Card>
        <Card title="Tus datos son tuyos">Descarga tus clientes, préstamos y pagos cuando quieras, en CSV o en una copia completa.</Card>
      </section>
    </PublicShell>
  );
}

/** «Necesito un crédito»: hoy se entra por el enlace del prestamista; el mercado de ofertas se explica como lo que viene. */
export function CreditDoorPage() {
  return (
    <PublicShell>
      <section className="pub-hero">
        <h1>Pide un crédito sabiendo cuánto te va a costar.</h1>
        <p>Con CrediSmart ves las cuotas y el costo total antes de aceptar, y cada pago queda con un recibo que puedes verificar.</p>
      </section>
      <section className="doors">
        <Card className="door">
          <h2>Si ya tienes un prestamista</h2>
          <p>Pide el enlace o el código QR de tu prestamista para llenar tu solicitud, o entra a tu portal para ver tus cuotas y reportar un pago.</p>
          <Link className="btn" to="/login">
            Entrar a mi portal
          </Link>
        </Card>
        <Card className="door">
          <h2>Quiero comparar ofertas</h2>
          <p>
            Publica qué necesitas y los prestamistas verificados de tu departamento te responden con su oferta, todas calculadas igual para que puedas compararlas. Solo le
            entregas tu DNI y tu dirección al prestamista que elijas. Hoy está en piloto con pocos prestamistas.
          </p>
          <div className="row">
            <Link className="btn" to="/credito/registro">
              Crear mi cuenta
            </Link>
            <Link className="btn secondary" to="/login?negocio=plataforma">
              Ya tengo cuenta
            </Link>
          </div>
        </Card>
      </section>
      <p className="notice info-box">Quien pide un crédito nunca paga nada a CrediSmart.</p>
    </PublicShell>
  );
}

/** Planes y complementos. Hoy no hay cobro automático: se dice con claridad. */
export function PlansPage() {
  const prices = usePlanPrices();
  return (
    <PublicShell>
      <section className="pub-hero">
        <h1>Planes para prestamistas</h1>
        <p>Elige según el tamaño de tu cartera. Los precios son mensuales y en dólares. Quien pide crédito nunca paga.</p>
      </section>
      <p className="notice info-box" role="note">
        <strong>Estado actual:</strong> el sistema ya aplica los límites de cada plan (préstamos abiertos y usuarios del equipo) y los módulos que tiene encendidos cada
        negocio. El cobro todavía no es automático: se paga por transferencia y CrediSmart confirma el pago.
      </p>
      <div className="lp-plans">
        {PLANS.map((plan) => (
          <PlanCard key={plan.id} plan={plan} price={prices.data?.[plan.id.toUpperCase() as LenderPlan]} heading="h2" />
        ))}
      </div>
      <PlanBuilder />
      <section>
        <h2 className="section-title">Complementos</h2>
        <ul className="steps">
          {ADD_ONS.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </section>
      <div>
        <Link className="btn accent" to="/prestamistas/solicitar">
          Solicitar acceso
        </Link>
      </div>
    </PublicShell>
  );
}

/** Formulario público: un prestamista pide acceso. No crea nada hasta que una persona lo verifique. */
export function LenderApplyPage() {
  const [form, setForm] = useState({
    businessName: "",
    businessType: "LENDER" as BusinessType,
    ownerName: "",
    email: "",
    phone: "",
    rtn: "",
    permitNumber: "",
    department: "",
    municipality: "",
    portfolioSize: "",
    notes: "",
    acceptTerms: false,
    website: "",
  });
  const [sent, setSent] = useState(false);
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((current) => ({ ...current, [key]: value }));

  const submit = useMutation({
    mutationFn: () =>
      api("/public/lender-applications", {
        method: "POST",
        body: {
          businessName: form.businessName,
          businessType: form.businessType,
          ownerName: form.ownerName,
          email: form.email,
          phone: form.phone,
          rtn: form.rtn || undefined,
          permitNumber: form.permitNumber || undefined,
          department: form.department,
          municipality: form.municipality || undefined,
          portfolioSize: form.portfolioSize || undefined,
          notes: form.notes || undefined,
          acceptTerms: form.acceptTerms,
          website: form.website,
        },
      }),
    onSuccess: () => setSent(true),
  });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    submit.mutate();
  }

  if (sent) {
    return (
      <PublicShell>
        <section className="card form-narrow stack" aria-live="polite">
          <h1>¡Recibimos tu solicitud!</h1>
          <p>
            Una persona de CrediSmart revisará los datos de <strong>{form.businessName}</strong> y te escribirá a <strong>{form.email}</strong>. Esto no es una aprobación: es el inicio de la revisión.
          </p>
          <div>
            <Link className="btn secondary" to="/">
              Volver al inicio
            </Link>
          </div>
        </section>
      </PublicShell>
    );
  }

  return (
    <PublicShell>
      <form className="card form-narrow stack" onSubmit={onSubmit} noValidate>
        <div>
          <h1>Solicitar acceso como prestamista</h1>
          <p className="muted">Cuéntanos de tu negocio. Revisamos cada solicitud antes de dar acceso.</p>
        </div>
        {submit.isError ? (
          <div className="notice danger" role="alert">
            {messageOf(submit.error)}
          </div>
        ) : null}
        <div className="form-grid">
          <Field label="Nombre de tu negocio">{(props) => <input {...props} value={form.businessName} maxLength={160} autoComplete="organization" onChange={(event) => set("businessName", event.target.value)} />}</Field>
          <Field label="¿Qué tipo de negocio es?" hint="Así el sistema usa las palabras de tu negocio.">
            {(props) => (
              <select {...props} value={form.businessType} onChange={(event) => set("businessType", event.target.value as BusinessType)}>
                {BUSINESS_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {BUSINESS_TYPE_LABELS[type]}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Tu nombre completo">{(props) => <input {...props} value={form.ownerName} maxLength={160} autoComplete="name" onChange={(event) => set("ownerName", event.target.value)} />}</Field>
          <Field label="Correo" hint="Con este correo entrarás al sistema.">
            {(props) => <input {...props} type="email" value={form.email} maxLength={190} autoComplete="email" onChange={(event) => set("email", event.target.value)} />}
          </Field>
          <Field label="Teléfono" hint="8 dígitos.">
            {(props) => <input {...props} inputMode="numeric" value={form.phone} autoComplete="tel-national" onChange={(event) => set("phone", phoneText(event.target.value))} />}
          </Field>
          <Field label="RTN (opcional)" hint="14 dígitos.">
            {(props) => <input {...props} inputMode="numeric" value={form.rtn} onChange={(event) => set("rtn", rtnText(event.target.value))} />}
          </Field>
          <Field label="Permiso municipal (opcional)">{(props) => <input {...props} value={form.permitNumber} maxLength={60} onChange={(event) => set("permitNumber", event.target.value)} />}</Field>
          <DepartmentField label="Departamento" value={form.department} onChange={(value) => set("department", value)} />
          <Field label="Municipio (opcional)">{(props) => <input {...props} value={form.municipality} maxLength={80} onChange={(event) => set("municipality", event.target.value)} />}</Field>
          <Field label="¿Cuántos préstamos llevas hoy? (opcional)" wide>
            {(props) => (
              <select {...props} value={form.portfolioSize} onChange={(event) => set("portfolioSize", event.target.value)}>
                <option value="">Prefiero no decirlo</option>
                {PORTFOLIO_SIZES.map((size) => (
                  <option key={size} value={size}>
                    {size}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="¿Algo más que debamos saber? (opcional)" wide>
            {(props) => <textarea {...props} rows={3} maxLength={1000} value={form.notes} onChange={(event) => set("notes", event.target.value)} />}
          </Field>
        </div>
        <HoneypotField value={form.website} onChange={(value) => set("website", value)} />
        <TermsConsent checked={form.acceptTerms} onChange={(checked) => set("acceptTerms", checked)} />
        <p className="muted">Los textos legales son un borrador pendiente de revisión por un abogado. CrediSmart no garantiza la legalidad de ningún prestamista.</p>
        <div>
          <Button type="submit" loading={submit.isPending}>
            Enviar solicitud
          </Button>
        </div>
      </form>
    </PublicShell>
  );
}

/** `/l/<prestamista>`: la puerta de entrada de un prestamista para sus clientes (enlace y QR que él comparte). */
export function LenderEntryPage() {
  const { slug = "" } = useParams();
  const brand = useLenderBrand(slug);
  const lender = useQuery({
    queryKey: ["apply", slug],
    queryFn: () => api<PublicFormView>(`/public/apply/${encodeURIComponent(slug)}`),
    retry: false,
  });

  if (lender.isPending) {
    return (
      <PublicShell>
        <Loading />
      </PublicShell>
    );
  }
  if (lender.isError) {
    const missing = lender.error instanceof ApiError && lender.error.status === 404;
    return (
      <PublicShell>
        <div className="notice danger" role="alert">
          {missing ? "Este enlace no existe o ya no está activo." : "No se pudo abrir esta página. Intenta de nuevo."}
        </div>
      </PublicShell>
    );
  }
  return (
    <PublicShell>
      <div style={brandStyle(brand.data?.color)}>
      <section className="pub-hero">
        {brand.data ? <LenderLogo slug={slug} name={brand.data.name} hasLogo={brand.data.hasLogo} height={72} /> : null}
        <h1>{lender.data.organizationName}</h1>
        <p>Pide tu préstamo o entra a tu portal. Verás tus cuotas y el costo total con claridad.</p>
        <div className="pub-hero-actions">
          <Link className="btn" to={`/aplicar/${encodeURIComponent(slug)}`}>
            Pedir un préstamo
          </Link>
          <Link className="btn secondary" to={`/login?negocio=${encodeURIComponent(slug)}`}>
            Ya soy cliente: entrar
          </Link>
        </div>
      </section>
      <p className="notice info-box">Este negocio usa CrediSmart como plataforma. El contrato es entre tú y {lender.data.organizationName}.</p>
      </div>
    </PublicShell>
  );
}

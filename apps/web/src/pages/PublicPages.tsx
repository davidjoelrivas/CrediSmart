import type { PublicFormView } from "@app/contracts";
import { PORTFOLIO_SIZES, formatCents, type LenderPlan, type PlanPricesView } from "@app/contracts";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { PublicShell } from "../components/PublicShell";
import { DepartmentField, HoneypotField, TermsConsent } from "../components/form-parts";
import { Badge, Button, Card, Field, Loading } from "../components/ui";
import { ApiError, api, messageOf } from "../lib/api";
import { phoneText, rtnText } from "../lib/input-filters";
import { ADD_ONS, PLANS } from "../lib/plans";
import { brandStyle, LenderLogo, useLenderBrand } from "../lib/brand";

/** Portada: dos puertas, una para quien presta y otra para quien necesita un crédito. */
export function LandingPage() {
  return (
    <PublicShell>
      <section className="pub-hero">
        <Badge tone="info">Hecho en Honduras, para prestamistas formales</Badge>
        <h1>El sistema del prestamista formal. El lugar donde pedir un crédito con costos claros.</h1>
        <p>
          CrediSmart ordena tu cartera, tus cobros y tu contabilidad, con recibos que cualquiera puede verificar. Y quien necesita un crédito ve
          siempre cuánto le va a costar de verdad.
        </p>
        <div className="pub-hero-actions">
          <Link className="btn" to="/prestamistas/solicitar">
            Soy prestamista: solicitar acceso
          </Link>
          <Link className="btn secondary" to="/credito">
            Necesito un crédito
          </Link>
        </div>
      </section>

      <section className="doors" aria-label="Elige tu puerta">
        <Card className="door">
          <h2>Soy prestamista</h2>
          <p className="muted">Deja el cuaderno y la calculadora.</p>
          <ul>
            <li>Sabes cuánto tienes, quién se atrasó y cuánto ganaste</li>
            <li>Recibos con código QR que prueban cada pago</li>
            <li>Contabilidad que cuadra sola y bitácora que nadie puede alterar</li>
            <li>Guía de riesgo que explica sus motivos y cobro sin internet</li>
          </ul>
          <Link className="btn" to="/prestamistas">
            Ver cómo funciona
          </Link>
        </Card>
        <Card className="door">
          <h2>Necesito un crédito</h2>
          <p className="muted">Sin sorpresas: ves el costo real antes de aceptar.</p>
          <ul>
            <li>Cuotas y costo total calculados siempre de la misma forma</li>
            <li>Recibos verificables y portal para ver tus cuotas</li>
            <li>Nunca pagas nada a CrediSmart</li>
          </ul>
          <Link className="btn secondary" to="/credito">
            Saber cómo pedirlo
          </Link>
        </Card>
      </section>

      <section>
        <h2 className="section-title">Lo que ya funciona hoy</h2>
        <div className="grid-3">
          <Card title="Cartera y cobros">Préstamos, cuotas, mora, promesas de pago y la ruta del día para quien cobra.</Card>
          <Card title="Dinero que cuadra">Contabilidad de partida doble automática: capital, intereses y mora siempre coinciden.</Card>
          <Card title="Confianza verificable">Cada recibo lleva un QR que dice «Recibo auténtico». Los pagos no se editan: se corrigen con un reverso.</Card>
          <Card title="Cobradores con su cartera">Cada cobrador ve solo sus clientes y sus cobros; el dueño ve los resultados de cada uno.</Card>
          <Card title="Tu marca en cada papel">Tu logo y tu color en la página de tus clientes, en los recibos y en el contrato.</Card>
          <Card title="Constancia que controla el cliente">Quien paga bien puede llevar una constancia con código verificable. Él decide a quién se la muestra.</Card>
          <Card title="Acceso seguro">Verificación en dos pasos con tu app autenticadora y una bitácora que nadie puede alterar.</Card>
          <Card title="Conectado con tu contabilidad">Claves de solo lectura para que tu programa o tu hoja de cálculo lean tus datos, sin teléfonos ni direcciones.</Card>
          <Card title="Comprobantes que se leen solos">Sube la foto de una transferencia y el sistema sugiere monto, fecha y referencia; tú confirmas.</Card>
        </div>
      </section>

      <section className="stack">
        <h2 className="section-title">Planes para prestamistas</h2>
        <p className="muted">Desde un plan de prueba hasta varias sucursales. Los precios se confirman con los primeros prestamistas.</p>
        <div>
          <Link className="btn secondary" to="/planes">
            Ver los planes
          </Link>
        </div>
      </section>
    </PublicShell>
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
          <Link className="btn" to="/prestamistas/solicitar">
            Solicitar acceso
          </Link>
          <Link className="btn secondary" to="/planes">
            Ver planes
          </Link>
        </div>
      </section>
      <section>
        <h2 className="section-title">Cómo entras</h2>
        <ol className="steps">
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

/** Planes y complementos. Hoy no hay cobro ni límites automáticos: se dice con claridad. */
export function PlansPage() {
  // Los precios los fija la plataforma; mientras un plan no tenga precio, se dice «a confirmar».
  const prices = useQuery({ queryKey: ["plan-prices"], queryFn: () => api<{ prices: PlanPricesView }>("/public/plan-prices"), select: (data) => data.prices, retry: false });
  const priceOf = (id: string): number | null => prices.data?.[id.toUpperCase() as LenderPlan] ?? null;
  return (
    <PublicShell>
      <section className="pub-hero">
        <h1>Planes para prestamistas</h1>
        <p>Elige según el tamaño de tu cartera. Quien pide crédito nunca paga.</p>
      </section>
      <p className="notice info-box" role="note">
        <strong>Estado actual:</strong> el sistema ya aplica los límites de cada plan (préstamos abiertos y usuarios del equipo). Hoy todos los planes incluyen todas
        las funciones, el cobro todavía no es automático y los precios se confirman con los prestamistas piloto.
      </p>
      <div className="plans">
        {PLANS.map((plan) => (
          <Card key={plan.id} className={`plan${plan.highlight ? " highlight" : ""}`}>
            <h2>{plan.name}</h2>
            <p className="muted">{plan.forWhom}</p>
            <p>
              <strong>{plan.loans}</strong>
              <br />
              {plan.users}
            </p>
            <ul>
              {plan.features.map((feature) => (
                <li key={feature}>{feature}</li>
              ))}
            </ul>
            {priceOf(plan.id) !== null ? (
              <p className="plan-price">{priceOf(plan.id) === 0 ? <strong>Gratis</strong> : <><strong>{formatCents(priceOf(plan.id)!)}</strong> al mes</>}</p>
            ) : (
              <Badge tone="neutral">Precio: a confirmar</Badge>
            )}
          </Card>
        ))}
      </div>
      <section>
        <h2 className="section-title">Complementos</h2>
        <ul className="steps">
          {ADD_ONS.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </section>
      <div>
        <Link className="btn" to="/prestamistas/solicitar">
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

import { FREQUENCIES, INTEREST_METHODS, formatCents, formatUsd, type LoanDefaultsView, type MySubscriptionView, type PlanUsageView, type SubscriptionInvoiceView, type SettingsView, type UpdateSettingsRequest } from "@app/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Badge, Button, Card, ErrorNotice, Field, Loading, PageHead, useToast } from "../components/ui";
import { api } from "../lib/api";
import { FREQUENCY_LABELS, INTEREST_METHOD_LABELS, formatDate } from "../lib/format";
import { bpToPercentInput, centsToInput, parseLempiras, parsePercentToBp } from "../lib/money-input";
import { decimalText, integerText, phoneText, rtnText } from "../lib/input-filters";
import { ApiKeysCard } from "../components/api-keys";
import { BrandingCard } from "../components/branding";
import { BusinessNameCard, MySystemCard, ShareMyLinkCard } from "../components/my-system";
import { useAuth } from "../lib/auth";
import { NoticeState, PayHere, ReportPaymentModal, useMyNotices } from "../components/subscription-payments";

const LATE_FEE_LABELS: Record<LoanDefaultsView["lateFee"]["type"], string> = {
  NONE: "Sin mora",
  PERCENT_OF_OVERDUE: "Porcentaje de lo vencido",
  PERCENT_PER_DAY: "Porcentaje por cada día de atraso",
  FIXED_PER_DAY: "Monto fijo por cada día de atraso",
};

interface Form {
  name: string;
  rtn: string;
  permitNumber: string;
  address: string;
  phone: string;
  aprCap: string;
  /** Mayor parte del capital permitida en un solo deudor, en %. Vacío = sin límite. */
  maxConcentration: string;
  /** Días mínimos de desembolsos que debe cubrir la caja. Vacío = sin límite. */
  minLiquidityDays: string;
  useDefaults: boolean;
  rate: string;
  ratePeriod: LoanDefaultsView["ratePeriod"];
  paymentFrequency: LoanDefaultsView["paymentFrequency"];
  installments: string;
  interestMethod: LoanDefaultsView["interestMethod"];
  lateFeeType: LoanDefaultsView["lateFee"]["type"];
  lateFeeValue: string;
  graceDays: string;
}

function formOf(settings: SettingsView): Form {
  const defaults = settings.loanDefaults;
  const lateFee = defaults?.lateFee ?? { type: "NONE" as const };
  return {
    name: settings.name,
    rtn: settings.rtn ?? "",
    permitNumber: settings.permitNumber ?? "",
    address: settings.address ?? "",
    phone: settings.phone ?? "",
    aprCap: settings.aprCapBp === null ? "" : bpToPercentInput(settings.aprCapBp),
    maxConcentration: settings.riskLimits?.maxConcentrationBp == null ? "" : bpToPercentInput(settings.riskLimits.maxConcentrationBp),
    minLiquidityDays: settings.riskLimits?.minLiquidityDays == null ? "" : String(settings.riskLimits.minLiquidityDays),
    useDefaults: defaults !== null,
    rate: defaults ? bpToPercentInput(defaults.rateBp) : "5",
    ratePeriod: defaults?.ratePeriod ?? "MONTHLY",
    paymentFrequency: defaults?.paymentFrequency ?? "BIWEEKLY",
    installments: String(defaults?.installments ?? 4),
    interestMethod: defaults?.interestMethod ?? "FLAT",
    lateFeeType: lateFee.type,
    lateFeeValue: lateFee.type === "NONE" ? "" : lateFee.type === "FIXED_PER_DAY" ? centsToInput(lateFee.amountCents) : bpToPercentInput(lateFee.rateBp),
    graceDays: String(defaults?.graceDays ?? 0),
  };
}

function lateFeeOf(form: Form): LoanDefaultsView["lateFee"] | null {
  if (form.lateFeeType === "NONE") {
    return { type: "NONE" };
  }
  if (form.lateFeeType === "FIXED_PER_DAY") {
    const cents = parseLempiras(form.lateFeeValue);
    return cents && cents > 0 ? { type: "FIXED_PER_DAY", amountCents: cents } : null;
  }
  const bp = parsePercentToBp(form.lateFeeValue);
  return bp === null ? null : { type: form.lateFeeType, rateBp: bp };
}

/** Convierte el formulario en la solicitud; devuelve un texto con el problema si algo no es válido. */
export function requestOf(form: Form): UpdateSettingsRequest | string {
  let aprCapBp: number | null = null;
  if (form.aprCap.trim() !== "") {
    aprCapBp = parsePercentToBp(form.aprCap);
    if (aprCapBp === null || aprCapBp < 100) {
      return "El tope legal debe ser un porcentaje válido (por ejemplo 60).";
    }
  }
  let maxConcentrationBp: number | null = null;
  if (form.maxConcentration.trim() !== "") {
    maxConcentrationBp = parsePercentToBp(form.maxConcentration);
    if (maxConcentrationBp === null || maxConcentrationBp < 100 || maxConcentrationBp > 10_000) {
      return "El límite por deudor debe ser un porcentaje entre 1 y 100 (por ejemplo 30).";
    }
  }
  let minLiquidityDays: number | null = null;
  if (form.minLiquidityDays.trim() !== "") {
    minLiquidityDays = Number(form.minLiquidityDays);
    if (!Number.isInteger(minLiquidityDays) || minLiquidityDays < 1 || minLiquidityDays > 365) {
      return "Los días mínimos de caja deben ser un número entero de 1 a 365 (por ejemplo 7).";
    }
  }
  let loanDefaults: LoanDefaultsView | null = null;
  if (form.useDefaults) {
    const rateBp = parsePercentToBp(form.rate);
    const installments = Number(form.installments);
    const graceDays = Number(form.graceDays);
    const lateFee = lateFeeOf(form);
    if (rateBp === null || !Number.isInteger(installments) || installments < 1 || installments > 360 || !Number.isInteger(graceDays) || graceDays < 0 || graceDays > 60 || !lateFee) {
      return "Revisa los valores iniciales del préstamo: tasa, cuotas, mora y días de gracia deben ser válidos.";
    }
    loanDefaults = { rateBp, ratePeriod: form.ratePeriod, paymentFrequency: form.paymentFrequency, installments, interestMethod: form.interestMethod, lateFee, graceDays };
  }
  return {
    name: form.name,
    rtn: form.rtn || undefined,
    permitNumber: form.permitNumber || undefined,
    address: form.address || undefined,
    phone: form.phone || undefined,
    aprCapBp,
    loanDefaults,
    riskLimits: maxConcentrationBp === null && minLiquidityDays === null ? null : { maxConcentrationBp, minLiquidityDays },
  };
}

/** El dueño cambia los datos de su negocio, el tope legal de la tasa y los valores con que se abre un préstamo nuevo. */
export function SettingsPage() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const { can } = useAuth();
  const settings = useQuery({
    queryKey: ["settings"],
    queryFn: () => api<{ settings: SettingsView }>("/settings"),
    select: (data) => data.settings,
  });
  const [form, setForm] = useState<Form | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    if (settings.data && form === null) {
      setForm(formOf(settings.data));
    }
  }, [settings.data, form]);

  const save = useMutation({
    mutationFn: (body: UpdateSettingsRequest) => api<{ settings: SettingsView }>("/settings", { method: "PUT", body }),
    onSuccess: (data) => {
      queryClient.setQueryData(["settings"], data);
      void queryClient.invalidateQueries({ queryKey: ["loan-defaults"] });
      // Los límites de alerta cambian lo que muestra el tablero: que no se quede con los avisos de antes.
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      setForm(formOf(data.settings));
      toast("Configuración guardada.");
    },
  });

  if (settings.isPending || form === null) {
    return settings.isError ? <ErrorNotice error={settings.error} /> : <Loading />;
  }
  const set = (patch: Partial<Form>) => setForm({ ...form, ...patch });

  function submit(event: FormEvent) {
    event.preventDefault();
    const request = requestOf(form!);
    if (typeof request === "string") {
      setProblem(request);
      return;
    }
    setProblem(null);
    save.mutate(request);
  }

  // El botón de guardar está arriba pero guarda el formulario de abajo (atributo form). Las tarjetas con sus propias ventanas (plan,
  // suscripción y marca) quedan FUERA del formulario: un formulario dentro de otro enviaría los dos.
  return (
    <div className="stack">
      <PageHead title="Configuración" subtitle="Los datos de tu negocio y cómo se abre un préstamo nuevo.">
        <Button type="submit" form="ajustes-del-negocio" variant="accent" loading={save.isPending}>
          Guardar cambios
        </Button>
      </PageHead>
      {problem ? <div className="notice danger">{problem}</div> : null}
      <MySystemCard />
      <ShareMyLinkCard />
      <PlanCard />
      <SubscriptionCard />
      {can("branding:manage") ? <BusinessNameCard /> : null}
      {can("branding:manage") ? <BrandingCard /> : null}
      {can("integrations:manage") ? <ApiKeysCard /> : null}
      <form id="ajustes-del-negocio" className="stack" onSubmit={submit}>
      {save.isError ? <ErrorNotice error={save.error} /> : null}

      <Card title="Datos de tu negocio">
        <p className="muted small">Salen impresos en el contrato, el pagaré y los recibos que entregas.</p>
        <div className="form-grid">
          <Field label="Nombre del negocio" wide>
            {(props) => <input {...props} value={form.name} maxLength={160} onChange={(event) => set({ name: event.target.value })} />}
          </Field>
          <Field label="RTN" hint="14 dígitos, con o sin guiones">
            {(props) => <input {...props} inputMode="numeric" value={form.rtn} maxLength={16} onChange={(event) => set({ rtn: rtnText(event.target.value) })} />}
          </Field>
          <Field label="Permiso municipal (número)">
            {(props) => <input {...props} value={form.permitNumber} maxLength={60} onChange={(event) => set({ permitNumber: event.target.value })} />}
          </Field>
          <Field label="Dirección" wide>
            {(props) => <input {...props} value={form.address} maxLength={300} onChange={(event) => set({ address: event.target.value })} />}
          </Field>
          <Field label="Teléfono" hint="8 dígitos">
            {(props) => <input {...props} inputMode="tel" value={form.phone} maxLength={9} onChange={(event) => set({ phone: phoneText(event.target.value) })} />}
          </Field>
        </div>
      </Card>

      <Card title="Tope legal de la tasa">
        <p className="muted small">
          Si la tasa efectiva anual (TEA) de un préstamo pasa de este porcentaje, el sistema te avisa y te pide confirmar con un motivo, que queda en la bitácora. No bloquea: la decisión legal es tuya. Déjalo vacío si no
          quieres tope. Confirma con tu abogado cuál aplica a tu caso.
        </p>
        <div className="form-grid">
          <Field label="Tope de la TEA (%)" hint="Por ejemplo 60. Vacío = sin tope">
            {(props) => <input {...props} inputMode="decimal" value={form.aprCap} onChange={(event) => set({ aprCap: decimalText(event.target.value) })} />}
          </Field>
        </div>
      </Card>

      <Card title="Alertas del tablero">
        <p className="muted small">
          Define tus límites y el tablero te avisa cuando se pasen. Son solo avisos: no bloquean ningún préstamo ni pago. Déjalos vacíos si no quieres alertas.
        </p>
        <div className="form-grid">
          <Field label="Máximo en una sola persona (%)" hint="Por ejemplo 30: avisa si un deudor tiene más del 30 % de tu capital">
            {(props) => <input {...props} inputMode="decimal" value={form.maxConcentration} onChange={(event) => set({ maxConcentration: decimalText(event.target.value) })} />}
          </Field>
          <Field label="Días mínimos de caja" hint="Por ejemplo 7: avisa si tu caja cubre menos de 7 días de desembolsos">
            {(props) => <input {...props} inputMode="numeric" value={form.minLiquidityDays} onChange={(event) => set({ minLiquidityDays: integerText(event.target.value, 3) })} />}
          </Field>
        </div>
      </Card>

      <Card title="Cómo se abre un préstamo nuevo">
        <label style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8 }}>
          <input type="checkbox" checked={form.useDefaults} onChange={(event) => set({ useDefaults: event.target.checked })} />
          Usar mis propios valores iniciales
        </label>
        <p className="muted small">Solo adelantan lo que se escribe al crear un préstamo. Cada préstamo guarda sus condiciones y los que ya existen no cambian.</p>
        {form.useDefaults ? (
          <div className="form-grid">
            <Field label="Tasa (%)">
              {(props) => <input {...props} inputMode="decimal" value={form.rate} onChange={(event) => set({ rate: decimalText(event.target.value) })} />}
            </Field>
            <Field label="La tasa es">
              {(props) => (
                <select {...props} value={form.ratePeriod} onChange={(event) => set({ ratePeriod: event.target.value as Form["ratePeriod"] })}>
                  {FREQUENCIES.map((value) => (
                    <option key={value} value={value}>
                      {FREQUENCY_LABELS[value]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Se paga">
              {(props) => (
                <select {...props} value={form.paymentFrequency} onChange={(event) => set({ paymentFrequency: event.target.value as Form["paymentFrequency"] })}>
                  {FREQUENCIES.map((value) => (
                    <option key={value} value={value}>
                      {FREQUENCY_LABELS[value]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Cuotas">
              {(props) => <input {...props} inputMode="numeric" value={form.installments} onChange={(event) => set({ installments: integerText(event.target.value, 3) })} />}
            </Field>
            <Field label="Cálculo del interés">
              {(props) => (
                <select {...props} value={form.interestMethod} onChange={(event) => set({ interestMethod: event.target.value as Form["interestMethod"] })}>
                  {INTEREST_METHODS.map((value) => (
                    <option key={value} value={value}>
                      {INTEREST_METHOD_LABELS[value]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Mora">
              {(props) => (
                <select {...props} value={form.lateFeeType} onChange={(event) => set({ lateFeeType: event.target.value as Form["lateFeeType"] })}>
                  {(Object.keys(LATE_FEE_LABELS) as Array<keyof typeof LATE_FEE_LABELS>).map((value) => (
                    <option key={value} value={value}>
                      {LATE_FEE_LABELS[value]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            {form.lateFeeType !== "NONE" ? (
              <Field label={form.lateFeeType === "FIXED_PER_DAY" ? "Monto por día (L)" : "Porcentaje (%)"}>
                {(props) => <input {...props} inputMode="decimal" value={form.lateFeeValue} onChange={(event) => set({ lateFeeValue: decimalText(event.target.value, 9) })} />}
              </Field>
            ) : null}
            <Field label="Días de gracia" hint="Antes de cobrar mora">
              {(props) => <input {...props} inputMode="numeric" value={form.graceDays} onChange={(event) => set({ graceDays: integerText(event.target.value, 2) })} />}
            </Field>
          </div>
        ) : null}
      </Card>

      <Card title="Cuentas para recibir pagos">
        <p className="muted small">
          Las cuentas donde tus clientes depositan se administran en <Link to="/usuarios">Equipo</Link>.
        </p>
      </Card>
      </form>
    </div>
  );
}

/** El plan del prestamista: los límites que el sistema aplica y cuánto usa hoy. El cobro todavía es manual. */
function PlanCard() {
  const plan = useQuery({ queryKey: ["plan"], queryFn: () => api<{ plan: PlanUsageView }>("/plan"), select: (data) => data.plan });
  if (plan.isPending) return null;
  if (plan.isError) return <ErrorNotice error={plan.error} />;
  const usage = (used: number, max: number | null, what: string) => (max === null ? `${used} ${what} (sin tope)` : `${used} de ${max} ${what}`);
  const full = (used: number, max: number | null) => max !== null && used >= max;
  const { data } = plan;
  return (
    <Card title={`Tu plan: ${data.planName}`}>
      <ul className="plan-usage">
        <li className={full(data.openLoans, data.maxOpenLoans) ? "full" : ""}>{usage(data.openLoans, data.maxOpenLoans, "préstamos abiertos (por firmar o activos)")}</li>
        <li className={full(data.staffUsers, data.maxStaffUsers) ? "full" : ""}>{usage(data.staffUsers, data.maxStaffUsers, (data.maxStaffUsers ?? data.staffUsers) === 1 ? "usuario del equipo" : "usuarios del equipo")}</li>
      </ul>
      <p className="muted">
        Al llegar al límite, el sistema no deja abrir más préstamos ni agregar personas al equipo; lo que ya tienes sigue funcionando. Para cambiar de plan, pídelo a CrediSmart. <Link to="/planes">Ver los planes</Link>
      </p>
    </Card>
  );
}

/** La suscripción del prestamista: cuánto cuesta su plan, cuánto debe y sus últimas facturas. */
function SubscriptionCard() {
  const [reporting, setReporting] = useState<SubscriptionInvoiceView | null>(null);
  const notices = useMyNotices();
  const subscription = useQuery({ queryKey: ["billing"], queryFn: () => api<{ subscription: MySubscriptionView }>("/billing"), select: (data) => data.subscription });
  if (subscription.isPending) return null;
  if (subscription.isError) return <ErrorNotice error={subscription.error} />;
  const data = subscription.data;
  return (
    <Card title="Mi suscripción">
      <p>
        {data.plan === null
          ? "Eres prestamista piloto: por ahora no se te factura."
          : data.billingModel === "MODULES"
            ? data.monthlyPriceCents === null
              ? "Pagas por módulos: falta fijar el precio del núcleo o de un módulo que usas."
              : `Pagas por módulos: ${formatUsd(data.monthlyPriceCents)} al mes.`
            : data.monthlyPriceCents === null
            ? `Plan ${data.planName}: precio por confirmar.`
            : data.monthlyPriceCents === 0
              ? `Plan ${data.planName}: gratis.`
              : `Plan ${data.planName}: ${formatUsd(data.monthlyPriceCents)} al mes.`}
      </p>
      {data.monthlyLines ? (
        <ul className="muted" aria-label="Detalle del cobro mensual">
          {data.monthlyLines.map((line) => (
            <li key={line.key}>
              {line.label}: {formatUsd(line.cents)}
            </li>
          ))}
        </ul>
      ) : null}
      {data.overdueCount > 0 ? (
        <div className="notice danger" role="alert">
          Tienes {data.overdueCount === 1 ? "una factura vencida" : `${data.overdueCount} facturas vencidas`}. Paga a una de las cuentas de abajo y avisa tu pago.
        </div>
      ) : data.dueCents > 0 ? (
        <p>
          Saldo pendiente: <strong>{formatUsd(data.dueCents)}</strong>
        </p>
      ) : null}
      {data.dueCents > 0 ? <PayHere /> : null}
      {data.invoices.length > 0 ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Mes</th>
                <th className="num">Monto</th>
                <th>Vence</th>
                <th>Estado</th>
                <th>
                  <span className="sr-only">Aviso de pago</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {data.invoices.map((invoice) => (
                <tr key={invoice.id}>
                  <td>{invoice.period}</td>
                  <td className="num">{formatUsd(invoice.amountCents)}</td>
                  <td>{formatDate(invoice.dueOn)}</td>
                  <td>
                    <Badge tone={invoice.status === "PAID" ? "ok" : invoice.overdue ? "danger" : invoice.status === "VOID" ? "neutral" : "warn"}>
                      {invoice.overdue ? "Vencida" : invoice.status === "PAID" ? "Pagada" : invoice.status === "VOID" ? "Anulada" : "Pendiente"}
                    </Badge>
                  </td>
                  <td>
                    {invoice.status === "PENDING" ? (
                      (() => {
                        const latest = notices.data?.find((notice) => notice.invoiceId === invoice.id);
                        return latest?.status === "PENDING" ? (
                          <NoticeState notice={latest} />
                        ) : (
                          <>
                            {latest ? <NoticeState notice={latest} /> : null}{" "}
                            <Button variant="secondary" small onClick={() => setReporting(invoice)}>
                              Ya pagué
                            </Button>
                          </>
                        );
                      })()
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {reporting ? <ReportPaymentModal invoice={reporting} onClose={() => setReporting(null)} /> : null}
    </Card>
  );
}

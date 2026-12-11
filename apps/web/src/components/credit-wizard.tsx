import {
  CREDIT_KIND_LABELS,
  EMPLOYMENT_LABELS,
  EMPLOYMENT_TYPES,
  FREQUENCIES,
  INCOME_LABELS,
  INCOME_RANGES,
  PURPOSE_CATEGORIES,
  PURPOSE_LABELS,
  TENURES,
  TENURE_LABELS,
  formatCents,
  requestGaps,
  type ApplicantProfile,
  type CreditKind,
  type EmploymentType,
  type Frequency,
  type IncomeRange,
  type MarketCostView,
  type PurposeCategory,
  type Tenure,
} from "@app/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";
import { api, messageOf } from "../lib/api";
import { FREQUENCY_LABELS, formatBp } from "../lib/format";
import { integerText } from "../lib/input-filters";
import { parseLempiras } from "../lib/money-input";
import { DepartmentField } from "./form-parts";
import { Badge, Button, Card, Field, MoneyInput, useToast } from "./ui";

/** «6 cuotas quincenales». */
export const PLURAL: Record<string, string> = { WEEKLY: "semanales", BIWEEKLY: "quincenales", MONTHLY: "mensuales" };

// ---------------------------------------------------------------------------------------------------------------
// Borrador: lo que la persona escribió en la calculadora de la portada llega al asistente, aunque cree su cuenta en medio.
// ---------------------------------------------------------------------------------------------------------------

const DRAFT_KEY = "credismart.solicitud";

export interface CreditDraft {
  kind: CreditKind;
  amount: string;
  installments: string;
  paymentFrequency: Frequency;
}

export function saveCreditDraft(draft: CreditDraft): void {
  try {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // Sin almacenamiento (modo privado estricto): el asistente empieza vacío, nada más.
  }
}

function readCreditDraft(): Partial<CreditDraft> {
  try {
    const raw = sessionStorage.getItem(DRAFT_KEY);
    return raw ? (JSON.parse(raw) as Partial<CreditDraft>) : {};
  } catch {
    return {};
  }
}

function clearCreditDraft(): void {
  try {
    sessionStorage.removeItem(DRAFT_KEY);
  } catch {
    // nada que limpiar
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Cuánto costaría (ofertas reales del mercado, mismo motor de cuotas)
// ---------------------------------------------------------------------------------------------------------------

/** Espera a que la persona deje de escribir antes de preguntar (la calculadora pública tiene límite de consultas). */
function useDebounced<T>(value: T, delay = 400): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

export function useMarketCost(input: { kind: CreditKind; amountCents: number | null; installments: number; paymentFrequency: Frequency; department?: string }) {
  const query = useDebounced(input);
  const valid = query.amountCents !== null && query.amountCents >= 50_000 && query.amountCents <= 500_000_000 && query.installments >= 1 && query.installments <= 52;
  const params = new URLSearchParams({
    kind: query.kind,
    amountCents: String(query.amountCents ?? 0),
    installments: String(query.installments),
    paymentFrequency: query.paymentFrequency,
  });
  if (query.department) params.set("department", query.department);
  return useQuery({
    queryKey: ["public", "market-cost", params.toString()],
    queryFn: () => api<{ cost: MarketCostView }>(`/public/market-cost?${params.toString()}`),
    select: (data) => data.cost,
    enabled: valid,
    staleTime: 60_000,
    retry: false,
  });
}

/** El rango de lo que costaría, con la advertencia de comparar. Si hay pocas ofertas reales, lo dice en vez de inventar. */
export function MarketCostEstimate({ cost, pending }: { cost: MarketCostView | undefined; pending: boolean }) {
  if (pending && !cost) {
    return <p className="small muted" aria-live="polite">Calculando con ofertas reales…</p>;
  }
  if (!cost) return null;
  if (!cost.totalToPay || !cost.installment || !cost.aprBp) {
    return (
      <p className="small muted" aria-live="polite">
        Todavía hay pocas ofertas reales para estimar el costo. Publica tu solicitud y compara lo que te ofrezcan: el sistema calcula el costo real de cada una, igual para todas.
      </p>
    );
  }
  // Cada monto en una sola línea: que «L» no quede arriba y la cifra abajo.
  const money = (cents: number) => <span className="money-nowrap">{formatCents(cents)}</span>;
  return (
    <div className="notice info-box" aria-live="polite">
      <p style={{ margin: 0 }}>
        Con las condiciones de <strong>{cost.sample} ofertas reales</strong> del mercado, pagarías en total entre <strong>{money(cost.totalToPay.minCents)}</strong> y{" "}
        <strong>{money(cost.totalToPay.maxCents)}</strong> (lo más común: {money(cost.totalToPay.medianCents)}), con cuotas de {money(cost.installment.minCents)} a{" "}
        {money(cost.installment.maxCents)}.
      </p>
      <p className="small" style={{ margin: "6px 0 0" }}>
        Costo real al año (TEA): de {formatBp(cost.aprBp.min)} a {formatBp(cost.aprBp.max)}. Es una referencia, no una oferta: compara antes de firmar.
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Lo que el negocio ve de la persona: su situación por rangos y lo que le falta a la solicitud
// ---------------------------------------------------------------------------------------------------------------

/** Su situación por rangos. «Para qué» no se repite aquí: la tabla del mercado ya lo muestra arriba. */
export function ProfileSummary({ profile }: { profile: ApplicantProfile | null }) {
  if (!profile) return <p className="small muted">Sin datos de su situación (solicitud anterior al asistente).</p>;
  const facts: Array<[string, string]> = [
    ["Ingresos", `${EMPLOYMENT_LABELS[profile.employment]} · ${TENURE_LABELS[profile.tenure]}`],
    ["Ingreso al mes", INCOME_LABELS[profile.incomeRange]],
    ["Otras deudas", profile.hasOtherDebts ? (profile.otherDebtsMonthlyCents ? `Sí, ${formatCents(profile.otherDebtsMonthlyCents)} al mes` : "Sí") : "No"],
    ["Dependientes", String(profile.dependents)],
    ["Fiador", profile.canProvideGuarantor ? "Puede presentar" : "No tiene"],
  ];
  return (
    <dl className="offer-facts">
      {facts.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** «Le falta: identidad sin verificar, sin constancia…». Ayuda a decidir; no aprueba ni rechaza a nadie. */
export function RequestGaps({ identityVerified, hasCertificate, profile }: { identityVerified: boolean; hasCertificate: boolean; profile: ApplicantProfile | null }) {
  const gaps = requestGaps({ identityVerified, hasCertificate, hasProfile: profile !== null, canProvideGuarantor: profile?.canProvideGuarantor ?? false });
  return gaps.length === 0 ? (
    <Badge tone="ok">Solicitud completa</Badge>
  ) : (
    <p className="small muted" style={{ margin: "4px 0 0" }}>
      Le falta: {gaps.join(" · ").toLowerCase()}
    </p>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// WhatsApp (enlaces wa.me con el mensaje armado; sin la API de Meta)
// ---------------------------------------------------------------------------------------------------------------

export function shareRequestLink(input: { kind: CreditKind; itemDescription: string | null; amountCents: number; installments: number; paymentFrequency: Frequency; department: string }): string {
  const what = input.kind === "ITEM" ? `«${input.itemDescription}» a plazos (unos ${formatCents(input.amountCents)})` : `un crédito de ${formatCents(input.amountCents)}`;
  const message =
    `Hola. Publiqué en CrediSmart que busco ${what} en ${input.installments} cuotas ${PLURAL[input.paymentFrequency]}, en ${input.department}. ` +
    `Si tienes un negocio verificado en CrediSmart, puedes enviarme tu oferta desde tu panel. ¿No estás todavía? Entra aquí: ${window.location.origin}/prestamistas`;
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}

export function shareBusinessLink(input: { businessName: string; slug: string; loans: string }): string {
  const message =
    `${input.businessName} ya está en CrediSmart: pide tu ${input.loans.toLowerCase()} desde el teléfono, mira tus cuotas y recibe un recibo con QR por cada pago. ` +
    `Entra aquí: ${window.location.origin}/l/${input.slug}`;
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}

// ---------------------------------------------------------------------------------------------------------------
// El asistente de 4 pasos
// ---------------------------------------------------------------------------------------------------------------

interface WizardForm {
  kind: CreditKind;
  itemDescription: string;
  amount: string;
  installments: string;
  paymentFrequency: Frequency;
  purposeCategory: PurposeCategory | "";
  purpose: string;
  employment: EmploymentType | "";
  tenure: Tenure | "";
  incomeRange: IncomeRange | "";
  hasOtherDebts: "" | "yes" | "no";
  otherDebtsMonthly: string;
  dependents: string;
  canProvideGuarantor: "" | "yes" | "no";
  department: string;
  municipality: string;
  consent: boolean;
}

const STEPS = ["Qué necesitas", "Para qué", "Tu situación", "Tu zona y envío"] as const;

function initialForm(): WizardForm {
  const draft = readCreditDraft();
  return {
    kind: draft.kind === "ITEM" ? "ITEM" : "MONEY",
    itemDescription: "",
    amount: draft.amount ?? "",
    installments: draft.installments ?? "6",
    paymentFrequency: draft.paymentFrequency ?? "BIWEEKLY",
    purposeCategory: "",
    purpose: "",
    employment: "",
    tenure: "",
    incomeRange: "",
    hasOtherDebts: "",
    otherDebtsMonthly: "",
    dependents: "0",
    canProvideGuarantor: "",
    department: "",
    municipality: "",
    consent: false,
  };
}

/** Qué falta en un paso, en palabras (null = se puede seguir). */
export function stepProblem(step: number, form: WizardForm): string | null {
  if (step === 0) {
    if (form.kind === "ITEM" && form.itemDescription.trim().length < 3) return "Escribe qué artículo necesitas.";
    const cents = parseLempiras(form.amount);
    if (cents === null || cents < 50_000) return form.kind === "ITEM" ? "Escribe el precio aproximado del artículo (desde L 500)." : "Escribe cuánto necesitas (desde L 500).";
    const installments = Number(form.installments || 0);
    if (installments < 1 || installments > 52) return "Las cuotas deben ser de 1 a 52.";
  }
  if (step === 1 && form.purposeCategory === "") return "Elige para qué es.";
  if (step === 2) {
    if (form.employment === "" || form.tenure === "" || form.incomeRange === "") return "Elige cómo obtienes tus ingresos, desde cuándo y cuánto ganas al mes (aproximado).";
    if (form.hasOtherDebts === "") return "Dinos si tienes otras deudas.";
    if (form.hasOtherDebts === "yes" && form.otherDebtsMonthly.trim() !== "" && parseLempiras(form.otherDebtsMonthly) === null) return "Escribe la cuota de tus otras deudas como un monto.";
    if (form.canProvideGuarantor === "") return "Dinos si puedes presentar un fiador.";
  }
  if (step === 3) {
    if (form.department === "") return "Elige tu departamento.";
    if (!form.consent) return "Para publicar, acepta que un resumen lo vean los negocios verificados de tu departamento.";
  }
  return null;
}

function bodyOf(form: WizardForm) {
  const otherDebts = form.hasOtherDebts === "yes" && form.otherDebtsMonthly.trim() !== "" ? parseLempiras(form.otherDebtsMonthly) : null;
  return {
    kind: form.kind,
    itemDescription: form.kind === "ITEM" ? form.itemDescription.trim() : undefined,
    amountCents: parseLempiras(form.amount) ?? 0,
    installments: Number(form.installments || 0),
    paymentFrequency: form.paymentFrequency,
    purpose: form.purpose.trim() || undefined,
    department: form.department,
    municipality: form.municipality.trim() || undefined,
    consent: form.consent,
    profile: {
      purposeCategory: form.purposeCategory,
      employment: form.employment,
      tenure: form.tenure,
      incomeRange: form.incomeRange,
      hasOtherDebts: form.hasOtherDebts === "yes",
      otherDebtsMonthlyCents: otherDebts,
      dependents: Number(form.dependents || 0),
      canProvideGuarantor: form.canProvideGuarantor === "yes",
    },
  };
}

function Choice<T extends string>({ name, value, options, labels, onChange }: { name: string; value: T | ""; options: readonly T[]; labels: Record<T, string>; onChange: (value: T) => void }) {
  return (
    <fieldset className="choice-group">
      <legend>{name}</legend>
      {options.map((option) => (
        <label key={option} className={`choice${value === option ? " selected" : ""}`}>
          <input type="radio" name={name} value={option} checked={value === option} onChange={() => onChange(option)} /> {labels[option]}
        </label>
      ))}
    </fieldset>
  );
}

const YES_NO = ["yes", "no"] as const;
const YES_NO_LABELS: Record<(typeof YES_NO)[number], string> = { yes: "Sí", no: "No" };

/** Publicar una solicitud en 4 pasos. Las preguntas orientan al negocio; ninguna respuesta aprueba ni rechaza a nadie. */
export function CreditWizard() {
  const client = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState<WizardForm>(initialForm);
  const [step, setStep] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const set = <K extends keyof WizardForm>(key: K, value: WizardForm[K]) => setForm((current) => ({ ...current, [key]: value }));
  const amountCents = parseLempiras(form.amount);
  const cost = useMarketCost({ kind: form.kind, amountCents, installments: Number(form.installments || 0), paymentFrequency: form.paymentFrequency, department: form.department || undefined });

  const publish = useMutation({
    mutationFn: () => api<{ id: string; notifiedBusinesses: number }>("/marketplace/requests", { method: "POST", body: bodyOf(form) }),
    onSuccess: (result) => {
      clearCreditDraft();
      void client.invalidateQueries({ queryKey: ["market"] });
      const [one, many] = form.kind === "ITEM" ? ["casa comercial", "casas comerciales"] : ["prestamista", "prestamistas"];
      toast(
        result.notifiedBusinesses > 0
          ? `Solicitud publicada. Le avisamos a ${result.notifiedBusinesses} ${result.notifiedBusinesses === 1 ? one : many} de tu zona.`
          : `Solicitud publicada. Todavía no hay ${many} verificados en tu departamento: la verán en cuanto entren. Puedes compartirla por WhatsApp.`,
      );
    },
  });

  function next(event: FormEvent) {
    event.preventDefault();
    const found = stepProblem(step, form);
    setProblem(found);
    if (found) return;
    if (step < STEPS.length - 1) {
      setStep(step + 1);
      return;
    }
    publish.mutate();
  }

  return (
    <Card title="¿Qué necesitas?">
      <ol className="wizard-steps" aria-label="Pasos de la solicitud">
        {STEPS.map((label, index) => (
          <li key={label} className={index === step ? "current" : index < step ? "done" : ""} aria-current={index === step ? "step" : undefined}>
            <span>{index + 1}</span> {label}
          </li>
        ))}
      </ol>
      <form className="stack" onSubmit={next} noValidate>
        <h3 style={{ margin: 0 }}>
          Paso {step + 1} de {STEPS.length}: {STEPS[step]}
        </h3>
        {problem ? (
          <div className="notice danger" role="alert">
            {problem}
          </div>
        ) : null}
        {publish.isError ? (
          <div className="notice danger" role="alert">
            {messageOf(publish.error)}
          </div>
        ) : null}

        {step === 0 ? (
          <>
            <Choice name="¿Qué buscas?" value={form.kind} options={["MONEY", "ITEM"] as const} labels={CREDIT_KIND_LABELS} onChange={(value) => set("kind", value)} />
            <div className="form-grid">
              {form.kind === "ITEM" ? (
                <Field label="¿Qué artículo?" hint="Por ejemplo: refrigeradora, motocicleta, celular." wide>
                  {(props) => <input {...props} value={form.itemDescription} maxLength={160} onChange={(event) => set("itemDescription", event.target.value)} />}
                </Field>
              ) : null}
              <Field label={form.kind === "ITEM" ? "Precio aproximado" : "¿Cuánto necesitas?"}>{(props) => <MoneyInput {...props} value={form.amount} onChange={(value) => set("amount", value)} />}</Field>
              <Field label="¿En cuántas cuotas?">
                {(props) => <input {...props} inputMode="numeric" value={form.installments} onChange={(event) => set("installments", integerText(event.target.value, 2))} />}
              </Field>
              <Field label="¿Cada cuánto pagarías?">
                {(props) => (
                  <select {...props} value={form.paymentFrequency} onChange={(event) => set("paymentFrequency", event.target.value as Frequency)}>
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
          </>
        ) : null}

        {step === 1 ? (
          <>
            <Choice name="¿Para qué es?" value={form.purposeCategory} options={PURPOSE_CATEGORIES} labels={PURPOSE_LABELS} onChange={(value) => set("purposeCategory", value)} />
            <Field label="Cuéntalo en una frase (opcional)">
              {(props) => <textarea {...props} rows={2} maxLength={300} value={form.purpose} placeholder="Por ejemplo: surtir mi pulpería para diciembre" onChange={(event) => set("purpose", event.target.value)} />}
            </Field>
          </>
        ) : null}

        {step === 2 ? (
          <>
            <p className="small muted">Todo es por rangos: nadie te pide tu sueldo exacto. Le sirve al negocio para ofrecerte algo que puedas pagar.</p>
            <Choice name="¿Cómo obtienes tus ingresos?" value={form.employment} options={EMPLOYMENT_TYPES} labels={EMPLOYMENT_LABELS} onChange={(value) => set("employment", value)} />
            <Choice name="¿Desde cuándo?" value={form.tenure} options={TENURES} labels={TENURE_LABELS} onChange={(value) => set("tenure", value)} />
            <Choice name="¿Cuánto ganas al mes, más o menos?" value={form.incomeRange} options={INCOME_RANGES} labels={INCOME_LABELS} onChange={(value) => set("incomeRange", value)} />
            <Choice name="¿Tienes otras deudas?" value={form.hasOtherDebts} options={YES_NO} labels={YES_NO_LABELS} onChange={(value) => set("hasOtherDebts", value)} />
            <div className="form-grid">
              {form.hasOtherDebts === "yes" ? (
                <Field label="¿Cuánto pagas al mes por ellas? (opcional)">{(props) => <MoneyInput {...props} value={form.otherDebtsMonthly} onChange={(value) => set("otherDebtsMonthly", value)} />}</Field>
              ) : null}
              <Field label="¿Cuántas personas dependen de ti?">
                {(props) => <input {...props} inputMode="numeric" value={form.dependents} onChange={(event) => set("dependents", integerText(event.target.value, 2))} />}
              </Field>
            </div>
            <Choice name="¿Puedes presentar un fiador?" value={form.canProvideGuarantor} options={YES_NO} labels={YES_NO_LABELS} onChange={(value) => set("canProvideGuarantor", value)} />
          </>
        ) : null}

        {step === 3 ? (
          <>
            <div className="form-grid">
              <DepartmentField label="Departamento donde vives" value={form.department} onChange={(value) => set("department", value)} />
              <Field label="Municipio (opcional)">{(props) => <input {...props} value={form.municipality} maxLength={80} onChange={(event) => set("municipality", event.target.value)} />}</Field>
            </div>
            <div className="notice info-box">
              <strong>Tu solicitud:</strong> {form.kind === "ITEM" ? `«${form.itemDescription.trim()}» a plazos, unos ` : ""}
              {formatCents(amountCents ?? 0)} en {form.installments} cuotas {PLURAL[form.paymentFrequency]}
              {form.purposeCategory ? ` · ${PURPOSE_LABELS[form.purposeCategory]}` : ""}. Le llega a {form.kind === "ITEM" ? "las casas comerciales" : "los prestamistas"} verificados de tu departamento.
            </div>
            <p className="small muted">
              Para que te ofrezcan más y mejor: verifica tu identidad (arriba) y, después de publicar, adjunta tu constancia de pagos si tienes una.
            </p>
            <label className="check">
              <input type="checkbox" checked={form.consent} onChange={(event) => set("consent", event.target.checked)} /> Acepto que un resumen de mi solicitud (qué necesito, monto, plazo, para qué, mi situación por rangos y mi
              zona) lo vean los negocios verificados de mi departamento. No verán mi nombre, mi teléfono ni mi DNI hasta que yo elija una oferta.
            </label>
          </>
        ) : null}

        <div className="row">
          {step > 0 ? (
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setProblem(null);
                setStep(step - 1);
              }}
            >
              Atrás
            </Button>
          ) : null}
          <Button type="submit" loading={publish.isPending}>
            {step === STEPS.length - 1 ? "Publicar mi solicitud" : "Siguiente"}
          </Button>
        </div>
        <p className="muted small">Tu solicitud queda abierta 7 días. Nunca pagas nada a CrediSmart.</p>
      </form>
    </Card>
  );
}

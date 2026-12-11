import {
  BILLING_MODEL_LABELS,
  BILLING_MODELS,
  BUSINESS_TYPE_LABELS,
  BUSINESS_TYPES,
  MODULE_INFO,
  MODULE_KEYS,
  formatUsdPrice,
  type BillingModel,
  type BusinessType,
  type ModuleKey,
  type ModulePricesView,
  type ModuleStates,
  type PlatformOrganizationView,
  type PricedModule,
} from "@app/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useVocabulary } from "../lib/vocabulary";
import { shareBusinessLink } from "./credit-wizard";
import { centsToInput, parseLempiras } from "../lib/money-input";
import { Badge, Button, Card, ErrorNotice, Field, Loading, Modal, useToast } from "./ui";

/** Precios del núcleo y de cada módulo (null = «a confirmar»). Públicos. */
export function useModulePrices() {
  return useQuery({ queryKey: ["module-prices"], queryFn: () => api<{ prices: ModulePricesView }>("/public/module-prices"), select: (data) => data.prices, staleTime: 60_000 });
}

const priceText = (cents: number | null | undefined) => (cents === null || cents === undefined ? "a confirmar" : cents === 0 ? "incluido" : `${formatUsdPrice(cents)} al mes`);

/** Suma de lo elegido. Si alguna parte no tiene precio, el total queda «desde» lo que sí lo tiene. */
export function monthlyTotal(prices: ModulePricesView | undefined, selected: readonly ModuleKey[]): { cents: number; complete: boolean } {
  const parts: PricedModule[] = ["CORE", ...selected];
  let cents = 0;
  let complete = true;
  for (const part of parts) {
    const price = prices?.[part];
    if (price === null || price === undefined) complete = false;
    else cents += price;
  }
  return { cents, complete };
}

// ---------------------------------------------------------------------------------------------------------------------------------
// El dueño: «Mi sistema» y su nombre comercial
// ---------------------------------------------------------------------------------------------------------------------------------

/** Qué tiene encendido el negocio, cuánto cuesta cada parte y cómo pedir más. */
export function MySystemCard() {
  const { user } = useAuth();
  const toast = useToast();
  const prices = useModulePrices();
  const ask = useMutation({
    mutationFn: (module: ModuleKey) => api("/business/modules/request", { method: "POST", body: { module } }),
    onSuccess: () => toast("Listo: le avisamos a CrediSmart. Te confirmamos cuando quede encendido."),
  });
  const business = user?.business;
  if (!business) return null;
  const enabled = MODULE_KEYS.filter((key) => business.modules[key]);
  const total = monthlyTotal(prices.data, enabled);
  return (
    <Card title="Mi sistema" action={<Badge tone="info">{BUSINESS_TYPE_LABELS[business.businessType]}</Badge>}>
      <p className="muted small">
        Tu sistema se arma con módulos: pagas el núcleo y lo que enciendes. Lo apagado no aparece en el menú y tampoco se puede usar. Para encender un módulo, pídelo
        aquí y CrediSmart lo activa.
      </p>
      {ask.isError ? <ErrorNotice error={ask.error} /> : null}
      <ul className="stack" style={{ listStyle: "none", padding: 0, margin: 0, gap: 8 }}>
        <li className="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
          <span>
            <strong>{MODULE_INFO.CORE.label}</strong> <Badge tone="ok">Siempre incluido</Badge>
            <span className="small muted"> · {MODULE_INFO.CORE.description}</span>
          </span>
          <span className="small">{priceText(prices.data?.CORE)}</span>
        </li>
        {MODULE_KEYS.map((key) => (
          <li key={key} className="row" style={{ justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
            <span>
              <strong>{MODULE_INFO[key].label}</strong> {business.modules[key] ? <Badge tone="ok">Encendido</Badge> : <Badge tone="neutral">Apagado</Badge>}
              <span className="small muted"> · {MODULE_INFO[key].description}</span>
            </span>
            <span className="row" style={{ gap: 8 }}>
              <span className="small">{priceText(prices.data?.[key])}</span>
              {!business.modules[key] ? (
                <Button small variant="secondary" loading={ask.isPending && ask.variables === key} onClick={() => ask.mutate(key)}>
                  Pedir
                </Button>
              ) : null}
            </span>
          </li>
        ))}
      </ul>
      <p className="small" style={{ marginTop: 12 }}>
        Lo que tienes encendido suma <strong>{total.complete ? `${formatUsdPrice(total.cents)} al mes` : total.cents > 0 ? `desde ${formatUsdPrice(total.cents)} al mes` : "precio a confirmar"}</strong>.
      </p>
    </Card>
  );
}

/** El nombre comercial («Juan Créditos») que se ve en el panel, el portal y la entrada de tus clientes. Es parte de la marca propia. */
export function BusinessNameCard() {
  const { user, refresh } = useAuth();
  const toast = useToast();
  const [value, setValue] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (displayName: string) => api("/business/display-name", { method: "PUT", body: { displayName } }),
    onSuccess: async () => {
      await refresh();
      setValue(null);
      toast("Nombre comercial guardado.");
    },
  });
  const business = user?.business;
  if (!business) return null;
  const current = value ?? business.displayName ?? "";
  return (
    <Card title="Nombre comercial">
      <p className="muted small">
        Así te ven tus clientes en el panel, en su portal y en tu entrada. Vacío = se usa «{business.name}». Abajo de la pantalla sigue diciendo «Con tecnología de
        CrediSmart».
      </p>
      {save.isError ? <ErrorNotice error={save.error} /> : null}
      <form
        className="row"
        style={{ gap: 8, alignItems: "flex-end", flexWrap: "wrap" }}
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate(current);
        }}
      >
        <Field label="Nombre que ven tus clientes">{(props) => <input {...props} maxLength={80} value={current} onChange={(event) => setValue(event.target.value)} placeholder={business.name} />}</Field>
        <Button type="submit" loading={save.isPending} disabled={value === null}>
          Guardar nombre
        </Button>
      </form>
    </Card>
  );
}

/** «Compartir mi enlace»: la entrada propia del negocio, lista para mandar por WhatsApp a sus clientes. */
export function ShareMyLinkCard() {
  const { user } = useAuth();
  const words = useVocabulary();
  const business = user?.business;
  if (!business?.slug) return null;
  const name = business.displayName ?? business.name;
  const address = `${window.location.origin}/l/${business.slug}`;
  return (
    <Card title="Tu enlace para clientes">
      <p className="muted small">Por aquí tus clientes piden su {words.loan.toLowerCase()}, entran a su portal y ven sus cuotas. Mándalo por WhatsApp o ponlo en tus redes.</p>
      <p>
        <code>{address}</code>
      </p>
      <a className="btn secondary small" href={shareBusinessLink({ businessName: name, slug: business.slug, loans: words.loan })} target="_blank" rel="noopener noreferrer">
        Compartir por WhatsApp
      </a>
    </Card>
  );
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Público: «Arma tu sistema» en /planes
// ---------------------------------------------------------------------------------------------------------------------------------

/** Se marcan los módulos y el precio se suma en vivo. El núcleo siempre va. */
export function PlanBuilder() {
  const prices = useModulePrices();
  const [selected, setSelected] = useState<ModuleKey[]>(["TEAM", "ACCOUNTING"]);
  const toggle = (key: ModuleKey) => setSelected((current) => (current.includes(key) ? current.filter((item) => item !== key) : [...current, key]));
  const total = monthlyTotal(prices.data, selected);
  return (
    <section className="card stack" aria-labelledby="arma-tu-sistema" style={{ padding: 20 }}>
      <h2 id="arma-tu-sistema" className="section-title" style={{ margin: 0 }}>
        Arma tu sistema
      </h2>
      <p className="muted">Pagas el núcleo y solo los módulos que usas. Un prestamista que trabaja solo no paga «Equipo»; una casa comercial no necesita el mercado. Al pedir acceso acuerdas con CrediSmart si tu factura sale por plan (con límites de uso) o por módulos; en tu cuenta ves cada línea de lo que pagas.</p>
      <label className="check">
        <input type="checkbox" checked disabled /> <span><strong>{MODULE_INFO.CORE.label}</strong> ({priceText(prices.data?.CORE)}): {MODULE_INFO.CORE.description}</span>
      </label>
      {MODULE_KEYS.map((key) => (
        <label key={key} className="check">
          <input type="checkbox" checked={selected.includes(key)} onChange={() => toggle(key)} />{" "}
          <span>
            <strong>{MODULE_INFO[key].label}</strong> ({priceText(prices.data?.[key])}): {MODULE_INFO[key].description}
          </span>
        </label>
      ))}
      <p className="lp-big" aria-live="polite" style={{ margin: "8px 0 0" }}>
        {total.complete ? `${formatUsdPrice(total.cents)} al mes` : total.cents > 0 ? `Desde ${formatUsdPrice(total.cents)} al mes` : "Precio a confirmar"}
      </p>
      {!total.complete ? <p className="small muted">Algunas partes todavía no tienen precio publicado: te lo confirmamos al revisar tu solicitud.</p> : null}
    </section>
  );
}

// ---------------------------------------------------------------------------------------------------------------------------------
// Plataforma: módulos y tipo de cada negocio, y precios
// ---------------------------------------------------------------------------------------------------------------------------------

export function OrganizationModulesModal({ organization, onClose }: { organization: PlatformOrganizationView; onClose: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [modules, setModules] = useState<ModuleStates>(organization.modules);
  const [businessType, setBusinessType] = useState<BusinessType>(organization.businessType);
  const [billingModel, setBillingModel] = useState<BillingModel>(organization.billingModel);
  const prices = useModulePrices();
  const preview = monthlyTotal(prices.data, MODULE_KEYS.filter((key) => modules[key]));
  const save = useMutation({
    mutationFn: async () => {
      if (billingModel !== organization.billingModel) {
        await api(`/platform/organizations/${organization.id}/billing-model`, { method: "PUT", body: { billingModel } });
      }
      if (businessType !== organization.businessType) {
        await api(`/platform/organizations/${organization.id}/business-type`, { method: "PUT", body: { businessType } });
      }
      await api(`/platform/organizations/${organization.id}/modules`, { method: "PUT", body: { enabled: MODULE_KEYS.filter((key) => modules[key]) } });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["platform"] });
      toast("Sistema del negocio guardado.");
      onClose();
    },
  });
  return (
    <Modal title={`Sistema de ${organization.name}`} onClose={onClose}>
      <div className="stack">
        <Field label="Tipo de negocio">
          {(props) => (
            <select {...props} value={businessType} onChange={(event) => setBusinessType(event.target.value as BusinessType)}>
              {BUSINESS_TYPES.map((type) => (
                <option key={type} value={type}>
                  {BUSINESS_TYPE_LABELS[type]}
                </option>
              ))}
            </select>
          )}
        </Field>
        <p className="small muted">Lo que apagues deja de funcionar al instante (la API responde 403) y sale del menú. Los datos no se borran.</p>
        {MODULE_KEYS.map((key) => (
          <label key={key} className="check">
            <input type="checkbox" checked={modules[key]} onChange={(event) => setModules((current) => ({ ...current, [key]: event.target.checked }))} /> {MODULE_INFO[key].label}
          </label>
        ))}
        <Field label="Cómo se le cobra la suscripción">
          {(props) => (
            <select {...props} value={billingModel} onChange={(event) => setBillingModel(event.target.value as BillingModel)}>
              {BILLING_MODELS.map((model) => (
                <option key={model} value={model}>
                  {BILLING_MODEL_LABELS[model]}
                </option>
              ))}
            </select>
          )}
        </Field>
        {billingModel === "MODULES" ? (
          <p className="small" aria-live="polite">
            {preview.complete
              ? `Con lo que tiene encendido pagaría ${formatUsdPrice(preview.cents)} al mes (núcleo incluido).`
              : "Falta ponerle precio al núcleo o a un módulo encendido: mientras tanto no se le emite factura."}
          </p>
        ) : (
          <p className="small muted">Se le cobra el precio de su plan, sin importar qué módulos tenga encendidos.</p>
        )}
        {save.isError ? <ErrorNotice error={save.error} /> : null}
        <div className="row" style={{ justifyContent: "flex-end", gap: 8 }}>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button loading={save.isPending} onClick={() => save.mutate()}>
            Guardar
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/** La plataforma fija el precio del núcleo y de cada módulo. Vacío = «a confirmar». */
export function ModulePricesCard() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const prices = useModulePrices();
  const [drafts, setDrafts] = useState<Partial<Record<PricedModule, string>>>({});
  const save = useMutation({
    mutationFn: ({ module, priceCents }: { module: PricedModule; priceCents: number | null }) => api(`/platform/module-prices/${module}`, { method: "PUT", body: { priceCents } }),
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({ queryKey: ["module-prices"] });
      setDrafts((current) => ({ ...current, [variables.module]: undefined }));
      toast("Precio guardado.");
    },
  });
  if (prices.isPending) return <Loading />;
  if (prices.isError) return <ErrorNotice error={prices.error} />;
  const parts: PricedModule[] = ["CORE", ...MODULE_KEYS];
  return (
    <Card title="Precio mensual del núcleo y de cada módulo (US$)">
      <p className="muted small">Lo ven todos en «Arma tu sistema» (/planes) y cada negocio en «Mi sistema». Vacío = «a confirmar». Sugerido entre paréntesis.</p>
      {save.isError ? <ErrorNotice error={save.error} /> : null}
      <div className="form-grid">
        {parts.map((part) => {
          const saved = prices.data[part];
          const draft = drafts[part] ?? (saved === null ? "" : centsToInput(saved));
          const parsed = draft.trim() === "" ? null : parseLempiras(draft.trim());
          const invalid = draft.trim() !== "" && parsed === null;
          return (
            <div key={part} className="row" style={{ gap: 8, alignItems: "flex-end" }}>
              <Field label={`${MODULE_INFO[part].label} (${formatUsdPrice(MODULE_INFO[part].suggestedPriceCents)})`} error={invalid ? "Escribe un monto, por ejemplo 15 o 12.50." : undefined}>
                {(props) => <input {...props} inputMode="decimal" value={draft} onChange={(event) => setDrafts((current) => ({ ...current, [part]: event.target.value }))} placeholder="a confirmar" />}
              </Field>
              <Button
                small
                variant="secondary"
                disabled={drafts[part] === undefined || invalid}
                onClick={() => save.mutate({ module: part, priceCents: parsed })}
              >
                Guardar
              </Button>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

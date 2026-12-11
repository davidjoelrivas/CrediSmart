import type { InstallmentSaleRequest, LoanDetailView, ProductView } from "@app/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { DEFAULT_TERMS, SimulationResult, TermsFields, graceDaysOf, lateFeeOf, termsRequestOf, today, useSimulation, type TermsValues } from "../components/TermsForm";
import { Badge, Button, Card, EmptyState, ErrorNotice, Field, Loading, Modal, MoneyInput, PageHead, useToast } from "../components/ui";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { formatBp, formatCents } from "../lib/format";
import { centsToInput, parseLempiras } from "../lib/money-input";
import { useBorrowers } from "../lib/queries";

const PRODUCTS_KEY = ["catalog-products"] as const;

export const useProducts = () =>
  useQuery({
    queryKey: PRODUCTS_KEY,
    queryFn: () => api<{ products: ProductView[] }>("/catalog/products"),
    select: (data) => data.products,
  });

/** Agregar un artículo o cambiar uno existente (nombre, código, precio, si se sigue vendiendo). */
function ProductModal({ product, onClose }: { product: ProductView | null; onClose: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState(product?.name ?? "");
  const [sku, setSku] = useState(product?.sku ?? "");
  const [price, setPrice] = useState(product ? centsToInput(product.priceCents) : "");
  const [active, setActive] = useState(product?.active ?? true);
  const priceCents = parseLempiras(price);

  const save = useMutation({
    mutationFn: () => {
      const body = { name: name.trim(), sku: sku.trim() || undefined, priceCents: priceCents ?? 0 };
      return product
        ? api<{ product: ProductView }>(`/catalog/products/${product.id}`, { method: "PATCH", body: { ...body, sku: sku.trim() || null, active } })
        : api<{ product: ProductView }>("/catalog/products", { method: "POST", body });
    },
    onSuccess: ({ product: saved }) => {
      void queryClient.invalidateQueries({ queryKey: PRODUCTS_KEY });
      toast(product ? `«${saved.name}» quedó guardado.` : `«${saved.name}» está en tu catálogo.`);
      onClose();
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    save.mutate();
  }

  return (
    <Modal title={product ? `Cambiar «${product.name}»` : "Nuevo artículo"} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        {save.isError ? <ErrorNotice error={save.error} /> : null}
        <div className="form-grid">
          <Field label="Nombre del artículo" hint="Como lo verá tu cliente en el contrato. Por ejemplo: Refrigeradora de 14 pies">
            {(props) => <input {...props} value={name} maxLength={120} onChange={(event) => setName(event.target.value)} />}
          </Field>
          <Field label="Código (opcional)" hint="Tu código interno o SKU; no se repite">
            {(props) => <input {...props} value={sku} maxLength={40} onChange={(event) => setSku(event.target.value)} />}
          </Field>
          <Field label="Precio de venta" hint={product ? "Cambiarlo no cambia las ventas ya hechas" : undefined}>
            {(props) => <MoneyInput {...props} value={price} onChange={setPrice} placeholder="18,000.00" />}
          </Field>
        </div>
        {product ? (
          <label className="row small" style={{ gap: 8 }}>
            <input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} />
            Se sigue vendiendo (si lo desactivas, ya no aparece para vender; sus ventas no cambian)
          </label>
        ) : null}
        <div className="modal-actions">
          <Button variant="secondary" type="button" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" loading={save.isPending} disabled={name.trim().length < 2 || !priceCents || priceCents <= 0}>
            {product ? "Guardar cambios" : "Agregar al catálogo"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** Los artículos que vende la casa comercial, con su precio y cuántas veces se han vendido a plazos. */
export function CatalogPage() {
  const { can } = useAuth();
  const products = useProducts();
  const [editing, setEditing] = useState<ProductView | "new" | null>(null);
  const canManage = can("catalog:manage");

  return (
    <div className="stack">
      <PageHead title="Catálogo" subtitle="Tus artículos con su precio. Cada venta a plazos es un crédito con plan de cuotas, contrato, recibos y mora.">
        {canManage ? (
          <>
            <Button variant="secondary" onClick={() => setEditing("new")}>
              Agregar artículo
            </Button>
            <Link className="btn accent" to="/catalogo/vender">
              Vender a plazos
            </Link>
          </>
        ) : null}
      </PageHead>

      <Card title="Artículos">
        {products.isPending ? (
          <Loading />
        ) : products.isError ? (
          <ErrorNotice error={products.error} />
        ) : products.data.length === 0 ? (
          <EmptyState title="Tu catálogo está vacío">Agrega lo que vendes (una refrigeradora, una moto, un celular) con su precio y empieza a venderlo a plazos.</EmptyState>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Artículo</th>
                  <th className="num">Precio</th>
                  <th className="num">Ventas a plazos</th>
                  <th>Estado</th>
                  {canManage ? <th /> : null}
                </tr>
              </thead>
              <tbody>
                {products.data.map((product) => (
                  <tr key={product.id}>
                    <td>
                      {product.name}
                      {product.sku ? <div className="muted small">Código {product.sku}</div> : null}
                    </td>
                    <td className="num">{formatCents(product.priceCents)}</td>
                    <td className="num">{product.salesCount}</td>
                    <td>{product.active ? <Badge tone="ok">A la venta</Badge> : <Badge tone="neutral">Desactivado</Badge>}</td>
                    {canManage ? (
                      <td>
                        <div className="row" style={{ justifyContent: "flex-end" }}>
                          <Button variant="secondary" small onClick={() => setEditing(product)} aria-label={`Cambiar ${product.name}`}>
                            Cambiar
                          </Button>
                          {product.active ? (
                            <Link className="btn accent small" to={`/catalogo/vender?articulo=${product.id}`} aria-label={`Vender ${product.name} a plazos`}>
                              Vender
                            </Link>
                          ) : null}
                        </div>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <p className="muted small">
        Al vender, el crédito queda <strong>pendiente de entrega</strong>: cuando el cliente firma y se lleva el artículo, pulsa «Entregar el artículo» en el crédito. Ahí se cobra la prima y
        se registra la venta en tu contabilidad, sin sacar dinero de caja. El catálogo no lleva inventario ni costo de lo vendido, y el contrato no es una factura fiscal.
      </p>

      {editing ? <ProductModal product={editing === "new" ? null : editing} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

const SALE_TERMS: TermsValues = { ...DEFAULT_TERMS, rate: "0", paymentFrequency: "MONTHLY", installments: "6" };

/** Vender un artículo a plazos: artículo, cliente, prima y condiciones. El monto financiado es el precio menos la prima. */
export function SaleNewPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const products = useProducts();
  const borrowers = useBorrowers("");
  const [productId, setProductId] = useState(params.get("articulo") ?? "");
  const [borrowerId, setBorrowerId] = useState("");
  const [downPayment, setDownPayment] = useState("");
  const [values, setValues] = useState<TermsValues>({ ...SALE_TERMS, startDate: today() });
  const [overrideReason, setOverrideReason] = useState("");

  const forSale = (products.data ?? []).filter((product) => product.active);
  const product = forSale.find((item) => item.id === productId) ?? null;
  const downPaymentCents = downPayment.trim() === "" ? 0 : parseLempiras(downPayment);
  const financedCents = product && downPaymentCents !== null ? product.priceCents - downPaymentCents : null;
  const amountsProblem =
    downPaymentCents === null
      ? "Escribe la prima como un monto (o déjala vacía si no hay prima)."
      : product && financedCents !== null && financedCents <= 0
        ? "La prima cubre todo el precio: eso es una venta de contado, no a plazos."
        : null;

  const terms = useMemo(
    () => (financedCents !== null && financedCents > 0 ? termsRequestOf({ ...values, principal: centsToInput(financedCents) }) : null),
    [values, financedCents],
  );
  const lateFee = lateFeeOf(values);
  const graceDays = graceDaysOf(values);
  const simulation = useSimulation(terms);
  const exceedsCap = simulation.data?.exceedsAprCap ?? false;
  const eligible = (borrowers.data ?? []).filter((borrower) => borrower.status === "ACTIVE");

  const sell = useMutation({
    mutationFn: (body: InstallmentSaleRequest) => api<{ loan: LoanDetailView }>("/catalog/sales", { method: "POST", body }),
    onSuccess: ({ loan }) => {
      void queryClient.invalidateQueries();
      toast(`Venta ${loan.code} registrada. Cuando el cliente firme y se lleve el artículo, pulsa «Entregar el artículo».`);
      navigate(`/prestamos/${loan.id}`);
    },
  });

  const ready =
    product !== null &&
    borrowerId !== "" &&
    amountsProblem === null &&
    terms !== null &&
    lateFee !== null &&
    graceDays !== null &&
    (!exceedsCap || overrideReason.trim().length >= 5);

  function submit() {
    if (!product || !terms || !lateFee || graceDays === null || downPaymentCents === null) {
      return;
    }
    sell.mutate({
      productId: product.id,
      borrowerId,
      downPaymentCents,
      rateBp: terms.rateBp,
      ratePeriod: terms.ratePeriod,
      paymentFrequency: terms.paymentFrequency,
      installments: terms.installments,
      interestMethod: terms.interestMethod ?? "FLAT",
      startDate: terms.startDate,
      lateFee,
      graceDays,
      aprCapOverride: exceedsCap ? { confirmed: true, reason: overrideReason.trim() } : undefined,
    });
  }

  return (
    <div className="stack">
      <PageHead title="Vender a plazos" subtitle={<Link to="/catalogo">← Catálogo</Link>} />

      <Card title="1. ¿Qué se vende y a quién?">
        {products.isError ? <ErrorNotice error={products.error} /> : null}
        <div className="form-grid">
          <Field label="Artículo" hint={forSale.length === 0 && !products.isPending ? "No hay artículos a la venta: agrégalos en el catálogo." : undefined}>
            {(props) => (
              <select {...props} value={productId} onChange={(event) => setProductId(event.target.value)}>
                <option value="">Elige un artículo…</option>
                {forSale.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} · {formatCents(item.priceCents)}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Cliente" hint="¿No está en la lista? Primero regístralo en Clientes.">
            {(props) => (
              <select {...props} value={borrowerId} onChange={(event) => setBorrowerId(event.target.value)}>
                <option value="">Elige un cliente…</option>
                {eligible.map((borrower) => (
                  <option key={borrower.id} value={borrower.id}>
                    {borrower.fullName} · {borrower.nationalIdMasked}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Prima (opcional)" hint="Lo que el cliente paga al llevarse el artículo">
            {(props) => <MoneyInput {...props} value={downPayment} onChange={setDownPayment} placeholder="0.00" />}
          </Field>
        </div>
        {product ? (
          <dl className="kv" style={{ marginTop: 12 }}>
            <dt>Precio</dt>
            <dd>{formatCents(product.priceCents)}</dd>
            <dt>Prima</dt>
            <dd>{formatCents(downPaymentCents ?? 0)}</dd>
            <dt>Se financia</dt>
            <dd>
              <strong>{financedCents !== null && financedCents > 0 ? formatCents(financedCents) : "—"}</strong>
            </dd>
          </dl>
        ) : null}
        {amountsProblem ? (
          <div className="notice warn" role="alert" style={{ marginTop: 12 }}>
            {amountsProblem}
          </div>
        ) : null}
      </Card>

      <Card title="2. Cuotas, interés y mora">
        <p className="muted small">Muchas casas comerciales venden sin interés (0 %): el plan reparte el saldo en cuotas iguales. Si cobras interés, la tasa efectiva anual sale en el contrato.</p>
        <TermsFields values={values} onChange={setValues} withLateFee hidePrincipal />
      </Card>

      <SimulationResult terms={terms} simulation={simulation} />

      {exceedsCap && simulation.data?.aprCapBp !== null ? (
        <Card title="Superas el tope legal">
          <div className="stack">
            <p>
              La tasa efectiva anual es {formatBp(simulation.data?.aprBp ?? 0)} y el tope configurado es {formatBp(simulation.data?.aprCapBp ?? 0)}. Si de todos modos vendes, deja el
              motivo: queda en la bitácora.
            </p>
            <Field label="Motivo para vender por encima del tope">
              {(props) => <textarea {...props} rows={2} value={overrideReason} onChange={(event) => setOverrideReason(event.target.value)} />}
            </Field>
          </div>
        </Card>
      ) : null}

      {sell.isError ? <ErrorNotice error={sell.error} /> : null}
      <div className="row">
        <Button variant="accent" loading={sell.isPending} disabled={!ready} onClick={submit}>
          Registrar la venta
        </Button>
        <span className="muted small">Vender no saca dinero de caja. La venta queda pendiente de entrega hasta que el cliente firme y se lleve el artículo.</span>
      </div>
    </div>
  );
}

import type { ApproveLoanRequest, LendingCapacityView, LoanDetailView } from "@app/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  DEFAULT_TERMS,
  SimulationResult,
  TermsFields,
  graceDaysOf,
  lateFeeOf,
  termsRequestOf,
  today,
  useSimulation,
  type TermsValues,
} from "../components/TermsForm";
import { Button, Card, ErrorNotice, Field, PageHead, useToast } from "../components/ui";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useVocabulary } from "../lib/vocabulary";
import { formatBp, formatCents } from "../lib/format";
import { useApplyLoanDefaults } from "../lib/loan-defaults";
import { useBorrowers } from "../lib/queries";

export function LoanNewPage() {
  const words = useVocabulary();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const { can } = useAuth();
  const [borrowerId, setBorrowerId] = useState(params.get("cliente") ?? "");
  // Si se llega desde un pedido de cliente, se parte de lo que él pidió; el prestamista ajusta tasa y condiciones.
  const prefill: Partial<TermsValues> = {};
  const requestedFrequency = params.get("frecuencia");
  const requestedInstallments = Number(params.get("cuotas"));
  if (/^\d+(\.\d{1,2})?$/.test(params.get("monto") ?? "")) {
    prefill.principal = params.get("monto")!;
  }
  if (Number.isInteger(requestedInstallments) && requestedInstallments >= 1 && requestedInstallments <= 52) {
    prefill.installments = String(requestedInstallments);
  }
  if (requestedFrequency === "WEEKLY" || requestedFrequency === "BIWEEKLY" || requestedFrequency === "MONTHLY") {
    prefill.paymentFrequency = requestedFrequency;
  }
  const [values, setValues] = useState<TermsValues>({ ...DEFAULT_TERMS, startDate: today(), ...prefill });
  useApplyLoanDefaults(values, setValues, prefill);
  const [overrideReason, setOverrideReason] = useState("");
  const borrowers = useBorrowers("");

  const terms = useMemo(() => termsRequestOf(values), [values]);
  const lateFee = lateFeeOf(values);
  const graceDays = graceDaysOf(values);
  const simulation = useSimulation(terms);
  const exceedsCap = simulation.data?.exceedsAprCap ?? false;

  const approve = useMutation({
    mutationFn: (body: ApproveLoanRequest) => api<{ loan: LoanDetailView }>("/loans", { method: "POST", body }),
    onSuccess: ({ loan }) => {
      void queryClient.invalidateQueries();
      toast(`Préstamo ${loan.code} aprobado. Falta firmarlo y desembolsarlo.`);
      navigate(`/prestamos/${loan.id}`);
    },
  });

  // Cuánto se puede prestar hoy (caja y bancos menos lo ya prometido). El servidor lo exige; aquí se avisa antes de intentarlo.
  const capacity = useQuery({
    queryKey: ["lending-capacity"],
    queryFn: () => api<{ capacity: LendingCapacityView }>("/loans/capacity"),
    select: (data) => data.capacity,
    retry: false,
  });
  const available = capacity.data?.availableCents ?? null;
  const principal = terms?.principalCents ?? 0;
  const noCapital = available !== null && available <= 0;
  const overCapital = available !== null && !noCapital && principal > available;

  const eligible = (borrowers.data ?? []).filter((borrower) => borrower.status === "ACTIVE");
  const ready =
    borrowerId !== "" &&
    terms !== null &&
    lateFee !== null &&
    graceDays !== null &&
    !noCapital &&
    !overCapital &&
    (!exceedsCap || overrideReason.trim().length >= 5);

  function submit() {
    if (!terms || !lateFee || graceDays === null) {
      return;
    }
    approve.mutate({
      borrowerId,
      terms: { ...terms, interestMethod: terms.interestMethod ?? "FLAT" },
      lateFee,
      graceDays,
      aprCapOverride: exceedsCap ? { confirmed: true, reason: overrideReason.trim() } : undefined,
    });
  }

  return (
    <div className="stack">
      <PageHead title={words.newLoan} subtitle={<Link to="/prestamos">← {words.loans}</Link>} />

      <Card title="1. ¿A quién se le presta?">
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
      </Card>

      <Card title="2. Condiciones y mora">
        <TermsFields values={values} onChange={setValues} withLateFee />
        {lateFee === null || graceDays === null ? <p className="muted small" style={{ marginTop: 8 }}>Completa la política de mora para poder aprobar.</p> : null}
      </Card>

      <SimulationResult terms={terms} simulation={simulation} />

      {exceedsCap && simulation.data?.aprCapBp !== null ? (
        <Card title="Superas el tope legal">
          <div className="stack">
            <p>
              La tasa efectiva anual es {formatBp(simulation.data?.aprBp ?? 0)} y el tope configurado es{" "}
              {formatBp(simulation.data?.aprCapBp ?? 0)}. Si de todos modos lo apruebas, debes dejar el motivo: queda registrado en la bitácora.
            </p>
            <Field label="Motivo para aprobar por encima del tope">
              {(props) => <textarea {...props} rows={2} value={overrideReason} onChange={(event) => setOverrideReason(event.target.value)} />}
            </Field>
          </div>
        </Card>
      ) : null}

      {capacity.data ? (
        <div className={`notice ${noCapital || overCapital ? "danger" : "info"}`} role={noCapital || overCapital ? "alert" : "status"}>
          {noCapital ? (
            <>
              <strong>No hay capital disponible para prestar.</strong> Tienes {formatCents(capacity.data.cashCents)} en caja y bancos
              {capacity.data.committedCents > 0 ? ` y ${formatCents(capacity.data.committedCents)} ya comprometidos en préstamos aprobados pendientes de entrega` : ""}.{" "}
              {can("capital:manage") ? <Link to="/contabilidad">Registra un aporte de capital</Link> : "Pide al dueño que registre un aporte de capital."}
            </>
          ) : overCapital ? (
            <>
              <strong>Este monto supera el capital disponible para prestar.</strong> Puedes prestar hasta {formatCents(capacity.data.availableCents)}. Baja el monto
              {can("capital:manage") ? (
                <>
                  {" "}o <Link to="/contabilidad">registra un aporte de capital</Link>
                </>
              ) : null}
              .
            </>
          ) : (
            <>
              Disponible para prestar: <strong>{formatCents(capacity.data.availableCents)}</strong>
              {capacity.data.committedCents > 0 ? ` (ya hay ${formatCents(capacity.data.committedCents)} comprometidos en préstamos pendientes de entrega)` : ""}.
            </>
          )}
        </div>
      ) : null}
      {approve.isError ? <ErrorNotice error={approve.error} /> : null}
      <div className="row">
        <Button variant="accent" loading={approve.isPending} disabled={!ready} onClick={submit}>
          Aprobar préstamo
        </Button>
        <span className="muted small">Aprobar no entrega el dinero: el préstamo queda pendiente de firma hasta que lo desembolses.</span>
      </div>
    </div>
  );
}

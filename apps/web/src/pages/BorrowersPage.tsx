import type { BorrowerView, CreateBorrowerRequest } from "@app/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useDeferredValue, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { AssignModal, useCollectors } from "../components/portfolio";
import { AlertCheckNotice } from "../components/trust";
import { Badge, Button, Card, EmptyState, ErrorNotice, Field, Loading, Modal, PageHead, useToast } from "../components/ui";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { BORROWER_STATUS_LABELS, formatDate, labelOf } from "../lib/format";
import { Pager } from "../components/Pager";
import { useBorrowersPage } from "../lib/queries";
import { dniText, phoneText } from "../lib/input-filters";
import { useEmployeeCodes, useVocabulary } from "../lib/vocabulary";

export function statusTone(status: BorrowerView["status"]) {
  return status === "ACTIVE" ? "ok" : status === "BLOCKED" ? "danger" : "neutral";
}

function NewBorrowerModal({ onClose, initial }: { onClose: () => void; initial?: { fullName: string; phone: string } }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const [form, setForm] = useState({ fullName: initial?.fullName ?? "", nationalId: "", phone: initial?.phone ?? "", address: "", employeeCode: "", privacyConsent: false });
  const [alertAcknowledgement, setAlertAcknowledgement] = useState("");
  const words = useVocabulary();
  const employeeCodes = useEmployeeCodes();

  const create = useMutation({
    mutationFn: (body: CreateBorrowerRequest) => api<{ borrower: BorrowerView }>("/borrowers", { method: "POST", body }),
    onSuccess: ({ borrower }) => {
      void queryClient.invalidateQueries({ queryKey: ["borrowers"] });
      toast(`${words.borrower} registrado.`);
      onClose();
      navigate(`/clientes/${borrower.id}`);
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    create.mutate({
      fullName: form.fullName,
      nationalId: form.nationalId,
      phone: form.phone || undefined,
      address: form.address || undefined,
      employeeCode: form.employeeCode.trim() || undefined,
      privacyConsent: form.privacyConsent,
      alertAcknowledgement: alertAcknowledgement.trim() || undefined,
    });
  }

  const set = (key: keyof typeof form) => (event: { target: { value: string } }) =>
    setForm((current) => ({ ...current, [key]: event.target.value }));

  return (
    <Modal title={words.newBorrower} onClose={onClose}>
      <form onSubmit={submit} className="stack">
        {create.isError ? <ErrorNotice error={create.error} /> : null}
        <div className="form-grid">
          <Field label="Nombre completo" wide>
            {(props) => <input {...props} value={form.fullName} onChange={set("fullName")} autoComplete="off" required />}
          </Field>
          <Field label="DNI" hint="13 dígitos, con o sin guiones">
            {(props) => <input {...props} value={form.nationalId} onChange={(event) => set("nationalId")({ target: { value: dniText(event.target.value) } })} inputMode="numeric" maxLength={15} placeholder="0801-1990-12345" required />}
          </Field>
          <Field label="Teléfono" hint="8 dígitos">
            {(props) => <input {...props} value={form.phone} onChange={(event) => set("phone")({ target: { value: phoneText(event.target.value) } })} inputMode="tel" maxLength={9} placeholder="9988-7766" />}
          </Field>
          <Field label="Dirección" wide>
            {(props) => <input {...props} value={form.address} onChange={set("address")} autoComplete="off" />}
          </Field>
          {employeeCodes ? (
            <Field label="Código de empleado (opcional)" hint="Como aparece en tu planilla; no se repite">
              {(props) => <input {...props} value={form.employeeCode} onChange={set("employeeCode")} maxLength={30} autoComplete="off" placeholder="EMP-0012" />}
            </Field>
          ) : null}
        </div>
        <AlertCheckNotice nationalId={form.nationalId} acknowledgement={alertAcknowledgement} onAcknowledgementChange={setAlertAcknowledgement} />
        <label className="check">
          <input
            type="checkbox"
            checked={form.privacyConsent}
            onChange={(event) => setForm((current) => ({ ...current, privacyConsent: event.target.checked }))}
          />
          <span>El cliente aceptó el aviso de privacidad y autoriza guardar sus datos. El DNI se guarda cifrado.</span>
        </label>
        <div className="modal-actions">
          <Button variant="secondary" type="button" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" loading={create.isPending} disabled={!form.fullName || !form.nationalId || !form.privacyConsent}>
            Guardar {words.borrower.toLowerCase()}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function BorrowersPage() {
  const { can } = useAuth();
  const words = useVocabulary();
  const canAssign = can("users:manage");
  const [search, setSearch] = useState("");
  const deferred = useDeferredValue(search.trim());
  const [offset, setOffset] = useState(0);
  // El dueño ve a todos y puede filtrar por cobrador («none» = sin cobrador). El cobrador ve solo su cartera: el servidor lo garantiza.
  const [portfolio, setPortfolio] = useState("");
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [assigning, setAssigning] = useState(false);
  const { active: collectors, nameOf } = useCollectors(canAssign);
  const borrowers = useBorrowersPage(deferred, offset, portfolio);
  const [params] = useSearchParams();
  const fromRequest = params.get("nuevo");
  const [creating, setCreating] = useState(fromRequest !== null);

  return (
    <div className="stack">
      <PageHead title={words.borrowers} subtitle={canAssign ? "Personas a las que les prestas. El DNI siempre se muestra enmascarado." : "Tu cartera: los clientes que el dueño te asignó, más los que registres tú. El DNI siempre se muestra enmascarado."}>
        {can("borrowers:write") ? <Button onClick={() => setCreating(true)}>{words.newBorrower}</Button> : null}
      </PageHead>

      <div className="row" style={{ alignItems: "end" }}>
        <div className="field" style={{ maxWidth: 420, flex: 1 }}>
          <label className="sr-only" htmlFor="buscar">
            Buscar cliente
          </label>
          <input id="buscar" type="search" placeholder="Buscar por nombre, teléfono o DNI completo" value={search} onChange={(event) => {
              setSearch(event.target.value);
              setOffset(0);
            }} />
        </div>
        {canAssign ? (
          <Field label="Cartera">
            {(props) => (
              <select
                {...props}
                value={portfolio}
                onChange={(event) => {
                  setPortfolio(event.target.value);
                  setOffset(0);
                  setSelected(new Set());
                }}
              >
                <option value="">Todos los clientes</option>
                <option value="none">Sin cobrador</option>
                {collectors.map((person) => (
                  <option key={person.id} value={person.id}>
                    De {person.fullName}
                  </option>
                ))}
              </select>
            )}
          </Field>
        ) : null}
      </div>

      {canAssign && selected.size > 0 ? (
        <div className="notice info row" role="status" style={{ alignItems: "center", justifyContent: "space-between" }}>
          <span>
            {selected.size} cliente{selected.size === 1 ? "" : "s"} elegido{selected.size === 1 ? "" : "s"}.
          </span>
          <span className="row">
            <Button small variant="secondary" onClick={() => setSelected(new Set())}>
              Quitar la selección
            </Button>
            <Button small onClick={() => setAssigning(true)}>
              Asignar a un cobrador
            </Button>
          </span>
        </div>
      ) : null}

      <Card>
        {borrowers.isPending ? (
          <Loading />
        ) : borrowers.isError ? (
          <ErrorNotice error={borrowers.error} />
        ) : borrowers.data.borrowers.length === 0 ? (
          <EmptyState title={deferred ? "Sin resultados" : portfolio === "none" ? "No hay clientes sin cobrador" : !canAssign ? "Aún no tienes clientes asignados" : "Aún no tienes clientes"}>
            {deferred
              ? "Prueba con otro nombre o teléfono."
              : portfolio
                ? "No hay clientes en esta cartera."
                : !canAssign
                  ? "Pídele al dueño que te asigne los tuyos, o registra un cliente nuevo y quedará en tu cartera."
                  : "Registra tu primer cliente para empezar."}
          </EmptyState>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  {canAssign ? (
                    <th>
                      <input
                        type="checkbox"
                        aria-label="Elegir todos los de esta página"
                        checked={borrowers.data.borrowers.length > 0 && borrowers.data.borrowers.every((borrower) => selected.has(borrower.id))}
                        onChange={(event) => setSelected(event.target.checked ? new Set([...selected, ...borrowers.data.borrowers.map((borrower) => borrower.id)]) : new Set([...selected].filter((id) => !borrowers.data.borrowers.some((borrower) => borrower.id === id))))}
                      />
                    </th>
                  ) : null}
                  <th>Nombre</th>
                  <th>DNI</th>
                  <th>Teléfono</th>
                  {canAssign ? <th>Cobrador</th> : null}
                  <th>Estado</th>
                  <th>Desde</th>
                </tr>
              </thead>
              <tbody>
                {borrowers.data.borrowers.map((borrower) => (
                  <tr key={borrower.id}>
                    {canAssign ? (
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Elegir a ${borrower.fullName}`}
                          checked={selected.has(borrower.id)}
                          onChange={(event) => setSelected((current) => (event.target.checked ? new Set([...current, borrower.id]) : new Set([...current].filter((id) => id !== borrower.id))))}
                        />
                      </td>
                    ) : null}
                    <td>
                      <Link to={`/clientes/${borrower.id}`}>{borrower.fullName}</Link>
                    </td>
                    <td>{borrower.nationalIdMasked}</td>
                    <td>{borrower.phone ?? "—"}</td>
                    {canAssign ? <td>{borrower.collectorId ? nameOf(borrower.collectorId) : <span className="muted">Sin cobrador</span>}</td> : null}
                    <td>
                      <Badge tone={statusTone(borrower.status)}>{labelOf(BORROWER_STATUS_LABELS, borrower.status)}</Badge>
                    </td>
                    <td>{formatDate(borrower.createdOn)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {borrowers.data ? <Pager page={borrowers.data.page} onChange={setOffset} /> : null}
      </Card>
      {assigning ? (
        <AssignModal
          borrowerIds={[...selected]}
          subject={`Vas a asignar ${selected.size} cliente${selected.size === 1 ? "" : "s"}`}
          onClose={() => setAssigning(false)}
          onDone={() => setSelected(new Set())}
        />
      ) : null}
      {creating ? <NewBorrowerModal onClose={() => setCreating(false)} initial={fromRequest ? { fullName: fromRequest, phone: params.get("tel") ?? "" } : undefined} /> : null}
    </div>
  );
}

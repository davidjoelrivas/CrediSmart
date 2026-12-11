import type { BorrowerView, UpdateBorrowerRequest } from "@app/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { LoansTable } from "../components/loan-parts";
import { DocumentsCard } from "../components/documents";
import { ReferencesCard } from "../components/people-cards";
import { RiskCard } from "../components/risk-guide";
import { Badge, Button, Card, ErrorNotice, Field, Loading, Modal, PageHead, useToast } from "../components/ui";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { BORROWER_STATUS_LABELS, formatDate, labelOf, whatsappLink } from "../lib/format";
import { useBorrower, useLoans } from "../lib/queries";
import { statusTone } from "./BorrowersPage";
import { PortalAccessModal } from "../components/account-modals";
import { CertificatesCard } from "../components/certificates";
import { AssignModal, useCollectors } from "../components/portfolio";
import { phoneText } from "../lib/input-filters";
import { useEmployeeCodes } from "../lib/vocabulary";

function EditModal({ borrower, onClose }: { borrower: BorrowerView; onClose: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const employeeCodes = useEmployeeCodes() || borrower.employeeCode !== null;
  const [form, setForm] = useState({
    fullName: borrower.fullName,
    phone: borrower.phone ?? "",
    address: borrower.address ?? "",
    status: borrower.status,
    employeeCode: borrower.employeeCode ?? "",
  });

  const update = useMutation({
    mutationFn: (body: UpdateBorrowerRequest) =>
      api<{ borrower: BorrowerView }>(`/borrowers/${borrower.id}`, { method: "PATCH", body }),
    onSuccess: () => {
      void queryClient.invalidateQueries();
      toast("Datos actualizados.");
      onClose();
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    update.mutate({
      fullName: form.fullName,
      phone: form.phone.trim() === "" ? null : form.phone,
      address: form.address.trim() === "" ? null : form.address,
      status: form.status,
      ...(employeeCodes ? { employeeCode: form.employeeCode.trim() === "" ? null : form.employeeCode } : {}),
    });
  }

  return (
    <Modal title="Editar cliente" onClose={onClose}>
      <form onSubmit={submit} className="stack">
        {update.isError ? <ErrorNotice error={update.error} /> : null}
        <div className="form-grid">
          <Field label="Nombre completo" wide>
            {(props) => <input {...props} value={form.fullName} onChange={(event) => setForm({ ...form, fullName: event.target.value })} />}
          </Field>
          <Field label="Teléfono">
            {(props) => <input {...props} value={form.phone} inputMode="tel" maxLength={9} onChange={(event) => setForm({ ...form, phone: phoneText(event.target.value) })} />}
          </Field>
          <Field label="Estado" hint="Un cliente bloqueado no debería recibir nuevos préstamos">
            {(props) => (
              <select {...props} value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value as BorrowerView["status"] })}>
                {Object.entries(BORROWER_STATUS_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Dirección" wide>
            {(props) => <input {...props} value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} />}
          </Field>
          {employeeCodes ? (
            <Field label="Código de empleado" hint="Como aparece en tu planilla; no se repite">
              {(props) => <input {...props} value={form.employeeCode} maxLength={30} onChange={(event) => setForm({ ...form, employeeCode: event.target.value })} />}
            </Field>
          ) : null}
        </div>
        <p className="muted small">El DNI no se puede cambiar: es la identidad del cliente.</p>
        <div className="modal-actions">
          <Button variant="secondary" type="button" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" loading={update.isPending}>
            Guardar cambios
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function BorrowerDetailPage() {
  const { id = "" } = useParams();
  const { can } = useAuth();
  const borrower = useBorrower(id);
  const loans = useLoans({ borrowerId: id });
  const [editing, setEditing] = useState(false);
  const [access, setAccess] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const { nameOf } = useCollectors(can("users:manage"));
  const employeeCodes = useEmployeeCodes();

  if (borrower.isPending) {
    return <Loading />;
  }
  if (borrower.isError) {
    return <ErrorNotice error={borrower.error} />;
  }
  const data = borrower.data;
  const whatsapp = whatsappLink(data.phone, `Hola ${data.fullName.split(" ")[0]}, te escribimos de parte de tu prestamista.`);

  return (
    <div className="stack">
      <PageHead
        title={data.fullName}
        subtitle={
          <>
            <Link to="/clientes">← Clientes</Link>
          </>
        }
      >
        {whatsapp ? (
          <a className="btn secondary" href={whatsapp} target="_blank" rel="noreferrer">
            WhatsApp
          </a>
        ) : null}
        {can("borrowers:write") ? (
          <Button variant="secondary" onClick={() => setEditing(true)}>
            Editar
          </Button>
        ) : null}
        {can("users:manage") && data.status === "ACTIVE" ? (
          <Button variant="secondary" onClick={() => setAccess(true)}>
            Dar acceso al portal
          </Button>
        ) : null}
        {can("loans:approve") && data.status === "ACTIVE" ? (
          <Link className="btn accent" to={`/prestamos/nuevo?cliente=${data.id}`}>
            Nuevo préstamo
          </Link>
        ) : null}
      </PageHead>

      <div className="grid cols-2">
        <Card title="Datos del cliente">
          <dl className="kv">
            <dt>DNI</dt>
            <dd>{data.nationalIdMasked}</dd>
            <dt>Teléfono</dt>
            <dd>{data.phone ?? "—"}</dd>
            <dt>Dirección</dt>
            <dd>{data.address ?? "—"}</dd>
            <dt>Estado</dt>
            <dd>
              <Badge tone={statusTone(data.status)}>{labelOf(BORROWER_STATUS_LABELS, data.status)}</Badge>
            </dd>
            {can("users:manage") ? (
              <>
                <dt>Cobrador</dt>
                <dd>
                  {data.collectorId ? nameOf(data.collectorId) : <span className="muted">Sin cobrador</span>}{" "}
                  <Button variant="secondary" small onClick={() => setAssigning(true)}>
                    Cambiar
                  </Button>
                </dd>
              </>
            ) : null}
            {data.employeeCode || employeeCodes ? (
              <>
                <dt>Código de empleado</dt>
                <dd>{data.employeeCode ?? <span className="muted">Sin código</span>}</dd>
              </>
            ) : null}
            <dt>Registrado</dt>
            <dd>{formatDate(data.createdOn)}</dd>
            <dt>Aviso de privacidad</dt>
            <dd>{data.privacyConsentOn ? `Aceptado el ${formatDate(data.privacyConsentOn)}` : "Pendiente"}</dd>
          </dl>
        </Card>
      </div>

      <RiskCard borrowerId={data.id} />

      <CertificatesCard borrowerId={data.id} canIssue={can("loans:approve")} />

      <ReferencesCard borrowerId={data.id} canEdit={can("borrowers:write")} />

      <DocumentsCard
        title="Documentos"
        queryKey={["documents", data.id]}
        listPath={`/borrowers/${data.id}/documents`}
        uploadPath={`/borrowers/${data.id}/documents`}
        kinds={["ID_FRONT", "ID_BACK", "PROOF_OF_ADDRESS", "OTHER"]}
        canUpload={can("borrowers:write")}
        canRemove={can("borrowers:write")}
        emptyTitle="Sin documentos todavía"
        emptyHint="Sube una foto del DNI (frente y reverso) o un comprobante de domicilio."
      />

      <Card title="Préstamos">
        {loans.isPending ? <Loading /> : loans.isError ? <ErrorNotice error={loans.error} /> : <LoansTable loans={loans.data} showBorrower={false} />}
      </Card>
      {access ? <PortalAccessModal borrowerId={data.id} borrowerName={data.fullName} hasPhone={Boolean(data.phone)} onClose={() => setAccess(false)} /> : null}
      {editing ? <EditModal borrower={data} onClose={() => setEditing(false)} /> : null}
      {assigning ? <AssignModal borrowerIds={[data.id]} subject={`Cobrador de ${data.fullName}`} current={data.collectorId} onClose={() => setAssigning(false)} /> : null}
    </div>
  );
}

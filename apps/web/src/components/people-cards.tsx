import type { BorrowerReferenceView, GuarantorView, SetGuarantorRequest } from "@app/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { api } from "../lib/api";
import { Button, Card, EmptyState, ErrorNotice, Field, Loading, Modal, useToast } from "./ui";
import { dniText, phoneText } from "../lib/input-filters";

const MAX_REFERENCES = 5;

function AddReferenceModal({ borrowerId, onClose }: { borrowerId: string; onClose: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState({ fullName: "", phone: "", relationship: "" });

  const add = useMutation({
    mutationFn: () =>
      api(`/borrowers/${borrowerId}/references`, {
        method: "POST",
        body: { fullName: form.fullName, phone: form.phone, relationship: form.relationship || undefined },
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["references", borrowerId] });
      toast("Referencia agregada.");
      onClose();
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    add.mutate();
  }

  return (
    <Modal title="Nueva referencia personal" onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        {add.isError ? <ErrorNotice error={add.error} /> : null}
        <div className="form-grid">
          <Field label="Nombre completo" wide>
            {(props) => <input {...props} value={form.fullName} maxLength={200} onChange={(event) => setForm({ ...form, fullName: event.target.value })} />}
          </Field>
          <Field label="Teléfono">
            {(props) => <input {...props} inputMode="tel" value={form.phone} maxLength={9} onChange={(event) => setForm({ ...form, phone: phoneText(event.target.value) })} />}
          </Field>
          <Field label="Relación con el cliente (opcional)" hint="Hermano, vecino, jefe…">
            {(props) => <input {...props} value={form.relationship} maxLength={60} onChange={(event) => setForm({ ...form, relationship: event.target.value })} />}
          </Field>
        </div>
        <div className="modal-actions">
          <Button variant="secondary" type="button" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" loading={add.isPending} disabled={form.fullName.trim().length < 3 || form.phone.trim().length < 8}>
            Guardar referencia
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** Personas que pueden confirmar quién es el cliente. */
export function ReferencesCard({ borrowerId, canEdit }: { borrowerId: string; canEdit: boolean }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const references = useQuery({
    queryKey: ["references", borrowerId],
    queryFn: () => api<{ references: BorrowerReferenceView[] }>(`/borrowers/${borrowerId}/references`),
    select: (data) => data.references,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api(`/borrowers/${borrowerId}/references/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["references", borrowerId] });
      toast("Referencia quitada.");
    },
  });
  const full = (references.data?.length ?? 0) >= MAX_REFERENCES;

  return (
    <Card
      title="Referencias personales"
      action={
        canEdit ? (
          <Button variant="secondary" small disabled={full} onClick={() => setAdding(true)}>
            Agregar referencia
          </Button>
        ) : undefined
      }
    >
      {remove.isError ? <ErrorNotice error={remove.error} /> : null}
      {references.isPending ? (
        <Loading />
      ) : references.isError ? (
        <ErrorNotice error={references.error} />
      ) : references.data.length === 0 ? (
        <EmptyState title="Sin referencias todavía">Anota a quién llamar para confirmar quién es el cliente (hasta {MAX_REFERENCES}).</EmptyState>
      ) : (
        <div className="table-wrap compact">
          <table>
            <thead>
              <tr>
                <th>Nombre</th>
                <th>Teléfono</th>
                <th>Relación</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {references.data.map((reference) => (
                <tr key={reference.id}>
                  <td>{reference.fullName}</td>
                  <td>{reference.phone}</td>
                  <td>{reference.relationship ?? "—"}</td>
                  <td>
                    {canEdit ? (
                      <Button variant="secondary" small loading={remove.isPending && remove.variables === reference.id} onClick={() => remove.mutate(reference.id)}>
                        Quitar
                      </Button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {adding ? <AddReferenceModal borrowerId={borrowerId} onClose={() => setAdding(false)} /> : null}
    </Card>
  );
}

function GuarantorModal({ loanId, current, onClose }: { loanId: string; current: GuarantorView | null; onClose: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState({
    fullName: current?.fullName ?? "",
    nationalId: "",
    phone: current?.phone ?? "",
    address: current?.address ?? "",
    relationship: current?.relationship ?? "",
  });

  const save = useMutation({
    mutationFn: () => {
      const body: SetGuarantorRequest = {
        fullName: form.fullName,
        nationalId: form.nationalId,
        phone: form.phone,
        address: form.address || undefined,
        relationship: form.relationship || undefined,
      };
      return api(`/loans/${loanId}/guarantor`, { method: "PUT", body });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["guarantor", loanId] });
      toast("Fiador guardado. Genera el contrato otra vez para que lo incluya.");
      onClose();
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    save.mutate();
  }

  return (
    <Modal title={current ? "Cambiar fiador" : "Agregar fiador"} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        {save.isError ? <ErrorNotice error={save.error} /> : null}
        <div className="form-grid">
          <Field label="Nombre completo" wide>
            {(props) => <input {...props} value={form.fullName} maxLength={200} onChange={(event) => setForm({ ...form, fullName: event.target.value })} />}
          </Field>
          <Field label="DNI del fiador" hint={current ? `Vuelve a escribirlo para confirmar (hoy: ${current.nationalIdMasked})` : "Con o sin guiones"}>
            {(props) => <input {...props} inputMode="numeric" value={form.nationalId} maxLength={15} onChange={(event) => setForm({ ...form, nationalId: dniText(event.target.value) })} />}
          </Field>
          <Field label="Teléfono">
            {(props) => <input {...props} inputMode="tel" value={form.phone} maxLength={9} onChange={(event) => setForm({ ...form, phone: phoneText(event.target.value) })} />}
          </Field>
          <Field label="Dirección (opcional)" wide>
            {(props) => <input {...props} value={form.address} maxLength={300} onChange={(event) => setForm({ ...form, address: event.target.value })} />}
          </Field>
          <Field label="Relación con el cliente (opcional)">
            {(props) => <input {...props} value={form.relationship} maxLength={60} onChange={(event) => setForm({ ...form, relationship: event.target.value })} />}
          </Field>
        </div>
        <div className="modal-actions">
          <Button variant="secondary" type="button" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" loading={save.isPending} disabled={form.fullName.trim().length < 3 || !form.nationalId.trim() || form.phone.trim().length < 8}>
            Guardar fiador
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** El fiador del préstamo: quién responde si el cliente no paga. Aparece en el contrato y el pagaré. */
export function GuarantorCard({ loanId, canEdit }: { loanId: string; canEdit: boolean }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const guarantor = useQuery({
    queryKey: ["guarantor", loanId],
    queryFn: () => api<{ guarantor: GuarantorView | null }>(`/loans/${loanId}/guarantor`),
    select: (data) => data.guarantor,
  });
  const remove = useMutation({
    mutationFn: () => api(`/loans/${loanId}/guarantor`, { method: "DELETE" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["guarantor", loanId] });
      toast("Fiador quitado.");
    },
  });

  if (guarantor.isPending) {
    return null;
  }
  if (guarantor.isError) {
    return <ErrorNotice error={guarantor.error} />;
  }
  const current = guarantor.data;
  if (!current && !canEdit) {
    return null;
  }

  return (
    <Card
      title="Fiador"
      action={
        canEdit ? (
          <Button variant="secondary" small onClick={() => setEditing(true)}>
            {current ? "Cambiar fiador" : "Agregar fiador"}
          </Button>
        ) : undefined
      }
    >
      {remove.isError ? <ErrorNotice error={remove.error} /> : null}
      {current ? (
        <>
          <dl className="kv">
            <dt>Nombre</dt>
            <dd>{current.fullName}</dd>
            <dt>DNI</dt>
            <dd>{current.nationalIdMasked}</dd>
            <dt>Teléfono</dt>
            <dd>{current.phone}</dd>
            <dt>Dirección</dt>
            <dd>{current.address ?? "—"}</dd>
            <dt>Relación</dt>
            <dd>{current.relationship ?? "—"}</dd>
          </dl>
          {canEdit ? (
            <Button variant="secondary" small loading={remove.isPending} onClick={() => remove.mutate()}>
              Quitar fiador
            </Button>
          ) : null}
        </>
      ) : (
        <EmptyState title="Sin fiador">Si alguien responde por este préstamo, regístralo aquí y saldrá en el contrato y el pagaré.</EmptyState>
      )}
      {editing ? <GuarantorModal loanId={loanId} current={current} onClose={() => setEditing(false)} /> : null}
    </Card>
  );
}

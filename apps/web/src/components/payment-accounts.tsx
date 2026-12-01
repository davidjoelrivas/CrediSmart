import type { AddPaymentAccountRequest, PaymentAccountView } from "@app/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { api } from "../lib/api";
import { Badge, Button, Card, EmptyState, ErrorNotice, Field, Loading, Modal, useToast } from "./ui";

export const ACCOUNT_TYPE_LABELS: Record<string, string> = {
  SAVINGS: "Cuenta de ahorro",
  CHECKING: "Cuenta de cheques",
  WALLET: "Billetera móvil",
};

const OWNER_KEY = ["payment-accounts"] as const;
const PORTAL_KEY = ["portal-payment-accounts"] as const;

function AddAccountModal({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState<AddPaymentAccountRequest>({ bankName: "", holderName: "", accountNumber: "", accountType: "SAVINGS" });

  const add = useMutation({
    mutationFn: () => api("/payment-accounts", { method: "POST", body: form }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: OWNER_KEY });
      toast("Cuenta agregada. Tus clientes ya la ven en su portal.");
      onClose();
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    add.mutate();
  }

  return (
    <Modal title="Nueva cuenta para recibir pagos" onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        {add.isError ? <ErrorNotice error={add.error} /> : null}
        <div className="form-grid">
          <Field label="Banco o billetera" hint="Por ejemplo: Banco Atlántida, BAC, Tigo Money">
            {(props) => <input {...props} value={form.bankName} maxLength={80} onChange={(event) => setForm({ ...form, bankName: event.target.value })} />}
          </Field>
          <Field label="Tipo">
            {(props) => (
              <select {...props} value={form.accountType} onChange={(event) => setForm({ ...form, accountType: event.target.value as AddPaymentAccountRequest["accountType"] })}>
                {Object.entries(ACCOUNT_TYPE_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Nombre del titular">
            {(props) => <input {...props} value={form.holderName} maxLength={120} onChange={(event) => setForm({ ...form, holderName: event.target.value })} />}
          </Field>
          <Field label="Número de cuenta o teléfono">
            {(props) => <input {...props} value={form.accountNumber} maxLength={40} onChange={(event) => setForm({ ...form, accountNumber: event.target.value })} />}
          </Field>
        </div>
        <div className="modal-actions">
          <Button variant="secondary" type="button" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" loading={add.isPending} disabled={!form.bankName.trim() || !form.holderName.trim() || !form.accountNumber.trim()}>
            Guardar cuenta
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** El dueño administra a qué cuentas pueden pagar sus clientes. */
export function PaymentAccountsCard() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const accounts = useQuery({
    queryKey: OWNER_KEY,
    queryFn: () => api<{ accounts: PaymentAccountView[] }>("/payment-accounts"),
    select: (data) => data.accounts,
  });
  const deactivate = useMutation({
    mutationFn: (id: string) => api(`/payment-accounts/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: OWNER_KEY });
      toast("Cuenta desactivada. Tus clientes ya no la ven.");
    },
  });

  return (
    <Card
      title="Cuentas para recibir pagos"
      action={
        <Button variant="secondary" small onClick={() => setAdding(true)}>
          Agregar cuenta
        </Button>
      }
    >
      <p className="muted small">Tus clientes ven estas cuentas en su portal para saber a dónde depositar o transferir.</p>
      {deactivate.isError ? <ErrorNotice error={deactivate.error} /> : null}
      {accounts.isPending ? (
        <Loading />
      ) : accounts.isError ? (
        <ErrorNotice error={accounts.error} />
      ) : accounts.data.length === 0 ? (
        <EmptyState title="Todavía no hay cuentas">Agrega la cuenta de banco o billetera donde recibes los pagos.</EmptyState>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Banco</th>
                <th>Titular</th>
                <th>Cuenta</th>
                <th>Estado</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {accounts.data.map((account) => (
                <tr key={account.id}>
                  <td>
                    {account.bankName}
                    <div className="muted small">{ACCOUNT_TYPE_LABELS[account.accountType]}</div>
                  </td>
                  <td>{account.holderName}</td>
                  <td>{account.accountNumber}</td>
                  <td>{account.active ? <Badge tone="ok">Visible al cliente</Badge> : <Badge tone="neutral">Desactivada</Badge>}</td>
                  <td>
                    {account.active ? (
                      <Button variant="secondary" small loading={deactivate.isPending && deactivate.variables === account.id} onClick={() => deactivate.mutate(account.id)}>
                        Desactivar
                      </Button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {adding ? <AddAccountModal onClose={() => setAdding(false)} /> : null}
    </Card>
  );
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Lo que ve el cliente: a dónde pagar, con el número listo para copiar. */
export function PortalAccountsCard() {
  const toast = useToast();
  const accounts = useQuery({
    queryKey: PORTAL_KEY,
    queryFn: () => api<{ accounts: PaymentAccountView[] }>("/portal/payment-accounts"),
    select: (data) => data.accounts,
  });

  if (accounts.isPending || accounts.isError || accounts.data.length === 0) {
    return null;
  }
  return (
    <Card title="Dónde pagar">
      <p className="muted small">Después de pagar, usa «Reportar un pago» para avisar y recibir tu recibo.</p>
      <div className="table-wrap compact">
        <table>
          <tbody>
            {accounts.data.map((account) => (
              <tr key={account.id}>
                <td>
                  <strong>{account.bankName}</strong>
                  <div className="muted small">
                    {ACCOUNT_TYPE_LABELS[account.accountType]} · {account.holderName}
                  </div>
                </td>
                <td>{account.accountNumber}</td>
                <td>
                  <Button
                    variant="secondary"
                    small
                    onClick={async () => toast((await copyText(account.accountNumber)) ? "Número copiado." : "No se pudo copiar; selecciónalo y cópialo a mano.")}
                  >
                    Copiar
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

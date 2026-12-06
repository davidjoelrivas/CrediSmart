import type { CreateUserRequest } from "@app/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { PaymentAccountsCard } from "../components/payment-accounts";
import { currentMonth, ReassignModal, useCollectorResults } from "../components/portfolio";
import { ResetTwoFactorModal } from "../components/two-factor";
import { Badge, Button, Card, ErrorNotice, Field, Loading, Modal, PageHead, useToast } from "../components/ui";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { ROLE_LABELS, labelOf } from "../lib/format";
import { keys, useUsers } from "../lib/queries";
import { phoneText } from "../lib/input-filters";

function NewUserModal({ onClose }: { onClose: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState({ role: "COLLECTOR", fullName: "", email: "", phone: "", password: "" });

  const create = useMutation({
    mutationFn: (body: CreateUserRequest) => api("/users", { method: "POST", body }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: keys.users });
      toast("Usuario creado. Entrégale su contraseña en persona.");
      onClose();
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    create.mutate({
      role: form.role as CreateUserRequest["role"],
      fullName: form.fullName,
      email: form.email || undefined,
      phone: form.phone || undefined,
      password: form.password,
    });
  }

  return (
    <Modal title="Nuevo usuario" onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        {create.isError ? <ErrorNotice error={create.error} /> : null}
        <div className="form-grid">
          <Field label="Nombre completo" wide>
            {(props) => <input {...props} value={form.fullName} onChange={(event) => setForm({ ...form, fullName: event.target.value })} />}
          </Field>
          <Field label="Rol" hint="El cobrador cobra y registra clientes. El contador solo consulta.">
            {(props) => (
              <select {...props} value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value })}>
                <option value="COLLECTOR">Cobrador</option>
                <option value="ACCOUNTANT">Contador</option>
                <option value="OWNER">Dueño (control total)</option>
              </select>
            )}
          </Field>
          <Field label="Correo">
            {(props) => <input {...props} type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} />}
          </Field>
          <Field label="Teléfono" hint="Sirve para iniciar sesión si no tiene correo">
            {(props) => <input {...props} value={form.phone} inputMode="tel" maxLength={9} onChange={(event) => setForm({ ...form, phone: phoneText(event.target.value) })} />}
          </Field>
          <Field label="Contraseña inicial" hint="Mínimo 10 caracteres. Que la cambie después." wide>
            {(props) => <input {...props} type="password" autoComplete="new-password" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} />}
          </Field>
        </div>
        <div className="modal-actions">
          <Button variant="secondary" type="button" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" loading={create.isPending} disabled={!form.fullName || (!form.email && !form.phone) || form.password.length < 10}>
            Crear usuario
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** Contraseña provisional para quien la olvidó. Se muestra una sola vez y se cierran sus sesiones abiertas. */
function ResetPasswordModal({ userId, fullName, onClose }: { userId: string; fullName: string; onClose: () => void }) {
  const toast = useToast();
  const reset = useMutation({
    mutationFn: () => api<{ fullName: string; temporaryPassword: string }>(`/users/${userId}/reset-password`, { method: "POST" }),
  });

  if (reset.data) {
    const text = `Tu nueva contraseña provisional de CrediSmart: ${reset.data.temporaryPassword}\nCámbiala al entrar.`;
    return (
      <Modal title={`Contraseña provisional · ${fullName}`} onClose={onClose}>
        <div className="stack">
          <div className="notice">Anótala ahora: <strong>no se vuelve a mostrar</strong>. Entrégasela en persona o por un medio de tu confianza. Sus sesiones abiertas ya se cerraron.</div>
          <dl className="kv">
            <dt>Contraseña</dt>
            <dd style={{ fontFamily: "ui-monospace, Consolas, monospace" }}>{reset.data.temporaryPassword}</dd>
          </dl>
          <div className="modal-actions">
            <Button variant="secondary" onClick={() => navigator.clipboard.writeText(text).then(() => toast("Copiado."), () => toast("No se pudo copiar.", "danger"))}>
              Copiar
            </Button>
            <Button onClick={onClose}>Listo</Button>
          </div>
        </div>
      </Modal>
    );
  }
  return (
    <Modal title={`Restablecer contraseña · ${fullName}`} onClose={onClose}>
      <div className="stack">
        {reset.isError ? <ErrorNotice error={reset.error} /> : null}
        <p>Se creará una contraseña provisional para <strong>{fullName}</strong> y se cerrarán todas sus sesiones abiertas. La contraseña de antes dejará de servir.</p>
        <div className="modal-actions">
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="accent" loading={reset.isPending} onClick={() => reset.mutate()}>
            Crear contraseña provisional
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export function UsersPage() {
  const users = useUsers();
  const { user: me } = useAuth();
  const [creating, setCreating] = useState(false);
  const [resetting, setResetting] = useState<{ id: string; fullName: string } | null>(null);
  const [resettingTwoFactor, setResettingTwoFactor] = useState<{ id: string; fullName: string } | null>(null);
  const [reassigning, setReassigning] = useState<{ id: string; fullName: string; clients: number } | null>(null);
  // Cuántos clientes tiene cada cobrador (de los resultados del mes: el conteo no depende del mes).
  const results = useCollectorResults(currentMonth());
  const clientsOf = (id: string) => results.data?.rows.find((row) => row.collectorId === id)?.borrowers ?? 0;
  const queryClient = useQueryClient();

  return (
    <div className="stack">
      <PageHead title="Equipo" subtitle="Quién puede entrar al sistema y qué puede hacer.">
        <Button onClick={() => setCreating(true)}>Nuevo usuario</Button>
      </PageHead>

      <Card>
        {users.isPending ? (
          <Loading />
        ) : users.isError ? (
          <ErrorNotice error={users.error} />
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Nombre</th>
                  <th>Rol</th>
                  <th>Acceso</th>
                  <th>Cartera</th>
                  <th>Dos pasos</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {users.data.map((user) => (
                  <tr key={user.id}>
                    <td>{user.fullName}</td>
                    <td>
                      <Badge tone={user.role === "OWNER" ? "info" : "neutral"}>{labelOf(ROLE_LABELS, user.role)}</Badge>
                    </td>
                    <td>{user.email ?? user.phone}</td>
                    <td>{user.role === "COLLECTOR" ? `${clientsOf(user.id)} cliente${clientsOf(user.id) === 1 ? "" : "s"}` : <span className="muted">—</span>}</td>
                    <td>{user.twoFactor ? <Badge tone="ok">Activada</Badge> : <span className="muted">No</span>}</td>
                    <td>
                      {user.id !== me?.id ? (
                        <div className="row">
                          <Button variant="secondary" small onClick={() => setResetting({ id: user.id, fullName: user.fullName })}>
                            Restablecer contraseña
                          </Button>
                          {user.role === "COLLECTOR" && clientsOf(user.id) > 0 ? (
                            <Button variant="secondary" small onClick={() => setReassigning({ id: user.id, fullName: user.fullName, clients: clientsOf(user.id) })}>
                              Pasar su cartera
                            </Button>
                          ) : null}
                          {user.twoFactor ? (
                            <Button variant="secondary" small onClick={() => setResettingTwoFactor({ id: user.id, fullName: user.fullName })}>
                              Quitar dos pasos
                            </Button>
                          ) : null}
                        </div>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <PaymentAccountsCard />

      <Card title="¿Qué puede hacer cada rol?">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Acción</th>
                <th>Dueño</th>
                <th>Cobrador</th>
                <th>Contador</th>
              </tr>
            </thead>
            <tbody>
              {[
                ["Ver tablero y préstamos", "✔", "✔", "✔"],
                ["Registrar clientes", "✔", "✔", "—"],
                ["Registrar pagos y emitir recibos", "✔", "✔", "—"],
                ["Aprobar y desembolsar préstamos", "✔", "—", "—"],
                ["Revertir pagos", "✔", "—", "—"],
                ["Ver la bitácora", "✔", "—", "✔"],
                ["Administrar usuarios", "✔", "—", "—"],
              ].map(([action, owner, collector, accountant]) => (
                <tr key={action}>
                  <td>{action}</td>
                  <td>{owner}</td>
                  <td>{collector}</td>
                  <td>{accountant}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      {creating ? <NewUserModal onClose={() => setCreating(false)} /> : null}
      {resetting ? <ResetPasswordModal userId={resetting.id} fullName={resetting.fullName} onClose={() => setResetting(null)} /> : null}
      {reassigning ? <ReassignModal from={reassigning} clients={reassigning.clients} onClose={() => setReassigning(null)} /> : null}
      {resettingTwoFactor ? (
        <ResetTwoFactorModal
          path={`/users/${resettingTwoFactor.id}/two-factor/reset`}
          fullName={resettingTwoFactor.fullName}
          onClose={() => setResettingTwoFactor(null)}
          onDone={() => void queryClient.invalidateQueries({ queryKey: keys.users })}
        />
      ) : null}
    </div>
  );
}

import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { api } from "../lib/api";
import { Button, ErrorNotice, Field, Modal, useToast } from "./ui";

/** Cambio de contraseña de quien está conectado (cualquier rol). */
export function ChangePasswordModal({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");

  const change = useMutation({
    mutationFn: () => api("/auth/change-password", { method: "POST", body: { currentPassword: current, newPassword: next } }),
    onSuccess: () => {
      toast("Contraseña cambiada. Las demás sesiones abiertas se cerraron.");
      onClose();
    },
  });

  const mismatch = repeat !== "" && repeat !== next;
  function submit(event: FormEvent) {
    event.preventDefault();
    change.mutate();
  }

  return (
    <Modal title="Cambiar mi contraseña" onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        {change.isError ? <ErrorNotice error={change.error} /> : null}
        <Field label="Contraseña actual">
          {(props) => <input {...props} type="password" autoComplete="current-password" value={current} onChange={(event) => setCurrent(event.target.value)} />}
        </Field>
        <Field label="Contraseña nueva" hint="Mínimo 10 caracteres. Usa algo que solo tú conozcas.">
          {(props) => <input {...props} type="password" autoComplete="new-password" value={next} onChange={(event) => setNext(event.target.value)} />}
        </Field>
        <Field label="Repite la contraseña nueva" error={mismatch ? "No coincide" : null}>
          {(props) => <input {...props} type="password" autoComplete="new-password" value={repeat} onChange={(event) => setRepeat(event.target.value)} />}
        </Field>
        <div className="modal-actions">
          <Button variant="secondary" type="button" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" loading={change.isPending} disabled={!current || next.length < 10 || next !== repeat}>
            Cambiar contraseña
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** Da acceso al portal a un cliente y muestra su contraseña provisional una sola vez. */
export function PortalAccessModal({ borrowerId, borrowerName, hasPhone, onClose }: { borrowerId: string; borrowerName: string; hasPhone: boolean; onClose: () => void }) {
  const toast = useToast();
  const [email, setEmail] = useState("");
  const create = useMutation({
    mutationFn: () => api<{ login: string; temporaryPassword: string }>(`/borrowers/${borrowerId}/portal-access`, { method: "POST", body: { email: email || undefined } }),
  });

  if (create.data) {
    const text = `Tu acceso a CrediSmart:\nUsuario: ${create.data.login}\nContraseña provisional: ${create.data.temporaryPassword}\nCámbiala al entrar.`;
    return (
      <Modal title="Acceso creado" onClose={onClose}>
        <div className="stack">
          <div className="notice warn">Anota o envía estos datos ahora: <strong>la contraseña no se vuelve a mostrar</strong>. El cliente puede cambiarla al entrar.</div>
          <dl className="kv">
            <dt>Cliente</dt>
            <dd>{borrowerName}</dd>
            <dt>Usuario</dt>
            <dd>{create.data.login}</dd>
            <dt>Contraseña provisional</dt>
            <dd style={{ fontFamily: "ui-monospace, Consolas, monospace" }}>{create.data.temporaryPassword}</dd>
          </dl>
          <div className="modal-actions">
            <Button variant="secondary" onClick={() => navigator.clipboard.writeText(text).then(() => toast("Copiado."), () => toast("No se pudo copiar.", "danger"))}>
              Copiar mensaje
            </Button>
            <Button onClick={onClose}>Listo</Button>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title="Dar acceso al portal" onClose={onClose}>
      <div className="stack">
        {create.isError ? <ErrorNotice error={create.error} /> : null}
        <p>
          {borrowerName} podrá entrar a ver sus préstamos, sus cuotas y avisar sus pagos. {hasPhone ? "Entrará con su teléfono." : "No tiene teléfono registrado: indica un correo para su acceso."}
        </p>
        {!hasPhone ? (
          <Field label="Correo del cliente">
            {(props) => <input {...props} type="email" value={email} onChange={(event) => setEmail(event.target.value)} />}
          </Field>
        ) : null}
        <div className="modal-actions">
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="accent" loading={create.isPending} disabled={!hasPhone && !email} onClick={() => create.mutate()}>
            Crear acceso
          </Button>
        </div>
      </div>
    </Modal>
  );
}

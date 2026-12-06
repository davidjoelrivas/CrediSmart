import type { AccountEmailView } from "@app/contracts";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { api } from "../lib/api";
import { NewPasswordFields } from "./form-parts";
import { Badge, Button, ErrorNotice, Field, Loading, Modal, useToast } from "./ui";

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
        <NewPasswordFields value={next} repeat={repeat} onChange={setNext} onRepeatChange={setRepeat} hint="Mínimo 10 caracteres. Usa algo que solo tú conozcas." />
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

/**
 * «Mi correo»: agregar o cambiar el correo de la cuenta (se comprueba con un código de 6 dígitos) y encender o apagar los
 * avisos por correo. Con el correo comprobado, la persona puede recuperar su contraseña sola.
 */
export function EmailModal({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const account = useQuery({ queryKey: ["account-email"], queryFn: () => api<{ account: AccountEmailView }>("/account/email"), select: (data) => data.account });
  const [email, setEmail] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [codeSentTo, setCodeSentTo] = useState<string | null>(null);

  const saved = (data: { account: AccountEmailView }) => queryClient.setQueryData(["account-email"], data);
  const sendCode = useMutation({
    mutationFn: (address: string) => api("/account/email/code", { method: "POST", body: { email: address } }),
    onSuccess: (_data, address) => {
      setCodeSentTo(address.trim().toLowerCase());
      setCode("");
      toast("Te enviamos un código. Revisa también la carpeta de spam.");
    },
  });
  const verify = useMutation({
    mutationFn: () => api<{ account: AccountEmailView }>("/account/email/verify", { method: "POST", body: { code } }),
    onSuccess: (data) => {
      saved(data);
      setCodeSentTo(null);
      setEmail(null);
      toast("Correo comprobado.");
    },
  });
  const notifications = useMutation({
    mutationFn: (enabled: boolean) => api<{ account: AccountEmailView }>("/account/email/notifications", { method: "PUT", body: { enabled } }),
    onSuccess: saved,
  });

  if (!account.data) {
    return (
      <Modal title="Mi correo" onClose={onClose}>
        {account.isError ? <ErrorNotice error={account.error} /> : <Loading label="Cargando…" />}
      </Modal>
    );
  }
  const current = account.data;
  const typed = email ?? current.email ?? "";
  const error = sendCode.error ?? verify.error ?? notifications.error;

  return (
    <Modal title="Mi correo" onClose={onClose}>
      <div className="stack">
        {error ? <ErrorNotice error={error} /> : null}
        <p>
          {current.email ? (
            <>
              <strong>{current.email}</strong> {current.verified ? <Badge tone="ok">Comprobado</Badge> : <Badge tone="warn">Sin comprobar</Badge>}
            </>
          ) : (
            "Tu cuenta todavía no tiene correo."
          )}
        </p>
        {current.mailEnabled ? (
          <>
            <p className="muted small">Con tu correo comprobado puedes recuperar tu contraseña tú solo y recibir tus avisos también por correo.</p>
            {codeSentTo ? (
              <form
                className="stack"
                onSubmit={(event) => {
                  event.preventDefault();
                  verify.mutate();
                }}
              >
                <Field label={`Código que llegó a ${codeSentTo}`} hint="Son 6 dígitos y vencen en 15 minutos.">
                  {(props) => <input {...props} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))} />}
                </Field>
                <div className="modal-actions">
                  <Button variant="secondary" type="button" loading={sendCode.isPending} onClick={() => sendCode.mutate(codeSentTo)}>
                    Enviar otro código
                  </Button>
                  <Button type="submit" loading={verify.isPending} disabled={code.length !== 6}>
                    Comprobar
                  </Button>
                </div>
              </form>
            ) : (
              <form
                className="stack"
                onSubmit={(event) => {
                  event.preventDefault();
                  sendCode.mutate(typed);
                }}
              >
                <Field label={current.email ? "Correo (puedes cambiarlo)" : "Correo"}>
                  {(props) => <input {...props} type="email" autoComplete="email" autoCapitalize="none" value={typed} onChange={(event) => setEmail(event.target.value)} />}
                </Field>
                <Button type="submit" variant={current.verified ? "secondary" : "primary"} loading={sendCode.isPending} disabled={!typed.includes("@")}>
                  {current.verified && typed.trim().toLowerCase() === current.email ? "Ya está comprobado" : "Enviarme un código"}
                </Button>
              </form>
            )}
            <label className="check">
              <input type="checkbox" checked={current.verified && current.notifications} disabled={!current.verified || notifications.isPending} onChange={(event) => notifications.mutate(event.target.checked)} /> Recibir mis avisos
              también por correo
            </label>
          </>
        ) : (
          <div className="notice info">El envío de correos todavía no está activo en CrediSmart. Tus avisos siguen llegando a la campana.</div>
        )}
        <div className="modal-actions">
          <Button variant="secondary" onClick={onClose}>
            Cerrar
          </Button>
        </div>
      </div>
    </Modal>
  );
}

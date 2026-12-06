import type { TwoFactorSetupView, TwoFactorStatusView } from "@app/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import qrcode from "qrcode-generator";
import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useTwoFactorStatus } from "../lib/queries";
import { BrandMark } from "./PublicShell";
import { Badge, Button, ErrorNotice, Field, Loading, Modal, useToast } from "./ui";

/** El código QR que lee la app autenticadora. Siempre negro sobre blanco: así lo leen todas las cámaras, también con el tema oscuro. */
export function QrCode({ value, label }: { value: string; label: string }) {
  const { size, path } = useMemo(() => {
    const qr = qrcode(0, "M");
    qr.addData(value);
    qr.make();
    const count = qr.getModuleCount();
    let d = "";
    for (let row = 0; row < count; row += 1) {
      for (let column = 0; column < count; column += 1) {
        if (qr.isDark(row, column)) d += `M${column + 4} ${row + 4}h1v1h-1z`;
      }
    }
    return { size: count + 8, path: d };
  }, [value]);
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${size} ${size}`} width="200" height="200" shapeRendering="crispEdges" style={{ background: "#fff", borderRadius: 8, maxWidth: "100%", height: "auto" }}>
      <path d={path} fill="#000" />
    </svg>
  );
}

const groupsOf = (secret: string): string => secret.replace(/(.{4})/g, "$1 ").trim();

/** Los códigos de respaldo: se muestran una sola vez, y la persona confirma que los guardó antes de seguir. */
function BackupCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const toast = useToast();
  const [saved, setSaved] = useState(false);
  const text = `Códigos de respaldo de CrediSmart (cada uno sirve una sola vez):\n${codes.join("\n")}\n`;

  function download() {
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "credismart-codigos-de-respaldo.txt";
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="stack">
      <div className="notice warn">
        <strong>Guarda estos códigos ahora: no se vuelven a mostrar.</strong> Si pierdes tu teléfono, cada uno te deja entrar una vez. Guárdalos en un lugar seguro, aparte de tu teléfono.
      </div>
      <ul aria-label="Códigos de respaldo" style={{ columns: 2, listStyle: "none", margin: 0, padding: 0, fontFamily: "ui-monospace, Consolas, monospace", fontSize: "1.05rem", lineHeight: 1.9 }}>
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <div className="row">
        <Button variant="secondary" onClick={() => navigator.clipboard.writeText(text).then(() => toast("Copiados."), () => toast("No se pudo copiar.", "danger"))}>
          Copiar
        </Button>
        <Button variant="secondary" onClick={download}>
          Descargar
        </Button>
      </div>
      <label className="check">
        <input type="checkbox" checked={saved} onChange={(event) => setSaved(event.target.checked)} /> Ya guardé mis códigos de respaldo
      </label>
      <div className="modal-actions">
        <Button disabled={!saved} onClick={onDone}>
          Listo
        </Button>
      </div>
    </div>
  );
}

/** Configurar la app autenticadora: escanear, escribir el primer código y guardar los códigos de respaldo. */
export function TwoFactorSetup({ onDone }: { onDone: () => void }) {
  const toast = useToast();
  const [code, setCode] = useState("");
  const setup = useMutation({ mutationFn: () => api<{ setup: TwoFactorSetupView }>("/account/two-factor/setup", { method: "POST" }) });
  const confirm = useMutation({
    mutationFn: () => api<{ backupCodes: string[] }>("/account/two-factor/confirm", { method: "POST", body: { code } }),
    // El estado no se refresca todavía: primero la persona guarda sus códigos de respaldo (que se muestran una sola vez).
    onSuccess: () => toast("Verificación en dos pasos activada."),
  });

  if (confirm.data) {
    return <BackupCodes codes={confirm.data.backupCodes} onDone={onDone} />;
  }
  if (!setup.data) {
    return (
      <div className="stack">
        {setup.isError ? <ErrorNotice error={setup.error} /> : null}
        <ol className="small" style={{ margin: 0, paddingLeft: "1.2rem" }}>
          <li>Instala una app autenticadora en tu teléfono (Google Authenticator, Microsoft Authenticator, Authy, 1Password o Bitwarden).</li>
          <li>Escanea el código QR que te mostramos.</li>
          <li>Escribe el código de 6 dígitos que muestra la app.</li>
        </ol>
        <Button loading={setup.isPending} onClick={() => setup.mutate()}>
          Empezar
        </Button>
      </div>
    );
  }
  const { secret, otpauthUri } = setup.data.setup;

  function submit(event: FormEvent) {
    event.preventDefault();
    confirm.mutate();
  }

  return (
    <form className="stack" onSubmit={submit}>
      {confirm.isError ? <ErrorNotice error={confirm.error} /> : null}
      <p style={{ margin: 0 }}>Escanea este código con tu app autenticadora:</p>
      <div style={{ display: "flex", justifyContent: "center" }}>
        <QrCode value={otpauthUri} label="Código QR para tu app autenticadora" />
      </div>
      <details>
        <summary>¿No puedes escanearlo? Escribe la clave a mano</summary>
        <p className="small" style={{ margin: "0.5rem 0 0" }}>
          Elige «clave de configuración» en tu app y escribe esta clave (por tiempo, 6 dígitos):
        </p>
        <p style={{ fontFamily: "ui-monospace, Consolas, monospace", fontSize: "1.05rem", wordBreak: "break-all", margin: "0.35rem 0 0" }}>{groupsOf(secret)}</p>
      </details>
      <Field label="Código de 6 dígitos de tu app" hint="Cambia cada 30 segundos.">
        {(props) => <input {...props} inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))} />}
      </Field>
      <div className="modal-actions">
        <Button type="submit" loading={confirm.isPending} disabled={code.length !== 6}>
          Activar
        </Button>
      </div>
    </form>
  );
}

function AskCodeModal({ title, intro, confirmLabel, withPassword, onSubmit, onClose, pending, error }: {
  title: string;
  intro: ReactNode;
  confirmLabel: string;
  withPassword: boolean;
  onSubmit: (input: { password: string; code: string }) => void;
  onClose: () => void;
  pending: boolean;
  error: unknown;
}) {
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  return (
    <Modal title={title} onClose={onClose}>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit({ password, code });
        }}
      >
        {error ? <ErrorNotice error={error} /> : null}
        <p style={{ margin: 0 }}>{intro}</p>
        {withPassword ? (
          <Field label="Tu contraseña">{(props) => <input {...props} type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} />}</Field>
        ) : null}
        <Field label="Código de tu app" hint={withPassword ? "O uno de tus códigos de respaldo." : undefined}>
          {(props) => <input {...props} inputMode="text" autoComplete="one-time-code" autoCapitalize="characters" maxLength={20} value={code} onChange={(event) => setCode(event.target.value)} />}
        </Field>
        <div className="modal-actions">
          <Button variant="secondary" type="button" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" variant="accent" loading={pending} disabled={code.trim().length < 6 || (withPassword && !password)}>
            {confirmLabel}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** «Mi seguridad»: activar, revisar, renovar los códigos de respaldo o desactivar la verificación en dos pasos. */
export function SecurityModal({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const status = useTwoFactorStatus();
  const [asking, setAsking] = useState<"codes" | "disable" | null>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["two-factor"] });

  const renew = useMutation({
    mutationFn: (input: { code: string }) => api<{ backupCodes: string[] }>("/account/two-factor/backup-codes", { method: "POST", body: { code: input.code } }),
    onSuccess: () => void refresh(),
  });
  const disable = useMutation({
    mutationFn: (input: { password: string; code: string }) => api("/account/two-factor/disable", { method: "POST", body: input }),
    onSuccess: () => {
      setAsking(null);
      toast("Verificación en dos pasos desactivada.");
      void refresh();
    },
  });

  if (renew.data) {
    return (
      <Modal title="Códigos de respaldo nuevos" onClose={onClose}>
        <BackupCodes codes={renew.data.backupCodes} onDone={onClose} />
      </Modal>
    );
  }
  if (asking === "codes") {
    return (
      <AskCodeModal
        title="Códigos de respaldo nuevos"
        intro="Los que tienes ahora dejarán de servir. Escribe el código que muestra tu app para continuar."
        confirmLabel="Crear códigos nuevos"
        withPassword={false}
        pending={renew.isPending}
        error={renew.error}
        onSubmit={({ code }) => renew.mutate({ code })}
        onClose={() => setAsking(null)}
      />
    );
  }
  if (asking === "disable") {
    return (
      <AskCodeModal
        title="Desactivar la verificación en dos pasos"
        intro="Tu cuenta quedará protegida solo por la contraseña. Para confirmar, escribe tu contraseña y un código."
        confirmLabel="Desactivar"
        withPassword
        pending={disable.isPending}
        error={disable.error}
        onSubmit={(input) => disable.mutate(input)}
        onClose={() => setAsking(null)}
      />
    );
  }

  return (
    <Modal title="Mi seguridad" onClose={onClose}>
      <div className="stack">
        {status.isPending ? <Loading label="Cargando…" /> : null}
        {status.isError ? <ErrorNotice error={status.error} /> : null}
        {status.data ? <SecurityBody status={status.data} onAsk={setAsking} onClose={onClose} onSetupDone={() => void refresh()} /> : null}
      </div>
    </Modal>
  );
}

function SecurityBody({ status, onAsk, onClose, onSetupDone }: { status: TwoFactorStatusView; onAsk: (what: "codes" | "disable") => void; onClose: () => void; onSetupDone: () => void }) {
  if (!status.enabled) {
    return (
      <>
        <p style={{ margin: 0 }}>
          <strong>Verificación en dos pasos</strong> <Badge tone="warn">Desactivada</Badge>
        </p>
        <p className="muted small" style={{ margin: 0 }}>
          Además de tu contraseña, te pedimos un código que cambia cada 30 segundos y solo tu teléfono puede generar. Aunque alguien consiga tu contraseña, no podrá entrar.
        </p>
        <TwoFactorSetup onDone={onSetupDone} />
      </>
    );
  }
  return (
    <>
      <p style={{ margin: 0 }}>
        <strong>Verificación en dos pasos</strong> <Badge tone="ok">Activada</Badge>
      </p>
      <p className="small" style={{ margin: 0 }}>
        Te quedan <strong>{status.backupCodesLeft}</strong> códigos de respaldo.
      </p>
      {status.backupCodesLeft <= 3 ? <div className="notice warn">Te quedan pocos códigos de respaldo. Crea otros nuevos para no quedarte sin acceso si pierdes tu teléfono.</div> : null}
      {status.required ? <div className="notice info">Tu rol exige la verificación en dos pasos: no se puede desactivar.</div> : null}
      <div className="modal-actions">
        <Button variant="secondary" onClick={() => onAsk("codes")}>
          Códigos de respaldo nuevos
        </Button>
        {status.required ? null : (
          <Button variant="secondary" onClick={() => onAsk("disable")}>
            Desactivar
          </Button>
        )}
        <Button onClick={onClose}>Cerrar</Button>
      </div>
    </>
  );
}

/** El administrador de plataforma no usa nada hasta activar la verificación en dos pasos. */
export function RequireTwoFactor({ children }: { children: ReactNode }) {
  const { logout } = useAuth();
  const status = useTwoFactorStatus();
  const queryClient = useQueryClient();

  if (status.isPending) {
    return <Loading label="Comprobando tu seguridad…" />;
  }
  // Si no se pudo saber, el servidor es quien decide: bloquea lo que corresponda con su propio mensaje.
  if (!status.data || !status.data.required || status.data.enabled) {
    return <>{children}</>;
  }
  return (
    <main className="login">
      <div className="login-card" style={{ maxWidth: 460 }}>
        <div className="brand">
          <BrandMark />
          CrediSmart
        </div>
        <div>
          <h1 style={{ fontSize: "1.35rem" }}>Activa la verificación en dos pasos</h1>
          <p className="muted">Tu cuenta de administrador de plataforma puede verificar y suspender prestamistas, por eso la contraseña sola no basta. Es un paso de un par de minutos.</p>
        </div>
        <TwoFactorSetup onDone={() => void queryClient.invalidateQueries({ queryKey: ["two-factor"] })} />
        <Button variant="secondary" onClick={() => void logout()}>
          Cerrar sesión
        </Button>
      </div>
    </main>
  );
}

/**
 * Quitar la verificación en dos pasos de alguien que perdió su teléfono. Pide confirmar: se cierran todas sus sesiones y queda en
 * la bitácora. `path` es la ruta que corresponde a quien lo hace (el dueño con su equipo, la plataforma con cualquier cuenta).
 */
export function ResetTwoFactorModal({ path, fullName, onClose, onDone }: { path: string; fullName: string; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const reset = useMutation({
    mutationFn: () => api(path, { method: "POST" }),
    onSuccess: () => {
      toast(`Se quitó la verificación en dos pasos de ${fullName}.`);
      onDone();
      onClose();
    },
  });
  return (
    <Modal title={`Quitar los dos pasos · ${fullName}`} onClose={onClose}>
      <div className="stack">
        {reset.isError ? <ErrorNotice error={reset.error} /> : null}
        <p style={{ margin: 0 }}>
          Úsalo solo si <strong>{fullName}</strong> perdió su teléfono y sus códigos de respaldo, y ya confirmaste que es esa persona. Se cerrarán todas sus sesiones abiertas y entrará solo con su contraseña (podrá activarla de nuevo). Queda anotado en la bitácora.
        </p>
        <div className="modal-actions">
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="accent" loading={reset.isPending} onClick={() => reset.mutate()}>
            Quitar verificación en dos pasos
          </Button>
        </div>
      </div>
    </Modal>
  );
}

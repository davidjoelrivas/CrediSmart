import { useMutation } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { BrandMark } from "../components/PublicShell";
import { ThemeToggle } from "../components/theme-toggle";
import { NewPasswordFields } from "../components/form-parts";
import { Button, ErrorNotice, Field } from "../components/ui";
import { api } from "../lib/api";

/** El mismo marco de la pantalla de inicio de sesión. */
function AuthCard({ title, subtitle, children, onSubmit }: { title: string; subtitle: string; children: ReactNode; onSubmit?: (event: FormEvent) => void }) {
  return (
    <main className="login">
      <div className="login-theme">
        <ThemeToggle />
      </div>
      <form className="login-card" onSubmit={onSubmit} noValidate>
        <div className="brand">
          <BrandMark />
          CrediSmart
        </div>
        <div>
          <h1 style={{ fontSize: "1.35rem" }}>{title}</h1>
          <p className="muted">{subtitle}</p>
        </div>
        {children}
      </form>
    </main>
  );
}

/** «¿Olvidaste tu contraseña?»: pide un enlace al correo de la cuenta. La respuesta es la misma exista o no la cuenta. */
export function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const request = useMutation({ mutationFn: () => api("/auth/password-reset", { method: "POST", body: { email } }) });

  if (request.isSuccess) {
    return (
      <AuthCard title="Revisa tu correo" subtitle="Si ese correo es el de una cuenta de CrediSmart, en unos minutos te llegará un enlace para elegir una contraseña nueva.">
        <div className="notice info" role="status">
          El enlace sirve una sola vez y vence en 30 minutos. Si no lo ves, revisa la carpeta de spam o de promociones.
        </div>
        <p className="muted small">
          ¿Entras con tu teléfono y no tienes correo en tu cuenta? Pide al dueño de tu negocio (o a CrediSmart, si eres solicitante) que restablezca tu contraseña.
        </p>
        <Link className="btn secondary" to="/login">
          Volver a iniciar sesión
        </Link>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title="¿Olvidaste tu contraseña?"
      subtitle="Escribe el correo de tu cuenta y te enviamos un enlace para elegir una nueva."
      onSubmit={(event) => {
        event.preventDefault();
        request.mutate();
      }}
    >
      {request.isError ? <ErrorNotice error={request.error} /> : null}
      <Field label="Correo">
        {(props) => <input {...props} type="email" autoComplete="email" autoCapitalize="none" value={email} onChange={(event) => setEmail(event.target.value)} />}
      </Field>
      <Button type="submit" loading={request.isPending} disabled={!email.includes("@")}>
        Enviarme el enlace
      </Button>
      <p className="small" style={{ margin: 0, textAlign: "center" }}>
        <Link to="/login">Volver a iniciar sesión</Link>
      </p>
    </AuthCard>
  );
}

/** Llega desde el enlace del correo: el código viene después de «#» (nunca viaja al servidor como parte de la dirección). */
export function ResetPasswordPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const [token] = useState(() => location.hash.slice(1));
  // Se quita de la barra de direcciones: no queda en el historial ni se comparte por error.
  useEffect(() => {
    if (location.hash) navigate(location.pathname, { replace: true });
  }, [location.hash, location.pathname, navigate]);
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const confirm = useMutation({ mutationFn: () => api("/auth/password-reset/confirm", { method: "POST", body: { token, newPassword: password } }) });

  if (!token) {
    return (
      <AuthCard title="Enlace incompleto" subtitle="Abre el enlace tal como llegó a tu correo, o pide uno nuevo.">
        <Link className="btn" to="/recuperar">
          Pedir un enlace nuevo
        </Link>
      </AuthCard>
    );
  }

  if (confirm.isSuccess) {
    return (
      <AuthCard title="Contraseña cambiada" subtitle="Ya puedes entrar con tu contraseña nueva. Por seguridad, se cerraron todas las sesiones abiertas.">
        <Link className="btn" to="/login">
          Iniciar sesión
        </Link>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title="Elige una contraseña nueva"
      subtitle="Mínimo 10 caracteres. Usa algo que solo tú conozcas."
      onSubmit={(event) => {
        event.preventDefault();
        confirm.mutate();
      }}
    >
      {confirm.isError ? <ErrorNotice error={confirm.error} /> : null}
      <NewPasswordFields value={password} repeat={repeat} onChange={setPassword} onRepeatChange={setRepeat} />
      <Button type="submit" loading={confirm.isPending} disabled={password.length < 10 || password !== repeat}>
        Guardar contraseña
      </Button>
      {confirm.isError ? (
        <p className="small" style={{ margin: 0, textAlign: "center" }}>
          <Link to="/recuperar">Pedir un enlace nuevo</Link>
        </p>
      ) : null}
    </AuthCard>
  );
}

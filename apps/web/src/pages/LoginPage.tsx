import type { PublicFormView } from "@app/contracts";
import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Button, Field } from "../components/ui";
import { api, messageOf } from "../lib/api";
import { useAuth } from "../lib/auth";

import { ThemeToggle } from "../components/theme-toggle";

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  // Un cliente entra por la dirección de su prestamista: /l/<prestamista> lo trae aquí con ?negocio=<prestamista>.
  const [params] = useSearchParams();
  const lenderSlug = params.get("negocio")?.trim().toLowerCase() || undefined;
  const isPlatform = lenderSlug === "plataforma";
  const lender = useQuery({
    queryKey: ["apply", lenderSlug],
    queryFn: () => api<PublicFormView>(`/public/apply/${encodeURIComponent(lenderSlug!)}`),
    enabled: Boolean(lenderSlug) && !isPlatform,
    retry: false,
  });
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await login({ login: identifier, password, organization: lenderSlug });
      navigate("/", { replace: true });
    } catch (caught) {
      setError(messageOf(caught));
      setPassword("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login">
      <div className="login-theme">
        <ThemeToggle />
      </div>
      <form className="login-card" onSubmit={submit} noValidate>
        <div className="brand">
          <svg className="brand-mark" viewBox="0 0 64 64" aria-hidden="true">
            <rect width="64" height="64" rx="14" fill="#0f3d3e" />
            <path d="M38 20a14 14 0 1 0 0 24" fill="none" stroke="#7ee0c3" strokeWidth="7" strokeLinecap="round" />
            <circle cx="43" cy="32" r="4" fill="#7ee0c3" />
          </svg>
          CrediSmart
        </div>
        <div>
          <h1 style={{ fontSize: "1.35rem" }}>Inicia sesión</h1>
          <p className="muted">{isPlatform ? "Entras como solicitante de crédito." : lender.data ? `Entras a ${lender.data.organizationName}.` : "Control de préstamos, cobros y capital."}</p>
          {lender.isError ? (
            <div className="notice warn" role="status">
              Esta dirección de prestamista no existe. Pídele a tu prestamista su enlace correcto.
            </div>
          ) : null}
        </div>
        {error ? (
          <div className="notice danger" role="alert">
            {error}
          </div>
        ) : null}
        <Field label="Correo o teléfono">
          {(props) => (
            <input
              {...props}
              type="text"
              autoComplete="username"
              autoCapitalize="none"
              value={identifier}
              onChange={(event) => setIdentifier(event.target.value)}
            />
          )}
        </Field>
        <Field label="Contraseña">
          {(props) => (
            <input
              {...props}
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          )}
        </Field>
        <Button type="submit" loading={busy} disabled={!identifier || !password}>
          Entrar
        </Button>
        <p className="muted small">Tu sesión se cierra sola a las 12 horas y tras 5 intentos fallidos la cuenta se bloquea 15 minutos. <Link to="/privacidad">Aviso de privacidad</Link></p>
      </form>
    </main>
  );
}

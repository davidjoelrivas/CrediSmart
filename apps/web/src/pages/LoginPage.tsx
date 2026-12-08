import type { PublicFormView } from "@app/contracts";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Button, Field } from "../components/ui";
import { api, messageOf } from "../lib/api";
import { useAuth } from "../lib/auth";

import { ThemeToggle } from "../components/theme-toggle";
import { BrandMark } from "../components/PublicShell";
import { brandStyle, LenderLogo, useLenderBrand } from "../lib/brand";
import { useFeatures } from "../lib/queries";

export function LoginPage() {
  const { login, completeTwoFactor } = useAuth();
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
  const brand = useLenderBrand(isPlatform ? undefined : lenderSlug);
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const features = useFeatures();
  // Si la cuenta tiene verificación en dos pasos, la contraseña da un reto y la persona escribe el código de su app.
  const [challenge, setChallenge] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const codeInput = useRef<HTMLInputElement>(null);
  // Al pasar al segundo paso, el cursor va al campo del código: es el cambio de pantalla que la persona acaba de provocar.
  useEffect(() => {
    if (challenge) codeInput.current?.focus();
  }, [challenge]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const outcome = await login({ login: identifier, password, organization: lenderSlug });
      if ("challenge" in outcome) {
        setChallenge(outcome.challenge);
        setPassword("");
        return;
      }
      navigate("/", { replace: true });
    } catch (caught) {
      setError(messageOf(caught));
      setPassword("");
    } finally {
      setBusy(false);
    }
  }

  async function submitCode(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await completeTwoFactor({ challenge: challenge!, code });
      navigate("/", { replace: true });
    } catch (caught) {
      const message = messageOf(caught);
      setError(message);
      setCode("");
      // El reto venció o se agotaron los intentos: hay que escribir la contraseña de nuevo.
      if (message.includes("venció")) setChallenge(null);
    } finally {
      setBusy(false);
    }
  }

  function backToPassword() {
    setChallenge(null);
    setCode("");
    setError(null);
  }

  if (challenge) {
    return (
      <main className="login">
        <LoginArt />
        <div className="login-panel">
          <div className="login-theme">
            <ThemeToggle />
          </div>
          <form className="login-card" onSubmit={submitCode} noValidate>
            <div>
              <h1>Verificación en dos pasos</h1>
              <p className="muted">Abre tu app autenticadora y escribe el código de 6 dígitos de CrediSmart.</p>
            </div>
            {error ? (
              <div className="notice danger" role="alert">
                {error}
              </div>
            ) : null}
            <Field label="Código de verificación" hint="¿Perdiste tu teléfono? Escribe uno de tus códigos de respaldo.">
              {(props) => <input {...props} ref={codeInput} type="text" inputMode="text" autoComplete="one-time-code" autoCapitalize="characters" maxLength={20} value={code} onChange={(event) => setCode(event.target.value)} />}
            </Field>
            <Button type="submit" loading={busy} disabled={code.trim().length < 6}>
              Verificar
            </Button>
            <Button variant="secondary" type="button" onClick={backToPassword}>
              Volver
            </Button>
          </form>
        </div>
      </main>
    );
  }

  return (
    <main className={`login${brand.data?.color ? " branded" : ""}`} style={brandStyle(brand.data?.color)}>
      <LoginArt lenderName={lender.data?.organizationName} />
      <div className="login-panel">
        <div className="login-theme">
          <ThemeToggle />
        </div>
        <form className="login-card" onSubmit={submit} noValidate>
          {brand.data?.hasLogo && lenderSlug ? <LenderLogo slug={lenderSlug} name={brand.data.name} hasLogo height={48} /> : null}
          <div>
            <h1>Inicia sesión</h1>
            {isPlatform ? <p className="muted">Entras como solicitante de crédito.</p> : lender.data ? <p className="muted">Entras a {lender.data.organizationName}.</p> : null}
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
            {(props) => <input {...props} type="text" autoComplete="username" autoCapitalize="none" value={identifier} onChange={(event) => setIdentifier(event.target.value)} />}
          </Field>
          <Field label="Contraseña">
            {(props) => <input {...props} type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} />}
          </Field>
          <Button type="submit" loading={busy} disabled={!identifier || !password}>
            Entrar
          </Button>
          {features.data?.email ? (
            <p className="small" style={{ margin: 0, textAlign: "center" }}>
              <Link to="/recuperar">¿Olvidaste tu contraseña?</Link>
            </p>
          ) : null}
          <p className="login-foot">
            <Link to="/privacidad">Aviso de privacidad</Link>
          </p>
        </form>
      </div>
    </main>
  );
}

/** El lado de la marca del inicio de sesión: solo identidad, sin cifras del negocio (eso se ve después de entrar). */
function LoginArt({ lenderName }: { lenderName?: string }) {
  return (
    <aside className="login-art">
      <Link to="/" className="brand" aria-label="CrediSmart, ir al inicio">
        <BrandMark />
        CrediSmart
      </Link>
      <div>
        <h2>{lenderName ? `Hola de nuevo.` : "Bienvenido de vuelta."}</h2>
        <p>{lenderName ? `Tu portal de ${lenderName}: tus cuotas, tus recibos y tus pagos.` : "Tu cartera, tus cobros y tu contabilidad, en orden."}</p>
      </div>
    </aside>
  );
}

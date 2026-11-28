import { Link } from "react-router-dom";

/**
 * Aviso de privacidad público. Es un BORRADOR en lenguaje sencillo que describe lo que el sistema realmente hace con los datos;
 * antes de usarlo con clientes reales debe revisarlo un abogado.
 */
export function PrivacyPage() {
  return (
    <div className="verify" style={{ alignItems: "start" }}>
      <article className="card verify-card stack" style={{ maxWidth: 720 }}>
        <div>
          <h1 style={{ fontSize: "1.35rem" }}>Aviso de privacidad</h1>
          <p className="muted small" style={{ marginTop: 4 }}>
            CrediSmart · Borrador pendiente de revisión legal
          </p>
        </div>

        <section className="stack">
          <h2 style={{ fontSize: "1.05rem" }}>¿Quién guarda tus datos?</h2>
          <p>
            El prestamista con quien haces tu trámite (por ejemplo, Crédito Inteligente). CrediSmart es la herramienta que usa para llevar sus préstamos; no vende ni comparte tus datos con terceros.
          </p>
        </section>

        <section className="stack">
          <h2 style={{ fontSize: "1.05rem" }}>¿Qué datos se guardan y para qué?</h2>
          <ul>
            <li>
              <strong>Nombre, teléfono y dirección:</strong> para contactarte y preparar tu contrato.
            </li>
            <li>
              <strong>Número de identidad (DNI):</strong> para saber quién eres y evitar duplicados. Se guarda <strong>cifrado</strong> y en pantalla solo se ven sus últimos 5 dígitos.
            </li>
            <li>
              <strong>Respuestas de la solicitud:</strong> para evaluar si el préstamo es posible. La decisión final siempre la toma una persona, no el sistema.
            </li>
            <li>
              <strong>Préstamos, cuotas, pagos y recibos:</strong> para llevar tu cuenta y poder demostrar cada pago.
            </li>
            <li>
              <strong>Contactos de cobranza:</strong> si te atrasas, se anota cuándo y cómo te contactaron y lo que acordaron.
            </li>
          </ul>
        </section>

        <section className="stack">
          <h2 style={{ fontSize: "1.05rem" }}>¿Quién puede ver tus datos?</h2>
          <p>
            Solo el prestamista y su personal autorizado, según su función: quien cobra, quien lleva la contabilidad y el dueño. Cada operación importante queda en un historial que nadie puede alterar sin que se note. Si el prestamista te da acceso al portal, tú ves únicamente lo tuyo.
          </p>
        </section>

        <section className="stack">
          <h2 style={{ fontSize: "1.05rem" }}>¿Por cuánto tiempo?</h2>
          <p>
            Mientras tengas un préstamo vigente y el tiempo que el prestamista deba conservar sus registros por obligación legal o contable. Los pagos y asientos no se borran: si hubo un error se corrige con un registro nuevo.
          </p>
        </section>

        <section className="stack">
          <h2 style={{ fontSize: "1.05rem" }}>Tus derechos</h2>
          <p>
            Puedes pedir al prestamista que te muestre qué datos tuyos tiene, que corrija los que estén mal y que deje de usarlos cuando no exista una obligación de conservarlos. Hazlo directamente con él.
          </p>
        </section>

        <p className="muted small">
          Al enviar una solicitud o dejar tus datos aceptas este aviso. <Link to="/login">Volver al inicio</Link>
        </p>
      </article>
    </div>
  );
}

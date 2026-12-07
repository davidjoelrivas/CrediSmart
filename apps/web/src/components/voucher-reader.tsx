import { useEffect, useRef, useState } from "react";
import { formatCents, formatDate } from "../lib/format";
import { canReadWithOcr, OcrFailure, readImageText } from "../lib/ocr";
import { hasSuggestion, parseVoucher, type VoucherSuggestion } from "../lib/voucher-parser";
import { Button } from "./ui";

type State = { kind: "idle" } | { kind: "reading"; step: "loading" | "reading"; fraction: number } | { kind: "done"; suggestion: VoucherSuggestion } | { kind: "failed"; message: string };

/**
 * Debajo de la foto del comprobante: «Leer el comprobante» saca el monto, la fecha y la referencia de la foto y los SUGIERE. Nada se llena solo:
 * la persona los revisa y toca «Usar estos datos». La lectura se hace en su propio equipo y no envía la foto a ningún lado.
 */
export function VoucherReader({ file, today, onUse, expectedCents }: { file: File | null; today: string; onUse: (suggestion: VoucherSuggestion) => void; expectedCents?: number }) {
  const [state, setState] = useState<State>({ kind: "idle" });
  const current = useRef<File | null>(null);

  // Otra foto, otra lectura: lo sugerido para la anterior ya no vale.
  useEffect(() => {
    current.current = file;
    setState({ kind: "idle" });
  }, [file]);

  if (!file) return null;
  if (!canReadWithOcr(file)) {
    return <p className="muted small">La lectura automática solo funciona con fotos (JPG o PNG). Con un PDF, escribe los datos tú.</p>;
  }

  const read = async () => {
    setState({ kind: "reading", step: "loading", fraction: 0 });
    try {
      const text = await readImageText(file, ({ step, fraction }) => {
        if (current.current === file) setState({ kind: "reading", step, fraction });
      });
      if (current.current === file) setState({ kind: "done", suggestion: parseVoucher(text, today) });
    } catch (error) {
      if (current.current === file) setState({ kind: "failed", message: error instanceof OcrFailure ? error.message : "No se pudo leer la foto. Escribe los datos tú." });
    }
  };

  if (state.kind === "reading") {
    const percent = Math.round(state.fraction * 100);
    return (
      <div className="notice info" role="status">
        {state.step === "loading" ? "Preparando el lector (la primera vez tarda un poco más)…" : `Leyendo el comprobante… ${percent} %`}
      </div>
    );
  }
  if (state.kind === "failed") {
    return (
      <div className="stack">
        <div className="notice warn" role="status">
          {state.message}
        </div>
        <div>
          <Button variant="secondary" small type="button" onClick={() => void read()}>
            Intentar de nuevo
          </Button>
        </div>
      </div>
    );
  }
  if (state.kind === "done") {
    const { suggestion } = state;
    if (!hasSuggestion(suggestion)) {
      return (
        <div className="notice warn" role="status">
          No pude leer datos claros en esta foto. Escríbelos tú; una foto recta, con buena luz y sin sombras ayuda.
        </div>
      );
    }
    const differs = expectedCents !== undefined && suggestion.amountCents !== null && suggestion.amountCents !== expectedCents;
    return (
      <div className="notice info" role="status">
        <strong>Esto es lo que leí en la foto. Revísalo: puede tener errores.</strong>
        <ul style={{ margin: "0.4rem 0", paddingLeft: "1.2rem" }}>
          {suggestion.amountCents !== null ? <li>Monto: {formatCents(suggestion.amountCents)}</li> : null}
          {suggestion.paidOn ? <li>Fecha: {formatDate(suggestion.paidOn)}</li> : null}
          {suggestion.reference ? <li>Referencia: {suggestion.reference}</li> : null}
        </ul>
        {differs ? <p style={{ margin: "0 0 0.5rem" }}>El monto de la foto no es el de la factura ({formatCents(expectedCents!)}). Confírmalo antes de avisar.</p> : null}
        <div className="row">
          <Button
            small
            type="button"
            onClick={() => {
              onUse(suggestion);
              setState({ kind: "idle" });
            }}
          >
            Usar estos datos
          </Button>
          <Button variant="secondary" small type="button" onClick={() => setState({ kind: "idle" })}>
            Descartar
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="row" style={{ alignItems: "center" }}>
      <Button variant="secondary" small type="button" onClick={() => void read()}>
        Leer el comprobante
      </Button>
      <span className="muted small">Saca el monto, la fecha y la referencia de la foto. Tú confirmas. La foto no sale de tu equipo para esto.</span>
    </div>
  );
}

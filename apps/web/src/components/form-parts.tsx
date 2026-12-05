import { HONDURAS_DEPARTMENTS } from "@app/contracts";
import { Link } from "react-router-dom";
import { Field } from "./ui";

/** Campo trampa contra programas automáticos: las personas no lo ven ni lo llenan; si llega con algo, no se guarda nada. */
export function HoneypotField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div className="trap" aria-hidden="true">
      <label>
        No llenes este campo
        <input tabIndex={-1} autoComplete="off" value={value} onChange={(event) => onChange(event.target.value)} />
      </label>
    </div>
  );
}

/** La casilla de aceptar las condiciones de uso y el aviso de privacidad (que se abre aparte). */
export function TermsConsent({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} /> Acepto las condiciones de uso y el{" "}
      <Link to="/privacidad" target="_blank">
        aviso de privacidad
      </Link>
      .
    </label>
  );
}

/** Elegir uno de los 18 departamentos de Honduras. */
export function DepartmentField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <Field label={label}>
      {(props) => (
        <select {...props} value={value} onChange={(event) => onChange(event.target.value)}>
          <option value="">Elige…</option>
          {HONDURAS_DEPARTMENTS.map((department) => (
            <option key={department} value={department}>
              {department}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

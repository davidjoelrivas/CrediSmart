import type { LoanDefaultsView } from "@app/contracts";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import type { TermsValues } from "../components/TermsForm";
import { api } from "./api";
import { bpToPercentInput, centsToInput } from "./money-input";

/** Los valores iniciales que configuró el dueño, convertidos a lo que se escribe en el formulario de un préstamo. */
export function valuesFromDefaults(defaults: LoanDefaultsView): Partial<TermsValues> {
  const { lateFee } = defaults;
  return {
    rate: bpToPercentInput(defaults.rateBp),
    ratePeriod: defaults.ratePeriod,
    paymentFrequency: defaults.paymentFrequency,
    installments: String(defaults.installments),
    interestMethod: defaults.interestMethod,
    lateFeeType: lateFee.type,
    lateFeeValue: lateFee.type === "NONE" ? "" : lateFee.type === "FIXED_PER_DAY" ? centsToInput(lateFee.amountCents) : bpToPercentInput(lateFee.rateBp),
    graceDays: String(defaults.graceDays),
  };
}

export function useLoanDefaults() {
  return useQuery({
    queryKey: ["loan-defaults"],
    queryFn: () => api<{ loanDefaults: LoanDefaultsView | null }>("/settings/loan-defaults"),
    select: (data) => data.loanDefaults,
    // Si no se pueden leer (sin permiso o sin conexión), el formulario simplemente usa los valores del sistema.
    retry: false,
    staleTime: 60_000,
  });
}

/**
 * Aplica los valores iniciales del dueño una sola vez, apenas llegan, y sin pisar lo que ya viene dictado por otra pantalla
 * (por ejemplo, el monto de un pedido de cliente): `overrides` se aplica encima.
 *
 * Solo se aplican si el formulario sigue como se abrió. Si la persona ya empezó a escribir (por ejemplo, la respuesta
 * llegó tarde por una conexión lenta), lo que escribió manda y los valores iniciales se descartan.
 */
export function useApplyLoanDefaults(values: TermsValues, setValues: (update: (current: TermsValues) => TermsValues) => void, overrides: Partial<TermsValues> = {}) {
  const defaults = useLoanDefaults();
  const applied = useRef(false);
  const opened = useRef(values);
  const latestOverrides = useRef(overrides);
  latestOverrides.current = overrides;
  useEffect(() => {
    if (!applied.current && defaults.data) {
      applied.current = true;
      setValues((current) => {
        const untouched = (Object.keys(opened.current) as Array<keyof TermsValues>).every((key) => current[key] === opened.current[key]);
        return untouched ? { ...current, ...valuesFromDefaults(defaults.data!), ...latestOverrides.current } : current;
      });
    }
  }, [defaults.data, setValues]);
}

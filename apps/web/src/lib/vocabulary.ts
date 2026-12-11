import { vocabularyOf, type Vocabulary } from "@app/contracts";
import { useAuth } from "./auth";

/** Las palabras del tipo de negocio de quien está dentro: «Préstamos» para un prestamista, «Ventas a plazos» para una comercial. */
export function useVocabulary(): Vocabulary {
  const { user } = useAuth();
  return vocabularyOf(user?.business?.businessType);
}

/** ¿El negocio usa códigos de empleado? Las empresas que prestan a sus colaboradores y quien tiene la planilla encendida. */
export function useEmployeeCodes(): boolean {
  const { user } = useAuth();
  const business = user?.business;
  return business?.businessType === "EMPLOYER" || business?.modules.PAYROLL === true;
}

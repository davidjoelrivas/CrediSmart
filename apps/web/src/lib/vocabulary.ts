import { vocabularyOf, type Vocabulary } from "@app/contracts";
import { useAuth } from "./auth";

/** Las palabras del tipo de negocio de quien está dentro: «Préstamos» para un prestamista, «Ventas a plazos» para una comercial. */
export function useVocabulary(): Vocabulary {
  const { user } = useAuth();
  return vocabularyOf(user?.business?.businessType);
}

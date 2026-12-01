/** Persona que responde por un préstamo si el cliente no paga. Como máximo hay uno por préstamo. */
export interface Guarantor {
  id: string;
  organizationId: string;
  loanId: string;
  fullName: string;
  /** Completo dentro del sistema, cifrado en la base de datos. */
  nationalId: string;
  phone: string;
  address: string | null;
  relationship: string | null;
}

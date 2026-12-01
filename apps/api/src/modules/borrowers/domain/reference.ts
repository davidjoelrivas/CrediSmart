/** Persona que puede confirmar quién es el cliente (un familiar, un vecino, su patrono). */
export interface BorrowerReference {
  id: string;
  organizationId: string;
  borrowerId: string;
  fullName: string;
  phone: string;
  relationship: string | null;
}

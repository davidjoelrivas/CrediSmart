import { createHash } from "node:crypto";
import { Money } from "@app/domain";
import type { Clock, RequestContext } from "../../../shared/application/ports";
import type { Repositories } from "../../../shared/application/repositories";
import { maskNationalId } from "../../borrowers/domain/borrower";
import { formatReceiptFolio } from "../../collections/domain/receipt";

/** Versión del formato del archivo: sube si cambia su estructura, para poder leer copias viejas. */
export const BACKUP_FORMAT_VERSION = 1;

const MAX_ROWS = 20_000;

export interface BackupFile {
  filename: string;
  /** JSON legible (con sangría), listo para guardar. */
  content: string;
  counts: Record<string, number>;
}

/** El dinero viaja en centavos enteros, igual que dentro del sistema. */
const moneyAsCents = (_key: string, value: unknown) => (value instanceof Money ? value.toCents() : value);

/**
 * Copia de los datos del negocio en un solo archivo JSON: clientes, préstamos con su plan de cuotas, pagos con sus recibos,
 * contabilidad, contactos de cobranza y cuentas de cobro. Es la "salida de emergencia" del prestamista: la información es suya.
 *
 * Los documentos de identidad salen enmascarados y los archivos adjuntos solo como lista: este archivo se guarda en una
 * computadora cualquiera. El respaldo completo para restaurar la base se hace con la herramienta de la base de datos (db:backup).
 * Lleva una huella SHA-256 del contenido para comprobar después que no cambió.
 */
export class BackupData {
  constructor(private readonly deps: { repositories: Repositories; clock: Clock }) {}

  async execute(context: RequestContext): Promise<BackupFile> {
    const { repositories } = this.deps;
    const organizationId = context.organizationId;
    const today = this.deps.clock.today();

    const borrowers = [];
    for (let offset = 0; offset < MAX_ROWS; offset += 200) {
      const page = await repositories.borrowers.search(organizationId, { limit: 200, offset });
      borrowers.push(...page);
      if (page.length < 200) {
        break;
      }
    }
    const [organization, loans, payments, ledger, contacts, accounts] = await Promise.all([
      repositories.organizations.findById(organizationId),
      repositories.loans.listByOrganization(organizationId),
      repositories.payments.listRecent(organizationId, MAX_ROWS),
      repositories.ledger.entriesOf(organizationId),
      repositories.contacts.list(organizationId, { limit: MAX_ROWS }),
      repositories.paymentAccounts.list(organizationId, { activeOnly: false }),
    ]);

    const clients = [];
    for (const borrower of borrowers) {
      const references = await repositories.references.listByBorrower(organizationId, borrower.id);
      const documents = await repositories.attachments.listByOwner(organizationId, "BORROWER", borrower.id);
      clients.push({
        id: borrower.id,
        fullName: borrower.fullName,
        nationalId: maskNationalId(borrower.nationalId),
        phone: borrower.phone,
        address: borrower.address,
        status: borrower.status,
        privacyConsentOn: borrower.privacyConsentOn,
        createdOn: borrower.createdOn,
        references: references.map((item) => ({ fullName: item.fullName, phone: item.phone, relationship: item.relationship })),
        documents: documents.map((item) => ({ kind: item.kind, filename: item.filename, sizeBytes: item.sizeBytes, uploadedOn: item.uploadedOn })),
      });
    }

    const loanRows = [];
    for (const loan of loans) {
      const guarantor = await repositories.guarantors.findByLoan(organizationId, loan.id);
      loanRows.push({
        ...loan,
        guarantor: guarantor
          ? { fullName: guarantor.fullName, nationalId: maskNationalId(guarantor.nationalId), phone: guarantor.phone, address: guarantor.address, relationship: guarantor.relationship }
          : null,
      });
    }

    const paymentRows = [];
    for (const payment of payments) {
      const receipt = await repositories.receipts.findByPaymentId(organizationId, payment.id);
      paymentRows.push({
        ...payment,
        receipt: receipt ? { folio: formatReceiptFolio(receipt.folio), verificationCode: receipt.verificationCode, issuedOn: receipt.issuedOn } : null,
      });
    }

    const data = {
      clients,
      loans: loanRows,
      payments: paymentRows,
      journalEntries: ledger,
      collectionContacts: contacts,
      paymentAccounts: accounts.map((account) => ({ bankName: account.bankName, holderName: account.holderName, accountNumber: account.accountNumber, accountType: account.accountType, active: account.active })),
    };
    const counts = {
      clients: clients.length,
      loans: loanRows.length,
      payments: paymentRows.length,
      journalEntries: ledger.length,
      collectionContacts: contacts.length,
      paymentAccounts: accounts.length,
    };
    const body = JSON.stringify(data, moneyAsCents, 2);
    const sha256 = createHash("sha256").update(body).digest("hex");

    const file = {
      app: "CrediSmart",
      formatVersion: BACKUP_FORMAT_VERSION,
      exportedOn: today,
      organization: organization?.name ?? "",
      notes: [
        "Todo el dinero está en centavos enteros (L 1,250.50 = 125050) y las tasas en puntos base (5 % = 500).",
        "Los documentos de identidad salen enmascarados y los archivos adjuntos solo como lista.",
        "La huella sha256 es la del JSON de la sección data escrito con sangría de 2 espacios: JSON.stringify(archivo.data, null, 2).",
      ],
      counts,
      sha256,
      data: JSON.parse(body) as unknown,
    };
    return { filename: `CrediSmart-copia-${today}.json`, content: JSON.stringify(file, null, 2), counts };
  }
}

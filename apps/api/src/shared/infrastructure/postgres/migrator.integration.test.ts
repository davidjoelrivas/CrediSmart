import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminConfig, migrationsDirectory } from "../../../testing/postgres/test-database";
import { clientOptions } from "./connection";
import { MigrationError, runMigrations } from "./migrator";

const SCRATCH_DATABASE = "credit_smart_migrator_test";
const scratchConfig = () => ({ ...adminConfig(), database: SCRATCH_DATABASE });

async function recreateScratchDatabase(): Promise<void> {
  const client = new pg.Client(clientOptions(adminConfig()));
  await client.connect();
  await client.query(`DROP DATABASE IF EXISTS ${SCRATCH_DATABASE} WITH (FORCE)`);
  await client.query(`CREATE DATABASE ${SCRATCH_DATABASE} ENCODING 'UTF8' TEMPLATE template0`);
  await client.end();
}

async function tablesOf(database: string): Promise<string[]> {
  const client = new pg.Client(clientOptions({ ...adminConfig(), database }));
  await client.connect();
  const { rows } = await client.query(
    "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name",
  );
  await client.end();
  return rows.map((row) => String(row.table_name));
}

describe("runMigrations", () => {
  let directory: string;

  beforeAll(async () => {
    directory = await mkdtemp(join(tmpdir(), "migraciones-"));
  });

  afterAll(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it("aplica las migraciones reales del proyecto y la segunda vez no hace nada", async () => {
    await recreateScratchDatabase();

    const first = await runMigrations(scratchConfig(), migrationsDirectory);
    const second = await runMigrations(scratchConfig(), migrationsDirectory);

    expect(first.applied).toEqual([
      "0001_foundation.sql",
      "0002_lending.sql",
      "0003_collections.sql",
      "0004_accounting_and_audit.sql",
      "0005_security.sql",
      "0006_identity.sql",
      "0007_loan_late_fee_policy.sql",
      "0008_prescreening.sql",
      "0009_tenant_integrity.sql",
      "0010_payment_reports.sql",
      "0011_collection_contacts.sql",
      "0012_payment_accounts.sql",
      "0013_references_and_guarantors.sql",
      "0014_interview_checklists.sql",
      "0015_attachments.sql",
      "0016_loan_requests.sql",
      "0017_organization_settings.sql",
      "0018_risk_limits_and_payment_location.sql",
      "0019_explicit_deny_policies.sql",
      "0020_platform_and_lender_applications.sql",
      "0021_phone_unique_per_organization.sql",
      "0022_marketplace.sql",
      "0023_marketplace_followup.sql",
      "0024_lender_plans.sql",
      "0025_subscription_billing.sql",
      "0026_email_accounts.sql",
      "0027_two_factor.sql",
      "0028_collector_portfolio.sql",
      "0029_subscription_payment_notices.sql",
      "0030_lender_branding.sql",
      "0031_payment_certificates.sql",
      "0032_api_keys.sql",
      "0033_trust_network.sql",
      "0034_business_type_and_modules.sql",
      "0035_detailed_credit_requests.sql",
      "0036_catalog_and_installment_sales.sql",
      "0037_payroll_deductions.sql",
      "0038_module_billing.sql",
      "0039_inventory_and_cost.sql",
    ]);
    expect(second.applied).toEqual([]);
    expect(second.alreadyApplied).toHaveLength(39);
  });

  it("crea todas las tablas del esquema", async () => {
    expect(await tablesOf(SCRATCH_DATABASE)).toEqual(
      [
        "alert_acknowledgements",
        "api_keys",
        "applicant_identities",
        "attachments",
        "audit_chain_heads",
        "audit_log",
        "borrower_references",
        "borrowers",
        "collection_contacts",
        "credit_offers",
        "credit_request_certificates",
        "credit_requests",
        "default_alerts",
        "email_verification_codes",
        "installment_sales",
        "installments",
        "interview_checklists",
        "lender_applications",
        "lender_ratings",
        "journal_entries",
        "journal_lines",
        "loan_counters",
        "loan_guarantors",
        "loan_requests",
        "loans",
        "login_challenges",
        "module_prices",
        "notifications",
        "organizations",
        "password_reset_tokens",
        "payment_accounts",
        "payment_allocations",
        "payment_certificates",
        "payments",
        "payroll_deductions",
        "plan_prices",
        "prescreening_forms",
        "products",
        "prescreening_submissions",
        "receipt_counters",
        "reported_payments",
        "receipts",
        "schema_migrations",
        "sessions",
        "stock_movements",
        "subscription_invoices",
        "subscription_payment_notices",
        "two_factor_backup_codes",
        "two_factor_secrets",
        "users",
      ].sort(),
    );
  });

  it("aplica solo las migraciones nuevas, en orden", async () => {
    await recreateScratchDatabase();
    await writeFile(join(directory, "0001_primera.sql"), "CREATE TABLE a (id int PRIMARY KEY);");
    await runMigrations(scratchConfig(), directory);

    await writeFile(join(directory, "0002_segunda.sql"), "CREATE TABLE b (id int PRIMARY KEY);");
    const result = await runMigrations(scratchConfig(), directory);

    expect(result.applied).toEqual(["0002_segunda.sql"]);
    expect(result.alreadyApplied).toEqual(["0001_primera.sql"]);
  });

  it("se detiene si una migración ya aplicada fue editada", async () => {
    await writeFile(join(directory, "0001_primera.sql"), "CREATE TABLE a (id int PRIMARY KEY, extra int);");

    await expect(runMigrations(scratchConfig(), directory)).rejects.toThrow(MigrationError);
  });

  it("una migración que falla a mitad no deja nada a medias", async () => {
    await recreateScratchDatabase();
    await rm(join(directory, "0002_segunda.sql"), { force: true });
    await writeFile(join(directory, "0001_primera.sql"), "CREATE TABLE a (id int PRIMARY KEY);");
    await writeFile(
      join(directory, "0002_rota.sql"),
      "CREATE TABLE tabla_buena (id int PRIMARY KEY); CREATE TABLE tabla_mala (id tipo_que_no_existe);",
    );

    await expect(runMigrations(scratchConfig(), directory)).rejects.toThrow();

    expect(await tablesOf(SCRATCH_DATABASE)).toEqual(["a", "schema_migrations"]);
  });

  it("ignora los archivos que no siguen el formato NNNN_nombre.sql", async () => {
    await recreateScratchDatabase();
    await rm(join(directory, "0002_rota.sql"), { force: true });
    await writeFile(join(directory, "notas.txt"), "no es una migración");
    await writeFile(join(directory, "borrador.sql"), "DROP DATABASE todo;");

    const result = await runMigrations(scratchConfig(), directory);

    expect(result.applied).toEqual(["0001_primera.sql"]);
  });
});

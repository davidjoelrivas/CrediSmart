import { limitsOf, PlanLimitError, type PlanGate } from "../../../shared/application/plans";
import type { User } from "../domain/user";
import type { CreateUser, CreateUserInput } from "./create-user";
import type { UserRepository } from "./ports";

/** Roles que cuentan como «usuarios del equipo» en el plan (las cuentas de clientes del portal no cuentan). */
export const STAFF_ROLES = ["OWNER", "COLLECTOR", "ACCOUNTANT"] as const;

/** El dueño agrega a alguien a su equipo. El plan del prestamista limita cuántas personas activas puede tener. */
export class CreateStaffUser {
  constructor(private readonly deps: { createUser: CreateUser; users: UserRepository; plans: PlanGate }) {}

  async execute(input: CreateUserInput): Promise<User> {
    const plan = await this.deps.plans.planOf(input.organizationId);
    const { maxStaffUsers } = limitsOf(plan);
    if (maxStaffUsers !== null && (STAFF_ROLES as readonly string[]).includes(input.role)) {
      const staff = (await this.deps.users.listByOrganization(input.organizationId)).filter(
        (user) => (STAFF_ROLES as readonly string[]).includes(user.role) && user.status === "ACTIVE",
      );
      if (staff.length >= maxStaffUsers) {
        throw new PlanLimitError(plan, maxStaffUsers === 1 ? "usuario" : "usuarios", maxStaffUsers);
      }
    }
    return this.deps.createUser.execute(input);
  }
}

import type { BrandingRepository, OrganizationLogo } from "../../application/ports";

interface Entry {
  name: string;
  displayName: string | null;
  color: string | null;
  logo: OrganizationLogo | null;
}

/** La marca de los prestamistas en memoria, para pruebas. `names` dice cómo se llama cada organización. */
export class InMemoryBrandingRepository implements BrandingRepository {
  private readonly entries = new Map<string, Entry>();

  constructor(private readonly nameOf: (organizationId: string) => Promise<string | null>) {}

  private async entry(organizationId: string): Promise<Entry | null> {
    const existing = this.entries.get(organizationId);
    if (existing) return existing;
    const name = await this.nameOf(organizationId);
    if (name === null) return null;
    const created: Entry = { name, displayName: null, color: null, logo: null };
    this.entries.set(organizationId, created);
    return created;
  }

  async get(organizationId: string) {
    const entry = await this.entry(organizationId);
    return entry ? { ...entry } : null;
  }

  async saveColor(organizationId: string, color: string | null): Promise<void> {
    const entry = await this.entry(organizationId);
    if (entry) entry.color = color;
  }

  async saveDisplayName(organizationId: string, displayName: string | null): Promise<void> {
    const entry = await this.entry(organizationId);
    if (entry) entry.displayName = displayName;
  }

  async saveLogo(organizationId: string, logo: OrganizationLogo | null): Promise<void> {
    const entry = await this.entry(organizationId);
    if (entry) entry.logo = logo;
  }
}

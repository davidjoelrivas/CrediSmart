import type {
  AuditResponse,
  PageInfo,
  PublicFeaturesView,
  TeamMemberView,
  TwoFactorStatusView,
  BorrowerView,
  DashboardView,
  LoanDetailView,
  LoanSummaryView,
  SessionUser,
} from "@app/contracts";
import { useQuery } from "@tanstack/react-query";
import { api } from "./api";

export const keys = {
  dashboard: ["dashboard"] as const,
  borrowers: (q: string) => ["borrowers", q] as const,
  borrower: (id: string) => ["borrower", id] as const,
  loans: (filter: object) => ["loans", filter] as const,
  loan: (id: string) => ["loan", id] as const,
  audit: ["audit"] as const,
  users: ["users"] as const,
  portalLoans: ["portal-loans"] as const,
};

/** Qué funciones opcionales tiene encendidas el servidor (por ejemplo, el correo). */
export const useFeatures = () =>
  useQuery({
    queryKey: ["features"],
    queryFn: () => api<{ features: PublicFeaturesView }>("/public/features"),
    select: (data) => data.features,
    staleTime: 5 * 60_000,
    retry: false,
  });

/** La verificación en dos pasos de quien está conectado. */
export const useTwoFactorStatus = (enabled = true) =>
  useQuery({
    queryKey: ["two-factor"],
    queryFn: () => api<{ twoFactor: TwoFactorStatusView }>("/account/two-factor"),
    select: (data) => data.twoFactor,
    enabled,
    retry: false,
  });

export const useDashboard = () =>
  useQuery({ queryKey: keys.dashboard, queryFn: () => api<DashboardView>("/dashboard") });

/** Para elegir un cliente (crear un préstamo): hasta 100 que coinciden con lo escrito. */
export const useBorrowers = (q: string) =>
  useQuery({
    queryKey: keys.borrowers(q),
    queryFn: () => api<{ borrowers: BorrowerView[] }>(`/borrowers?q=${encodeURIComponent(q)}&limit=100`),
    select: (data) => data.borrowers,
    placeholderData: (previous) => previous,
  });

/** La lista de clientes, de a una página (25 por omisión). */
export const useBorrowersPage = (q: string, offset: number, collector = "") =>
  useQuery({
    queryKey: [...keys.borrowers(q), "page", offset, collector],
    queryFn: () => api<{ borrowers: BorrowerView[]; page: PageInfo }>(`/borrowers?q=${encodeURIComponent(q)}&offset=${offset}${collector ? `&collector=${collector}` : ""}`),
    placeholderData: (previous) => previous,
  });

export const useBorrower = (id: string) =>
  useQuery({
    queryKey: keys.borrower(id),
    queryFn: () => api<{ borrower: BorrowerView }>(`/borrowers/${id}`),
    select: (data) => data.borrower,
  });

export interface LoanFilter {
  status?: string;
  borrowerId?: string;
  overdue?: boolean;
}

function loansUrl(filter: LoanFilter, page: { limit?: number; offset?: number } = {}): string {
  const params = new URLSearchParams();
  if (filter.status) params.set("status", filter.status);
  if (filter.borrowerId) params.set("borrowerId", filter.borrowerId);
  if (filter.overdue) params.set("overdue", "true");
  if (page.limit !== undefined) params.set("limit", String(page.limit));
  if (page.offset) params.set("offset", String(page.offset));
  const query = params.toString();
  return `/loans${query ? `?${query}` : ""}`;
}

/** Préstamos de un cliente o los atrasados: listas acotadas, se traen completas (hasta 100). */
export const useLoans = (filter: LoanFilter) =>
  useQuery({
    queryKey: keys.loans(filter),
    queryFn: () => api<{ loans: LoanSummaryView[] }>(loansUrl(filter, filter.overdue ? {} : { limit: 100 })),
    select: (data) => data.loans,
  });

/** La pantalla «Préstamos»: de a una página, con el total. */
export const useLoansPage = (filter: LoanFilter, offset: number) =>
  useQuery({
    queryKey: [...keys.loans(filter), "page", offset],
    queryFn: () => api<{ loans: LoanSummaryView[]; page: PageInfo }>(loansUrl(filter, { offset })),
    placeholderData: (previous) => previous,
  });

export const useLoan = (id: string) =>
  useQuery({
    queryKey: keys.loan(id),
    queryFn: () => api<{ loan: LoanDetailView }>(`/loans/${id}`),
    select: (data) => data.loan,
  });

export const useAudit = (offset = 0) =>
  useQuery({ queryKey: [...keys.audit, offset], queryFn: () => api<AuditResponse>(`/audit?offset=${offset}`), placeholderData: (previous) => previous });

export const useUsers = (enabled = true) =>
  useQuery({
    queryKey: keys.users,
    queryFn: () => api<{ users: TeamMemberView[] }>("/users"),
    select: (data) => data.users,
    enabled,
  });

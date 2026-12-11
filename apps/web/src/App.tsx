import { Navigate, Route, Routes } from "react-router-dom";
import { Layout, PortalLayout } from "./components/Layout";
import { Loading } from "./components/ui";
import { useAuth } from "./lib/auth";
import { AuditPage } from "./pages/AuditPage";
import { BorrowerDetailPage } from "./pages/BorrowerDetailPage";
import { BorrowersPage } from "./pages/BorrowersPage";
import { CollectionsPage } from "./pages/CollectionsPage";
import { DashboardPage } from "./pages/DashboardPage";
import { LoanDetailPage } from "./pages/LoanDetailPage";
import { LoanNewPage } from "./pages/LoanNewPage";
import { LoansPage } from "./pages/LoansPage";
import { LoginPage } from "./pages/LoginPage";
import { AccountingPage } from "./pages/AccountingPage";
import { ExportPage } from "./pages/ExportPage";
import { ImportPage } from "./pages/ImportPage";
import { CertificatePage } from "./pages/CertificatePage";
import { PrivacyPage } from "./pages/PrivacyPage";
import { PaymentReportsPage } from "./pages/PaymentReportsPage";
import { ApplyPage } from "./pages/ApplyPage";
import { LoanRequestsPage } from "./pages/LoanRequestsPage";
import { PrescreeningPage } from "./pages/PrescreeningPage";
import { PortalLoanPage, PortalPage } from "./pages/PortalPage";
import { SimulatorPage } from "./pages/SimulatorPage";
import { ReconciliationPage } from "./pages/ReconciliationPage";
import { RoutePage } from "./pages/RoutePage";
import { SettingsPage } from "./pages/SettingsPage";
import { UsersPage } from "./pages/UsersPage";
import { VerifyPage } from "./pages/VerifyPage";
import { PlatformPage } from "./pages/PlatformPage";
import { ForgotPasswordPage, ResetPasswordPage } from "./pages/PasswordRecoveryPages";
import { ApplicantRegisterPage, MarketApplicantPage, MarketplacePage } from "./pages/MarketPages";
import { CreditDoorPage, LandingPage, LenderApplyPage, LenderEntryPage, LenderInfoPage, PlansPage } from "./pages/PublicPages";
import { RankingPage } from "./pages/RankingPage";
import { CatalogPage, SaleNewPage } from "./pages/CatalogPage";
import { PayrollPage } from "./pages/PayrollPage";

/** Primera pantalla según el rol: el cliente va a su portal; el personal, a su tablero o a lo que sí puede ver. */
function Home() {
  const { user, can } = useAuth();
  if (user?.role === "CLIENT") {
    return <Navigate to="/portal" replace />;
  }
  if (can("platform:manage")) {
    return <Navigate to="/plataforma" replace />;
  }
  if (can("reports:read")) {
    return <DashboardPage />;
  }
  // El cobrador no ve el tablero del negocio: empieza por su ruta de hoy.
  if (can("collections:contact")) {
    return <Navigate to="/ruta" replace />;
  }
  return <Navigate to="/clientes" replace />;
}

export function App() {
  const { user } = useAuth();

  return (
    <Routes>
      {/* Pública: cualquiera que escanee el QR de un recibo puede comprobarlo. */}
      <Route path="/verificar/:code" element={<VerifyPage />} />
      <Route path="/constancia/:code" element={<CertificatePage />} />
      <Route path="/aplicar/:slug" element={<ApplyPage />} />
      <Route path="/privacidad" element={<PrivacyPage />} />
      <Route path="/planes" element={<PlansPage />} />
      <Route path="/ranking" element={<RankingPage />} />
      <Route path="/prestamistas" element={<LenderInfoPage />} />
      <Route path="/prestamistas/solicitar" element={<LenderApplyPage />} />
      <Route path="/credito" element={<CreditDoorPage />} />
      <Route path="/credito/registro" element={<ApplicantRegisterPage />} />
      <Route path="/l/:slug" element={<LenderEntryPage />} />
      <Route path="/recuperar" element={<ForgotPasswordPage />} />
      <Route path="/restablecer" element={<ResetPasswordPage />} />
      <Route path="/login" element={user === undefined ? <Loading label="Abriendo CrediSmart…" /> : user ? <Navigate to="/" replace /> : <LoginPage />} />

      {user === undefined ? (
        <Route path="*" element={<Loading label="Abriendo CrediSmart…" />} />
      ) : user === null ? (
        <>
          <Route path="/" element={<LandingPage />} />
          <Route path="*" element={<Navigate to="/login" replace />} />
        </>
      ) : user.role === "CLIENT" ? (
        <Route element={<PortalLayout />}>
          <Route path="/portal" element={<PortalPage />} />
          <Route path="/portal/prestamos/:id" element={<PortalLoanPage />} />
          <Route path="*" element={<Navigate to="/portal" replace />} />
        </Route>
      ) : user.role === "APPLICANT" ? (
        <Route element={<PortalLayout />}>
          <Route path="/mercado" element={<MarketApplicantPage />} />
          <Route path="*" element={<Navigate to="/mercado" replace />} />
        </Route>
      ) : (
        <Route element={<Layout />}>
          <Route index element={<Home />} />
          <Route path="/clientes" element={<BorrowersPage />} />
          <Route path="/clientes/:id" element={<BorrowerDetailPage />} />
          <Route path="/prestamos" element={<LoansPage />} />
          <Route path="/prestamos/nuevo" element={<LoanNewPage />} />
          <Route path="/prestamos/:id" element={<LoanDetailPage />} />
          <Route path="/precalificacion" element={<PrescreeningPage />} />
          <Route path="/pedidos" element={<LoanRequestsPage />} />
          <Route path="/cobranza" element={<CollectionsPage />} />
          <Route path="/pagos-reportados" element={<PaymentReportsPage />} />
          <Route path="/contabilidad" element={<AccountingPage />} />
          <Route path="/catalogo" element={<CatalogPage />} />
          <Route path="/catalogo/vender" element={<SaleNewPage />} />
          <Route path="/planilla" element={<PayrollPage />} />
          <Route path="/importar" element={<ImportPage />} />
          <Route path="/exportar" element={<ExportPage />} />
          <Route path="/simulador" element={<SimulatorPage />} />
          <Route path="/bitacora" element={<AuditPage />} />
          <Route path="/usuarios" element={<UsersPage />} />
          <Route path="/ruta" element={<RoutePage />} />
          <Route path="/conciliacion" element={<ReconciliationPage />} />
          <Route path="/configuracion" element={<SettingsPage />} />
          <Route path="/plataforma" element={<PlatformPage />} />
          <Route path="/mercado" element={<MarketplacePage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      )}
    </Routes>
  );
}

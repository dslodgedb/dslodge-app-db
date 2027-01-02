import { Suspense } from "react";
import { page } from "@/lib/lazyPage";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "@/auth/AuthProvider";
import { I18nProvider, useI18n } from "@/i18n";
import { Layout } from "@/components/Layout";
import { Notice } from "@/components/Notice";
import { ToastProvider } from "@/components/Toast";
import { Skeleton } from "@/components/Skeleton";
import { Continuity, ContinuityOffline } from "@/pages/Continuity";
import { ChangePassword } from "@/pages/ChangePassword";
import { EmailCode } from "@/pages/EmailCode";
import { AuthCard, Login } from "@/pages/Login";
import { isStandalone } from "@/lib/push";
import { LegalPage } from "@/legal/Legal";

const Absences = page(() => import("@/pages/Absences"), "Absences");
const Audit = page(() => import("@/pages/Audit"), "Audit");
const DailySheet = page(() => import("@/pages/DailySheet"), "DailySheet");
const NoShows = page(() => import("@/pages/NoShows"), "NoShows");
const PrintSheet = page(() => import("@/pages/PrintSheet"), "PrintSheet");
const Handover = page(() => import("@/pages/Handover"), "Handover");
const Maintenance = page(() => import("@/pages/Maintenance"), "Maintenance");
const Deliveries = page(() => import("@/pages/Deliveries"), "Deliveries");
const Dinner = page(() => import("@/pages/Dinner"), "Dinner");
const Fridge = page(() => import("@/pages/Fridge"), "Fridge");
const Laundry = page(() => import("@/pages/Laundry"), "Laundry");
const Linen = page(() => import("@/pages/Linen"), "Linen");
const LinenPrint = page(() => import("@/pages/LinenPrint"), "LinenPrint");
const CheckInSheet = page(() => import("@/pages/CheckInSheet"), "CheckInSheet");
const PurchasesPrint = page(() => import("@/pages/PurchasesPrint"), "PurchasesPrint");
const Procedures = page(() => import("@/pages/Procedures"), "Procedures");
const Notifications = page(() => import("@/pages/Notifications"), "Notifications");
const Warnings = page(() => import("@/pages/Warnings"), "Warnings");
const BedMap = page(() => import("@/pages/BedMap"), "BedMap");
const ResidentProfile = page(() => import("@/pages/ResidentProfile"), "ResidentProfile");
const Residents = page(() => import("@/pages/Residents"), "Residents");
const Today = page(() => import("@/pages/Today"), "Today");
const Users = page(() => import("@/pages/Users"), "Users");
const Hours = page(() => import("@/pages/Hours"), "Hours");
const PriceHistory = page(() => import("@/pages/PriceHistory"), "PriceHistory");
const Purchases = page(() => import("@/pages/Purchases"), "Purchases");
const Reports = page(() => import("@/pages/Reports"), "Reports");
const Rota = page(() => import("@/pages/Rota"), "Rota");
const Tasks = page(() => import("@/pages/Tasks"), "Tasks");
const Settings = page(() => import("@/pages/Settings"), "Settings");
const Vacations = page(() => import("@/pages/Vacations"), "Vacations");

function Gate() {
  const { stage, isManagement, staff, signOut } = useAuth();
  const { t } = useI18n();

  // Sem internet e abrindo a folha de continuidade: mostra a cópia guardada, mesmo sem sessão válida.
  if (typeof navigator !== "undefined" && !navigator.onLine && window.location.pathname === "/continuity") return <ContinuityOffline />;

  switch (stage) {
    case "loading":
      return (
        <div className="center">
          <div style={{ width: "min(320px, 80vw)" }}>
            <Skeleton rows={3} label={t("app.loading")} />
          </div>
        </div>
      );
    case "signed_out":
      return <Login />;
    case "not_staff":
      return (
        <AuthCard title={t("auth.title")}>
          <Notice kind="error">{t("errors.notStaff")}</Notice>
          <button className="primary" onClick={() => void signOut()}>{t("auth.signOut")}</button>
        </AuthCard>
      );
    case "change_password":
      return <ChangePassword />;
    case "email_code":
      return <EmailCode />;
    case "ready":
      break;
  }

  // App do celular (PWA instalado) é só para os Admins; a conta da casa usa o sistema web.
  if (staff?.role === "station" && isStandalone()) {
    return (
      <AuthCard title={t("auth.title")}>
        <Notice kind="info">{t("auth.adminAppOnly")}</Notice>
        <button className="primary" onClick={() => void signOut()}>{t("auth.signOut")}</button>
      </AuthCard>
    );
  }
  // Beta: só a conta da casa (Staff) e a gestão (Admin) entram; Porter e Cleaner usam a conta da casa.
  if (staff?.role === "porter" || staff?.role === "cleaner") {
    return (
      <AuthCard title={t("auth.title")}>
        <Notice kind="info">{t("auth.useHouseAccount")}</Notice>
        <button className="primary" onClick={() => void signOut()}>{t("auth.signOut")}</button>
      </AuthCard>
    );
  }

  return (
    <Routes>
      <Route path="/sheet/print" element={<Suspense fallback={<Skeleton rows={6} label={t("app.loading")} />}><PrintSheet /></Suspense>} />
      <Route path="/purchases/print" element={<Suspense fallback={<Skeleton rows={6} label={t("app.loading")} />}><PurchasesPrint /></Suspense>} />
      <Route path="/linen/print" element={<Suspense fallback={<Skeleton rows={6} label={t("app.loading")} />}><LinenPrint /></Suspense>} />
      <Route path="/residents/:id/check-in-sheet" element={<Suspense fallback={<Skeleton rows={6} label={t("app.loading")} />}><CheckInSheet /></Suspense>} />
      <Route element={<Layout />}>
        <Route index element={<Today />} />
        <Route path="tasks" element={<Tasks />} />
        <Route path="residents" element={<Residents />} />
        <Route path="residents/:id" element={<ResidentProfile />} />
        <Route path="beds" element={<BedMap />} />
        <Route path="sheet" element={<DailySheet />} />
        <Route path="seen" element={<Navigate to="/sheet?view=seen" replace />} />
        <Route path="absences" element={<Absences />} />
        <Route path="no-shows" element={<NoShows />} />
        <Route path="handover" element={<Handover />} />
        <Route path="maintenance" element={<Maintenance />} />
        <Route path="warnings" element={<Warnings />} />
        <Route path="fridge" element={<Fridge />} />
        <Route path="deliveries" element={<Deliveries />} />
        <Route path="dinner" element={<Dinner />} />
        <Route path="laundry" element={<Laundry />} />
        <Route path="linen" element={<Linen />} />
        <Route path="procedures" element={<Procedures />} />
        <Route path="notifications" element={<Notifications />} />
        <Route path="continuity" element={<Continuity />} />
        {isManagement && <Route path="rota" element={<Rota />} />}
        {isManagement && <Route path="purchases" element={<Purchases />} />}
        {isManagement && <Route path="price-history" element={<PriceHistory />} />}
        {isManagement && <Route path="hours" element={<Hours />} />}
        <Route path="vacations" element={<Vacations />} />
        {isManagement && <Route path="reports" element={<Reports />} />}
        {isManagement && <Route path="users" element={<Users />} />}
        {isManagement && <Route path="audit" element={<Audit />} />}
        {isManagement && <Route path="structure" element={<Navigate to="/settings?tab=registers" replace />} />}
        <Route path="settings" element={<Settings />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

export function App() {
  return (
    <I18nProvider>
      <ToastProvider>
        <AuthProvider>
          <BrowserRouter>
            <ErrorBoundary>
              {/* As páginas legais abrem para qualquer pessoa, antes do login. */}
              <Routes>
                <Route path="/legal/:slug" element={<LegalPage />} />
                <Route path="*" element={<Gate />} />
              </Routes>
            </ErrorBoundary>
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </I18nProvider>
  );
}

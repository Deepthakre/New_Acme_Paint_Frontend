import { Suspense, lazy } from "react";
import { BrowserRouter, Routes, Route, Navigate, useSearchParams } from "react-router-dom";
import { AuthProvider } from "./context/AuthContext";
import { useAuth } from "./context/useAuth";
import ProtectedRoute from "./routes/ProtectedRoute";
import ErrorBoundary from "./components/ErrorBoundary";
import { ROLE_HOME } from "./lib/constants";

// Route-level code splitting: each page ships as its own chunk and is only
// fetched when the user actually navigates there, instead of one big bundle
// with e.g. the Manufacturing page's QR/Excel libraries loaded up front for
// a painter who only visits the reward entry.
const LoginPage = lazy(() => import("./pages/LoginPage"));
const RegisterPage = lazy(() => import("./pages/RegisterPage"));
const ManufacturingPage = lazy(
  () => import("./pages/manufacturing/ManufacturingPage"),
);
const WarehousePage = lazy(() => import("./pages/warehouse/WarehousePage"));
const DealerSalePage = lazy(() => import("./pages/crm/DealerSalePage"));
const DashboardPage = lazy(() => import("./pages/dashboard/DashboardPage"));
const FullProductLogPage = lazy(() => import("./pages/product-log/FullProductLogPage"));
const DealerPurchaseHistoryPage = lazy(() => import("./pages/dealer-history/DealerPurchaseHistoryPage"));
const AccessoriesPage = lazy(
  () => import("./pages/accessories/AccessoriesPage"),
);
const DealerPortalPage = lazy(() => import("./pages/portal/DealerPortalPage"));
const SalesTeamPage = lazy(() => import("./pages/sales/SalesTeamPage"));
const RewardRedeemPage = lazy(() => import("./pages/painter/RewardRedeemPage"));
const ProductQrVerification = lazy(
  () => import("./pages/painter/ProductQrVerification"),
);
const PainterRewardsPage = lazy(
  () => import("./pages/rewards/PainterRewardsPage"),
);

function RouteFallback() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-bg">
      <div className="text-sm text-ink-soft">Loading…</div>
    </div>
  );
}

function RootRedirect() {
  const { user, initializing } = useAuth();
  if (initializing) return <RouteFallback />;
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={ROLE_HOME[user.role] || "/login"} replace />;
}

function LegacyVerifyRedirect() {
  const [searchParams] = useSearchParams();
  const qr = searchParams.get("qr");
  return <Navigate to={qr ? `/product-verify?qr=${encodeURIComponent(qr)}` : "/r"} replace />;
}

function ProductVerificationRoute() {
  const [searchParams] = useSearchParams();
  const qr = searchParams.get("qr") || "";
  return <ProductQrVerification key={qr} initialQr={qr} detailsOnly />;
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <BrowserRouter>
          <Suspense fallback={<RouteFallback />}>
            <Routes>
              <Route path="/" element={<RootRedirect />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/register" element={<RegisterPage />} />

              <Route
                path="/manufacturing"
                element={
                  <ProtectedRoute roles={["admin"]}>
                    <ManufacturingPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/warehouse"
                element={
                  <ProtectedRoute roles={["admin", "warehouse"]}>
                    <WarehousePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/dealer-sale"
                element={
                  <ProtectedRoute roles={["dealer"]}>
                    <DealerSalePage />
                  </ProtectedRoute>
                }
              />
              {/* Keep legacy product-label links working without routing through painter rewards. */}
              <Route path="/verify" element={<LegacyVerifyRedirect />} />
              <Route path="/product-verify" element={<ProductVerificationRoute />} />
              {/* Painter reward programme: public pages (no staff login). The painter proves their mobile with an OTP.
                  /r/<code> is what the QR sticker inside the bucket opens. */}
              <Route path="/painter" element={<RewardRedeemPage />} />
              <Route path="/r" element={<RewardRedeemPage />} />
              <Route path="/r/:code" element={<RewardRedeemPage />} />
              <Route
                path="/dashboard"
                element={
                  <ProtectedRoute roles={["admin"]}>
                    <DashboardPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/product-log"
                element={
                  <ProtectedRoute roles={["admin"]}>
                    <FullProductLogPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/dealer-history"
                element={
                  <ProtectedRoute roles={["admin"]}>
                    <DealerPurchaseHistoryPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/painter-rewards"
                element={
                  <ProtectedRoute roles={["admin"]}>
                    <PainterRewardsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/accessories"
                element={
                  <ProtectedRoute roles={["admin"]}>
                    <AccessoriesPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/dealer-portal"
                element={
                  <ProtectedRoute roles={["dealer"]}>
                    <DealerPortalPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/sales-team"
                element={
                  <ProtectedRoute roles={["salesrep"]}>
                    <SalesTeamPage />
                  </ProtectedRoute>
                }
              />

              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </AuthProvider>
    </ErrorBoundary>
  );
}
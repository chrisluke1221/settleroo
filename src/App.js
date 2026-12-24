import React from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { HelmetProvider, Helmet } from 'react-helmet-async';
import Header from './components/Header';
import Footer from './components/Footer';
import Home from './pages/Home';
import Dashboard from './pages/Dashboard';
import Properties from './pages/Properties';
import PropertyDetail from './pages/PropertyDetail';
import TenantDetail from './pages/TenantDetail';
import Login from './pages/Login';
import Pricing from './pages/Pricing';
import Privacy from './pages/Privacy';
import Terms from './pages/Terms';
import TenantBillView from './pages/TenantBillView';
import DemoBill from './pages/DemoBill';
import UpgradeModal from './components/UpgradeModal';
import OperatorDashboard from './pages/operator/OperatorDashboard';
import OperatorAccountDetail from './pages/operator/OperatorAccountDetail';
import { PropertyProvider } from './contexts/PropertyContext';
import { AuthProvider, useAuth } from './contexts/AuthContext';

const RequireAuth = ({ children }) => {
  const { isAuthenticated, loading } = useAuth();
  if (loading) return null;
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  return (
    <>
      <Helmet defer={false}>
        <meta name="robots" content="noindex" />
      </Helmet>
      {children}
    </>
  );
};

// Operator-only guard: must be authenticated AND have app_metadata.operator=true.
// Non-operators who navigate to /operator/* are bounced to /dashboard, not /login,
// so they don't accidentally expose the operator route's existence to a logged-out
// user who stumbles on the URL.
const RequireOperator = ({ children }) => {
  const { isAuthenticated, isOperator, loading } = useAuth();
  if (loading) return null;
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  if (!isOperator) return <Navigate to="/dashboard" replace />;
  return (
    <>
      <Helmet defer={false}>
        <meta name="robots" content="noindex" />
      </Helmet>
      {children}
    </>
  );
};

// When the two apps share a domain, a client-side Home link must load the
// public entry document. Rendering the old Home component here gives the
// same address two different pages, even after signing out.
function PublicHome() {
  React.useLayoutEffect(() => {
    window.location.replace(window.location.href);
  }, []);
  return null;
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={process.env.REACT_APP_SETTLEROO_COMBINED === 'yes' ? <PublicHome /> : <Home />} />
      <Route path="/login" element={<Login />} />
      <Route path="/pricing" element={<Pricing />} />
      <Route path="/privacy" element={<Privacy />} />
      <Route path="/terms" element={<Terms />} />
      <Route path="/bill/:token" element={<TenantBillView />} />
      <Route path="/demo-bill" element={<DemoBill />} />
      <Route
        path="/dashboard"
        element={
          <RequireAuth>
            <Dashboard />
          </RequireAuth>
        }
      />
      <Route
        path="/properties"
        element={
          <RequireAuth>
            <Properties />
          </RequireAuth>
        }
      />
      <Route
        path="/properties/:propertyId"
        element={
          <RequireAuth>
            <PropertyDetail />
          </RequireAuth>
        }
      />
      <Route
        path="/properties/:propertyId/tenants/:tenantId"
        element={
          <RequireAuth>
            <TenantDetail />
          </RequireAuth>
        }
      />
      {/* Operator plane — only accessible with app_metadata.operator=true */}
      <Route
        path="/operator"
        element={
          <RequireOperator>
            <OperatorDashboard />
          </RequireOperator>
        }
      />
      <Route
        path="/operator/accounts/:accountId"
        element={
          <RequireOperator>
            <OperatorAccountDetail />
          </RequireOperator>
        }
      />
    </Routes>
  );
}

// The tenant bill link never gets the landlord's nav/account/logout chrome —
// anyone holding the link can open it, and TenantBillView renders its own
// standalone shell.
const AppShell = () => {
  const location = useLocation();
  const isTenantRoute = location.pathname.startsWith('/bill/') || location.pathname === '/demo-bill';

  if (isTenantRoute) {
    return <AppRoutes />;
  }

  return (
    <div className="min-h-screen flex flex-col bg-secondary-50">
      <Header />
      <main className="flex-1">
        <AppRoutes />
      </main>
      <Footer />
      <UpgradeModal />
    </div>
  );
};

function App() {
  return (
    <HelmetProvider>
      <AuthProvider>
        <PropertyProvider>
          <Router>
            <AppShell />
          </Router>
        </PropertyProvider>
      </AuthProvider>
    </HelmetProvider>
  );
}

export default App;

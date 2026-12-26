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

const combined = process.env.REACT_APP_SETTLEROO_COMBINED === 'yes';

// Leave the original implicit callback document in place until Supabase
// finishes consuming the hash. Only send safe route hints to the public app.
function SignIn({ resume = false }) {
  const { pathname, search } = useLocation();
  const { loading, isAuthenticated } = useAuth();
  const params = new URLSearchParams(search);
  const next = new URLSearchParams();
  if (resume) next.set('redirect', pathname);
  else if (params.get('redirect') === '/pricing') {
    next.set('redirect', '/pricing');
    for (const key of ['intent', 'plan', 'period']) {
      if (params.get(key)) next.set(key, params.get(key));
    }
  }
  const href = '/#/signin' + (next.size ? '?' + next : '');
  React.useEffect(() => {
    if (combined && !loading) window.location.replace(href);
  }, [loading, href]);
  if (combined) return loading ? null : <a href={href}>Continue to Settleroo</a>;
  return isAuthenticated ? <Navigate to="/dashboard" replace /> : <Login />;
}

const RequireAuth = ({ children }) => {
  const { isAuthenticated, loading } = useAuth();
  if (loading) return null;
  if (!isAuthenticated) return combined ? <SignIn resume /> : <Navigate to="/login" replace />;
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
  if (!isAuthenticated) return combined ? <SignIn resume /> : <Navigate to="/login" replace />;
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
      <Route path="/login" element={<SignIn />} />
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
  const { user } = useAuth();
  const isTenantRoute = location.pathname.startsWith('/bill/') || location.pathname === '/demo-bill';

  if (isTenantRoute) {
    return <AppRoutes />;
  }

  // Only landlord routes should load the ledger and run rent catch-up.
  // Keying by user also clears private state when switching accounts.
  const landlord = user && /^\/(dashboard|properties)(?:\/|$)/i.test(location.pathname);
  return (
    <div className="live min-h-screen flex flex-col bg-secondary-50">
      <Header />
      <main className="flex-1">
        {landlord ? (
          <PropertyProvider key={user.id}><AppRoutes /><UpgradeModal /></PropertyProvider>
        ) : <AppRoutes key={user?.id || 'guest'} />}
      </main>
      <Footer />
    </div>
  );
};

function App() {
  return (
    <HelmetProvider>
      <AuthProvider>
        <Router>
          <AppShell />
        </Router>
      </AuthProvider>
    </HelmetProvider>
  );
}

export default App;

import React, { Suspense, lazy } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import { LanguageProvider } from './context/LanguageContext';
import ProtectedRoute from './components/ProtectedRoute';
import LoginPage from './pages/LoginPage';
import SignupPage from './pages/SignupPage';
import VerifyOtpPage from './pages/VerifyOtpPage';
import PrivacyPolicyPage from './pages/PrivacyPolicyPage';
import SupportPage from './pages/SupportPage';
import { demoMode } from './services/config';

const CitizenApp = lazy(() => import('./citizen/CitizenApp'));
const AdminApp = lazy(() => import('./pages/AdminApp'));
const LandingPage = lazy(() => import('./pages/LandingPage'));
const DemoRoleSwitcher = import.meta.env.MODE === 'demo' ? lazy(() => import('./components/DemoRoleSwitcher')) : null;

const RouteLoader = () => (
  <div className="min-h-screen flex items-center justify-center bg-[#F4F6F9]">
    <div className="w-8 h-8 border-4 border-[#0B1F3A] border-t-transparent rounded-full animate-spin" />
  </div>
);

export default function App() {
  return (
    <LanguageProvider>
      <ToastProvider>
        <AuthProvider>
          <Suspense fallback={<RouteLoader />}>
            <Routes>
              <Route path="/" element={<LandingPage />} />
              <Route path="/login" element={<LoginPage key="citizen" />} />
              <Route path="/login/staff" element={<LoginPage key="staff" staff />} />
              <Route path="/signup" element={<SignupPage />} />
              <Route path="/verify-otp" element={<VerifyOtpPage />} />
              <Route path="/privacy" element={<PrivacyPolicyPage />} />
              <Route path="/support" element={<SupportPage />} />

              <Route
                path="/app/*"
                element={
                  <ProtectedRoute allow={['citizen']}>
                    <CitizenApp />
                  </ProtectedRoute>
                }
              />

              <Route
                path="/admin/*"
                element={
                  <ProtectedRoute allow={['admin', 'officer']}>
                    <AdminApp />
                  </ProtectedRoute>
                }
              />

              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
          {demoMode && <Suspense fallback={null}><DemoRoleSwitcher /></Suspense>}
        </AuthProvider>
      </ToastProvider>
    </LanguageProvider>
  );
}

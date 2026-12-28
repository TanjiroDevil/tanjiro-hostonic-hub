import React from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { Layout } from './components/Layout';
import { LandingPage } from './pages/LandingPage';
import { HomePage } from './pages/HomePage';
import { FeaturesPage } from './pages/FeaturesPage';
import { APIsPage } from './pages/APIsPage';
import { PricingPage } from './pages/PricingPage';
import { ContactPage } from './pages/ContactPage';
import { SpotifySearchPage } from './pages/SpotifySearchPage';
import { DownloadsHubPage } from './pages/DownloadsHubPage';
import { FacebookDownloadPage } from './pages/FacebookDownloadPage';
import { InstagramDownloadPage } from './pages/InstagramDownloadPage';
import { TikTokDownloadPage } from './pages/TikTokDownloadPage';
import { AuthPage } from './pages/AuthPage';
import { ProfilePage } from './pages/ProfilePage';
import { NotFoundPage } from './pages/NotFoundPage';
import { DocsPage } from './pages/DocsPage';
import { ImageToLinkPage } from './pages/ImageToLinkPage';
import { ToolsPage } from './pages/ToolsPage';
import { AdminLayout } from './components/AdminLayout';
import { AdminDashboard } from './pages/admin/AdminDashboard';
import { AdminUsers } from './pages/admin/AdminUsers';
import { AdminSettings } from './pages/admin/AdminSettings';
import { AdminAPIs } from './pages/admin/AdminAPIs';
import { useAuthState } from 'react-firebase-hooks/auth';
import { auth } from './config/firebase';

function ProtectedRoute({ children, adminOnly = false }: { children: React.ReactNode, adminOnly?: boolean }) {
  const [user, loading] = useAuthState(auth);

  if (loading) {
    return (
      <div className="min-h-screen bg-gradient-to-b from-gray-900 to-gray-950 flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-blue-500"></div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/auth" />;
  }

  if (adminOnly && user.email !== 'masg.mgaass@gmail.com') {
    return <Navigate to="/" />;
  }

  return <>{children}</>;
}

// The root path is the only public page: a guest gets the landing page, a
// signed-in user gets the app shell. Every other path still requires a session
// and is redirected to /auth, exactly as before.
function RootShell() {
  const [user, loading] = useAuthState(auth);
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-screen bg-gradient-to-b from-gray-900 to-gray-950 flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-blue-500"></div>
      </div>
    );
  }

  if (!user) {
    return location.pathname === '/' ? <LandingPage /> : <Navigate to="/auth" replace />;
  }

  return <Layout />;
}

function App() {
  return (
    <Routes>
      <Route path="/auth" element={<AuthPage />} />
      
      {/* Admin Routes */}
      <Route
        path="/admin"
        element={
          <ProtectedRoute adminOnly>
            <AdminLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={<AdminDashboard />} />
        <Route path="users" element={<AdminUsers />} />
        <Route path="apis" element={<AdminAPIs />} />
        <Route path="settings" element={<AdminSettings />} />
      </Route>

      {/* Regular User Routes */}
      <Route path="/" element={<RootShell />}>
        <Route index element={<HomePage />} />
        <Route path="features" element={<Navigate to="/#features" replace />} />
        <Route path="apis" element={<APIsPage />} />
        <Route path="tools" element={<ToolsPage />} />
        <Route path="docs" element={<DocsPage />} />
        <Route path="image-to-link" element={<ImageToLinkPage />} />
        <Route path="pricing" element={<PricingPage />} />
        <Route path="contact" element={<Navigate to="/#contact" replace />} />
        <Route path="downloads" element={<Navigate to="/tools" replace />} />
        <Route path="downloads/spotify" element={<SpotifySearchPage />} />
        <Route path="downloads/facebook" element={<FacebookDownloadPage />} />
        <Route path="downloads/instagram" element={<InstagramDownloadPage />} />
        <Route path="downloads/tiktok" element={<TikTokDownloadPage />} />
        <Route path="spotify-search" element={<SpotifySearchPage />} />
        <Route path="facebook-download" element={<FacebookDownloadPage />} />
        <Route path="instagram-download" element={<InstagramDownloadPage />} />
        <Route path="tiktok-download" element={<TikTokDownloadPage />} />
        <Route path="profile" element={<ProfilePage />} />
      </Route>

      {/* 404 Not Found - Catch All Route */}
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}

export default App;

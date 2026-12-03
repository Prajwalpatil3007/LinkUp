import React, { lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import { NotificationProvider } from './context/NotificationContext';
import { ToastProvider } from './context/ToastContext';

// Components
import Navbar from './components/Navbar';
import Footer from './components/Footer';
import ProtectedRoute from './components/ProtectedRoute';

// Pages
import LandingPage from './pages/LandingPage';
import LoginPage from './pages/LoginPage';
import RegisterPage from './pages/RegisterPage';
import VerifyEmailPage from './pages/VerifyEmailPage';
import DashboardPage from './pages/DashboardPage';
import ProfilePage from './pages/ProfilePage';
import ExploreOpportunitiesPage from './pages/ExploreOpportunitiesPage';
import OpportunityDetailPage from './pages/OpportunityDetailPage';
import CreateOpportunityPage from './pages/CreateOpportunityPage';
import ProjectsPage from './pages/ProjectsPage';
const ProjectWorkspacePage = lazy(() => import('./pages/ProjectWorkspacePage'));
const ProjectInvitationPage = lazy(() => import('./pages/ProjectWorkspacePage').then(module => ({ default:module.ProjectInvitationPage })));
import ProjectDetailPage from './pages/ProjectDetailPage';
import CommunitiesPage from './pages/CommunitiesPage';
import CommunityWorkspacePage from './pages/CommunityWorkspacePage';
import PeopleDiscoveryPage from './pages/PeopleDiscoveryPage';
import ApplicationsPage from './pages/ApplicationsPage';
import MessagesPage from './pages/MessagesPage';
import OrganizationsPage from './pages/OrganizationsPage';
import OrganizationDetailPage from './pages/OrganizationDetailPage';
import KnowledgeCentrePage from './pages/KnowledgeCentrePage';
import AdminDashboardPage from './pages/AdminDashboardPage';
import NotFoundPage from './pages/NotFoundPage';

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <NotificationProvider>
          <ToastProvider>
            <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh' }}>
              <Navbar />
              <main style={{ flex: 1 }}>
                <Suspense fallback={<div className="container" role="status" style={{ padding:40 }}>Loading project workspace…</div>}><Routes>
                  {/* Public Core Routes */}
                  <Route path="/" element={<LandingPage />} />
                  <Route path="/login" element={<LoginPage />} />
                  <Route path="/register" element={<RegisterPage />} />
                  <Route path="/verify-email" element={<VerifyEmailPage />} />
                  <Route path="/explore" element={<ExploreOpportunitiesPage />} />
                  <Route path="/opportunities/:id" element={<OpportunityDetailPage />} />
                  <Route path="/projects" element={<ProtectedRoute><ProjectsPage /></ProtectedRoute>} />
                  <Route path="/projects/invitations/:token" element={<ProtectedRoute><ProjectInvitationPage /></ProtectedRoute>} />
                  <Route path="/projects/:id/workspace/:module?" element={<ProtectedRoute><ProjectWorkspacePage /></ProtectedRoute>} />
                  <Route path="/projects/:id" element={<ProtectedRoute><ProjectDetailPage /></ProtectedRoute>} />
                  <Route path="/communities" element={<ProtectedRoute><CommunitiesPage /></ProtectedRoute>} />
                  <Route path="/communities/:id/:module?" element={<ProtectedRoute><CommunityWorkspacePage /></ProtectedRoute>} />
                  <Route path="/people" element={<PeopleDiscoveryPage />} />
                  <Route path="/people/:id" element={<ProfilePage />} />
                  <Route path="/organizations" element={<ProtectedRoute><OrganizationsPage /></ProtectedRoute>} />
                  <Route path="/organizations/:id" element={<ProtectedRoute><OrganizationDetailPage /></ProtectedRoute>} />
                  <Route path="/knowledge" element={<ProtectedRoute><KnowledgeCentrePage /></ProtectedRoute>} />

                  {/* Protected Member Routes */}
                  <Route
                    path="/dashboard"
                    element={
                      <ProtectedRoute>
                        <DashboardPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/profile"
                    element={
                      <ProtectedRoute>
                        <ProfilePage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/opportunities/create"
                    element={
                      <ProtectedRoute>
                        <CreateOpportunityPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/applications"
                    element={
                      <ProtectedRoute>
                        <ApplicationsPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/messages"
                    element={
                      <ProtectedRoute>
                        <MessagesPage />
                      </ProtectedRoute>
                    }
                  />

                  {/* Administrator Only Route */}
                  <Route
                    path="/admin"
                    element={
                      <ProtectedRoute adminOnly={true}>
                        <AdminDashboardPage />
                      </ProtectedRoute>
                    }
                  />

                  {/* Fallback */}
                  <Route path="*" element={<NotFoundPage />} />
                </Routes></Suspense>
              </main>
              <Footer />
            </div>
          </ToastProvider>
        </NotificationProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}

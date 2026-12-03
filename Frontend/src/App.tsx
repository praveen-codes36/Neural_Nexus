/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { ProtectedRoute } from './app/ProtectedRoute';
import { AccessibilitySync } from './components/common/AccessibilitySync';
import { ConfirmDialog } from './components/feedback/ConfirmDialog';
import { ErrorBoundary } from './components/feedback/ErrorBoundary';
import { TableSkeleton } from './components/feedback/States';
import { ToastContainer } from './components/feedback/ToastContainer';
import { AdminLayout } from './components/layout/AdminLayout';
import { queryClient } from './lib/queryClient';
import { useAuthStore } from './store/useAuthStore';

// Code-split major routes
const LandingPage = React.lazy(() =>
  import('./features/landing/LandingPage').then((m) => ({ default: m.LandingPage }))
);
const LoginPage = React.lazy(() =>
  import('./features/auth/LoginPage').then((m) => ({ default: m.LoginPage }))
);
const StudentPortalPage = React.lazy(() =>
  import('./features/student-portal/StudentPortalPage').then((m) => ({
    default: m.StudentPortalPage,
  }))
);
const DashboardPage = React.lazy(() =>
  import('./features/dashboard/DashboardPage').then((m) => ({ default: m.DashboardPage }))
);
const InstitutionPage = React.lazy(() =>
  import('./features/institution/InstitutionPage').then((m) => ({ default: m.InstitutionPage }))
);
const DepartmentsPage = React.lazy(() =>
  import('./features/departments/DepartmentsPage').then((m) => ({ default: m.DepartmentsPage }))
);
const SemestersPage = React.lazy(() =>
  import('./features/semesters/SemestersPage').then((m) => ({ default: m.SemestersPage }))
);
const StudentsPage = React.lazy(() =>
  import('./features/students/StudentsPage').then((m) => ({ default: m.StudentsPage }))
);
const CoursesPage = React.lazy(() =>
  import('./features/courses/CoursesPage').then((m) => ({ default: m.CoursesPage }))
);
const RegistrationsPage = React.lazy(() =>
  import('./features/registrations/RegistrationsPage').then((m) => ({
    default: m.RegistrationsPage,
  }))
);
const FacultyPage = React.lazy(() =>
  import('./features/faculty/FacultyPage').then((m) => ({ default: m.FacultyPage }))
);
const AssistantsPage = React.lazy(() =>
  import('./features/assistants/AssistantsPage').then((m) => ({ default: m.AssistantsPage }))
);
const InfrastructurePage = React.lazy(() =>
  import('./features/infrastructure/InfrastructurePage').then((m) => ({
    default: m.InfrastructurePage,
  }))
);
const PoliciesPage = React.lazy(() =>
  import('./features/policies/PoliciesPage').then((m) => ({ default: m.PoliciesPage }))
);
const SchedulingPage = React.lazy(() =>
  import('./features/scheduling/SchedulingPage').then((m) => ({ default: m.SchedulingPage }))
);
const TimetablePage = React.lazy(() =>
  import('./features/timetable/TimetablePage').then((m) => ({ default: m.TimetablePage }))
);
const SeatingPage = React.lazy(() =>
  import('./features/seating/SeatingPage').then((m) => ({ default: m.SeatingPage }))
);
const DutiesPage = React.lazy(() =>
  import('./features/duties/DutiesPage').then((m) => ({ default: m.DutiesPage }))
);
const PreparationGapPage = React.lazy(() =>
  import('./features/preparation-gap/PreparationGapPage').then((m) => ({
    default: m.PreparationGapPage,
  }))
);
const AccessibilityPage = React.lazy(() =>
  import('./features/accessibility/AccessibilityPage').then((m) => ({
    default: m.AccessibilityPage,
  }))
);
const ValidationPage = React.lazy(() =>
  import('./features/validation/ValidationPage').then((m) => ({ default: m.ValidationPage }))
);
const WhatIfPage = React.lazy(() =>
  import('./features/what-if/WhatIfPage').then((m) => ({ default: m.WhatIfPage }))
);
const ReportsPage = React.lazy(() =>
  import('./features/reports/ReportsPage').then((m) => ({ default: m.ReportsPage }))
);
const SettingsPage = React.lazy(() =>
  import('./features/settings/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);

function RouteLoadingFallback() {
  return (
    <div className="p-6 max-w-5xl mx-auto">
      <TableSkeleton rows={6} cols={4} />
    </div>
  );
}

export default function App() {
  const restoreSession = useAuthStore((s) => s.restoreSession);

  useEffect(() => {
    void restoreSession();
  }, [restoreSession]);

  return (
    <QueryClientProvider client={queryClient}>
      <AccessibilitySync />
      <ErrorBoundary fallbackTitle="ExamSync Application Error">
        <BrowserRouter>
          <Suspense fallback={<RouteLoadingFallback />}>
            <Routes>
              {/* Public Routes */}
              <Route path="/" element={<LandingPage />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/find-my-seat" element={<StudentPortalPage />} />

              {/* Protected Administrative Workspace */}
              <Route
                element={
                  <ProtectedRoute>
                    <AdminLayout />
                  </ProtectedRoute>
                }
              >
                <Route path="/dashboard" element={<DashboardPage />} />
                <Route path="/institution" element={<InstitutionPage />} />
                <Route path="/departments" element={<DepartmentsPage />} />
                <Route path="/semesters" element={<SemestersPage />} />
                <Route path="/students" element={<StudentsPage />} />
                <Route path="/courses" element={<CoursesPage />} />
                <Route path="/registrations" element={<RegistrationsPage />} />
                <Route path="/faculty" element={<FacultyPage />} />
                <Route path="/teaching-assistants" element={<AssistantsPage />} />
                <Route path="/infrastructure" element={<InfrastructurePage />} />
                <Route path="/policies" element={<PoliciesPage />} />
                <Route path="/scheduling" element={<SchedulingPage />} />
                <Route path="/timetable" element={<TimetablePage />} />
                <Route path="/seating" element={<SeatingPage />} />
                <Route path="/duties" element={<DutiesPage />} />
                <Route path="/preparation-gap" element={<PreparationGapPage />} />
                <Route path="/accessibility" element={<AccessibilityPage />} />
                <Route path="/validation" element={<ValidationPage />} />
                <Route path="/what-if" element={<WhatIfPage />} />
                <Route path="/reports" element={<ReportsPage />} />
                <Route path="/settings" element={<SettingsPage />} />
              </Route>

              {/* Fallback */}
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
        <ToastContainer />
        <ConfirmDialog />
      </ErrorBoundary>
    </QueryClientProvider>
  );
}

import React from 'react';
import { Navigate, useLocation, Link } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { useAuthStore } from '../store/useAuthStore';
import type { UserRole } from '../types/domain';

interface ProtectedRouteProps {
  children: React.ReactNode;
  allowedRoles?: UserRole[];
}

export function ProtectedRoute({ children, allowedRoles }: ProtectedRouteProps) {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const isRestoringSession = useAuthStore((s) => s.isRestoringSession);
  const user = useAuthStore((s) => s.user);
  const location = useLocation();

  if (isRestoringSession) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F4F6F9] text-sm text-[#64748B]">
        Verifying institutional session...
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }

  if (allowedRoles && user && !allowedRoles.includes(user.role)) {
    return (
      <div className="max-w-lg mx-auto mt-16 bg-white border border-[#E2E8F0] rounded-lg p-6 text-center space-y-3">
        <ShieldAlert className="w-8 h-8 text-[#C0392B] mx-auto" aria-hidden="true" />
        <h1 className="text-lg font-display font-bold text-[#0B2545]">
          Insufficient Role Permissions (403)
        </h1>
        <p className="text-xs text-[#64748B]">
          Your signed-in role ({user.role}) does not have authorization to access this administrative workflow.
        </p>
        <Link
          to="/dashboard"
          className="inline-block mt-2 px-4 py-2 text-xs font-semibold bg-[#0B2545] text-white rounded-md hover:bg-[#13315C]"
        >
          Return to Dashboard
        </Link>
      </div>
    );
  }

  return <>{children}</>;
}

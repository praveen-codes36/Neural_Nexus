import { create } from 'zustand';
import { apiClient, DEFAULT_API_BASE_URL } from '../services/apiClient';
import { authService } from '../services/domainServices';
import type { AuthUser, DataMode, UserRole } from '../types/domain';

interface AuthState {
  user: AuthUser | null;
  isAuthenticated: boolean;
  isRestoringSession: boolean;
  sessionNotice: string | null;
  dataMode: DataMode;
  apiBaseUrl: string;
  loginAsRole: (role: UserRole, email?: string, name?: string) => void;
  loginWithCredentials: (email: string, password: string) => Promise<void>;
  restoreSession: () => Promise<void>;
  logout: () => Promise<void>;
  clearSessionNotice: () => void;
  setDataMode: (mode: DataMode) => void;
  setApiBaseUrl: (url: string) => void;
}

const ROLE_DEFAULTS: Record<UserRole, { name: string; designation: string }> = {
  admin: {
    name: 'Prof. R. Subramanian',
    designation: 'Controller of Examinations',
  },
  coordinator: {
    name: 'Dr. Ananya Deshmukh',
    designation: 'Examination Cell Coordinator',
  },
  faculty: {
    name: 'Dr. Vikram Patel',
    designation: 'Department Faculty Representative',
  },
  viewer: {
    name: 'Audit Observer',
    designation: 'Read-Only Academic Auditor',
  },
};

export const useAuthStore = create<AuthState>((set, get) => {
  apiClient.setUnauthorizedHandler(() => {
    set({
      isAuthenticated: false,
      user: null,
      sessionNotice: 'Your backend session expired or is unauthorized (401). Please sign in again.',
    });
  });

  return {
    user: null,
    isAuthenticated: false,
    isRestoringSession: false,
    sessionNotice: null,
    dataMode: 'development-seed',
    apiBaseUrl: DEFAULT_API_BASE_URL,

    loginAsRole: (role, email, name) => {
      const defaults = ROLE_DEFAULTS[role];
      set({
        isAuthenticated: true,
        sessionNotice: null,
        user: {
          id: `usr-${role}`,
          name: name?.trim() || defaults.name,
          email: email?.trim() || `${role}@examsync.edu.in`,
          role,
          designation: defaults.designation,
        },
      });
    },

    loginWithCredentials: async (email, password) => {
      const mode = get().dataMode;
      const resp = await authService.login({ email, password }, mode);
      set({
        isAuthenticated: true,
        user: resp.user,
        sessionNotice: null,
      });
    },

    restoreSession: async () => {
      const mode = get().dataMode;
      if (mode === 'development-seed') return;
      set({ isRestoringSession: true });
      try {
        const resp = await authService.restoreSession(mode);
        if (resp?.user) {
          set({
            isAuthenticated: true,
            user: resp.user,
            sessionNotice: null,
          });
        } else {
          set({ isAuthenticated: false, user: null });
        }
      } catch {
        set({
          sessionNotice: 'Unable to verify backend session. Check API connectivity or sign in again.',
        });
      } finally {
        set({ isRestoringSession: false });
      }
    },

    logout: async () => {
      const mode = get().dataMode;
      try {
        await authService.logout(mode);
      } catch {
        // Proceed with clearing client memory session regardless of backend disconnect
      }
      set({ isAuthenticated: false, user: null, sessionNotice: null });
    },

    clearSessionNotice: () => set({ sessionNotice: null }),

    setDataMode: (mode) => {
      apiClient.setMode(mode);
      set({ dataMode: mode, sessionNotice: null });
    },

    setApiBaseUrl: (url) => {
      apiClient.setBaseUrl(url);
      set({ apiBaseUrl: apiClient.getConfig().baseUrl });
    },
  };
});

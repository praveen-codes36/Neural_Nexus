import { create } from 'zustand';
import type { LanguageCode } from '../src/i18n/translations';

export type FontSizeOption = 'sm' | 'md' | 'lg';

export interface AppNotification {
  id: string;
  title: string;
  message: string;
  severity: 'info' | 'warning' | 'error' | 'success';
  timestamp: string;
  read: boolean;
}

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  variant: 'info' | 'success' | 'warning' | 'error';
}

export interface ConfirmDialogState {
  isOpen: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel: string;
  destructive?: boolean;
  onConfirm: (() => void) | null;
}

interface UiState {
  language: LanguageCode;
  highContrast: boolean;
  fontSize: FontSizeOption;
  reduceMotion: boolean;
  sidebarCollapsed: boolean;
  mobileMenuOpen: boolean;
  searchModalOpen: boolean;
  notifications: AppNotification[];
  toasts: ToastMessage[];
  confirmDialog: ConfirmDialogState;

  setLanguage: (lang: LanguageCode) => void;
  toggleHighContrast: () => void;
  setFontSize: (size: FontSizeOption) => void;
  toggleReduceMotion: () => void;
  setReduceMotion: (val: boolean) => void;
  toggleSidebarCollapsed: () => void;
  setMobileMenuOpen: (open: boolean) => void;
  setSearchModalOpen: (open: boolean) => void;
  addNotification: (item: Omit<AppNotification, 'id' | 'timestamp' | 'read'>) => void;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  pushToast: (toast: Omit<ToastMessage, 'id'>) => void;
  dismissToast: (id: string) => void;
  openConfirmDialog: (opts: Omit<ConfirmDialogState, 'isOpen'>) => void;
  closeConfirmDialog: () => void;
}

const prefersSystemReducedMotion =
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export const useUiStore = create<UiState>((set) => ({
  language: 'en',
  highContrast: false,
  fontSize: 'md',
  reduceMotion: prefersSystemReducedMotion,
  sidebarCollapsed: false,
  mobileMenuOpen: false,
  searchModalOpen: false,
  notifications: [
    {
      id: 'notif-seed-init',
      title: 'Development Seed Loaded',
      message: '600 students, 161 courses, and 7 examination rooms loaded for local evaluation.',
      severity: 'info',
      timestamp: new Date().toISOString(),
      read: false,
    },
  ],
  toasts: [],
  confirmDialog: {
    isOpen: false,
    title: '',
    description: '',
    confirmLabel: 'Confirm',
    cancelLabel: 'Cancel',
    destructive: false,
    onConfirm: null,
  },

  setLanguage: (language) => set({ language }),
  toggleHighContrast: () => set((s) => ({ highContrast: !s.highContrast })),
  setFontSize: (fontSize) => set({ fontSize }),
  toggleReduceMotion: () => set((s) => ({ reduceMotion: !s.reduceMotion })),
  setReduceMotion: (reduceMotion) => set({ reduceMotion }),
  toggleSidebarCollapsed: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  setMobileMenuOpen: (mobileMenuOpen) => set({ mobileMenuOpen }),
  setSearchModalOpen: (searchModalOpen) => set({ searchModalOpen }),

  addNotification: (item) =>
    set((s) => ({
      notifications: [
        {
          ...item,
          id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: new Date().toISOString(),
          read: false,
        },
        ...s.notifications,
      ],
    })),

  markNotificationRead: (id) =>
    set((s) => ({
      notifications: s.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)),
    })),

  markAllNotificationsRead: () =>
    set((s) => ({
      notifications: s.notifications.map((n) => ({ ...n, read: true })),
    })),

  pushToast: (toast) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    set((s) => ({ toasts: [...s.toasts, { ...toast, id }] }));
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, 4500);
  },

  dismissToast: (id) =>
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  openConfirmDialog: (opts) =>
    set({
      confirmDialog: {
        ...opts,
        isOpen: true,
      },
    }),

  closeConfirmDialog: () =>
    set((s) => ({
      confirmDialog: {
        ...s.confirmDialog,
        isOpen: false,
        onConfirm: null,
      },
    })),
}));

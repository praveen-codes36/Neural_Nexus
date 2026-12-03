import { create } from 'zustand';
import type {
  ActivityCategory,
  ActivityRecord,
  HistoricalBaselineSnapshot,
} from '../types/domain';

export interface BackendProbeResult {
  checkedAt: string;
  reachable: boolean;
  databaseConnected: boolean | null;
  optimizerConnected: boolean | null;
  detail: string;
}

interface ActivityState {
  records: ActivityRecord[];
  historicalBaseline: HistoricalBaselineSnapshot | null;
  lastSyncedAt: string | null;
  probeResult: BackendProbeResult | null;

  recordActivity: (entry: {
    category: ActivityCategory;
    title: string;
    detail: string;
    actor?: string;
    status?: 'completed' | 'warning' | 'failed';
    targetRoute: string;
  }) => void;
  ensureBaselineCaptured: (snapshot: Omit<HistoricalBaselineSnapshot, 'capturedAt'>) => void;
  updateBaseline: (snapshot: Omit<HistoricalBaselineSnapshot, 'capturedAt'>) => void;
  setProbeResult: (result: BackendProbeResult | null) => void;
  markSynced: (timestamp?: string) => void;
}

const INITIAL_BOOT_ISO = new Date().toISOString();

export const useActivityStore = create<ActivityState>((set, get) => ({
  records: [
    {
      id: 'act-init-seed',
      category: 'dataset-import',
      title: 'Development seed dataset initialized',
      detail: 'Loaded 8 departments, 4 semesters, 600 students, 161 courses, 40 faculty, 23 TAs, and 7 rooms.',
      actor: 'System Seed Loader',
      timestamp: INITIAL_BOOT_ISO,
      status: 'completed',
      targetRoute: '/students',
    },
    {
      id: 'act-init-schedule',
      category: 'generation-attempt',
      title: 'Baseline examination timetable computed',
      detail: 'Placed 161 / 161 active courses across 14-day examination window with interleaved seating.',
      actor: 'Constraint Solver',
      timestamp: INITIAL_BOOT_ISO,
      status: 'completed',
      targetRoute: '/timetable',
    },
  ],
  historicalBaseline: null,
  lastSyncedAt: null,
  probeResult: null,

  recordActivity: (entry) =>
    set((s) => ({
      records: [
        {
          id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          category: entry.category,
          title: entry.title,
          detail: entry.detail,
          actor: entry.actor ?? 'Examination Coordinator',
          timestamp: new Date().toISOString(),
          status: entry.status ?? 'completed',
          targetRoute: entry.targetRoute,
        },
        ...s.records,
      ].slice(0, 60),
    })),

  ensureBaselineCaptured: (snapshot) => {
    if (get().historicalBaseline === null) {
      set({
        historicalBaseline: {
          ...snapshot,
          capturedAt: new Date().toISOString(),
        },
      });
    }
  },

  updateBaseline: (snapshot) =>
    set({
      historicalBaseline: {
        ...snapshot,
        capturedAt: new Date().toISOString(),
      },
    }),

  setProbeResult: (probeResult) => set({ probeResult }),

  markSynced: (timestamp) =>
    set({ lastSyncedAt: timestamp ?? new Date().toISOString() }),
}));

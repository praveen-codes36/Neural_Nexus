import { create } from 'zustand';
import { apiClient } from '../services/apiClient';
import type {
  Examination,
  ExaminationSlot,
  Policy,
  PolicyFieldDiff,
} from '../types/domain';
import {
  buildExaminationSlotsFromCalendar,
  bumpPolicyVersion,
  clonePolicy,
  computePolicyDiff,
} from '../utils/policyEngine';
import { generateSeedDataset } from '../utils/seedData';

const initialSeed = generateSeedDataset(20261202);

interface ExaminationState {
  examination: Examination;
  slots: ExaminationSlot[];
  policy: Policy;
  draftPolicy: Policy | null;
  policyVersions: Policy[];
  updateExamination: (patch: Partial<Examination>) => void;
  updatePolicy: (patch: Partial<Policy>) => void;
  setDraftPolicy: (draft: Policy | null) => void;
  saveDraftPolicy: (draft: Policy, actor?: string) => Promise<Policy>;
  publishPolicy: (
    nextPolicy: Policy,
    actor?: string,
    bumpKind?: 'minor' | 'major',
    summaryNote?: string
  ) => Promise<{ published: Policy; diffs: PolicyFieldDiff[] }>;
  discardDraft: () => void;
  resetPolicy: () => void;
}

export const useExaminationStore = create<ExaminationState>((set, get) => ({
  examination: initialSeed.examination,
  slots: initialSeed.slots,
  policy: initialSeed.defaultPolicy,
  draftPolicy: null,
  policyVersions: [clonePolicy(initialSeed.defaultPolicy)],

  updateExamination: (patch) =>
    set((s) => ({ examination: { ...s.examination, ...patch } })),

  updatePolicy: (patch) =>
    set((s) => ({
      policy: {
        ...s.policy,
        ...patch,
        updatedAt: new Date().toISOString(),
      },
    })),

  setDraftPolicy: (draft) => set({ draftPolicy: draft }),

  saveDraftPolicy: async (draft, actor = 'Examination Coordinator') => {
    const now = new Date().toISOString();
    const diffs = computePolicyDiff(get().policy, draft);
    const nextDraft: Policy = {
      ...clonePolicy(draft),
      status: 'draft',
      updatedAt: now,
      changeHistory: [
        ...draft.changeHistory,
        {
          version: `${draft.version}-draft`,
          timestamp: now,
          author: actor,
          action: 'draft-saved',
          summary:
            diffs.length > 0
              ? `Saved draft with ${diffs.length} modified parameter(s).`
              : 'Saved policy draft checkpoint.',
          diffs,
        },
      ],
    };

    const persisted = await apiClient.savePolicyDraft(nextDraft);
    set({ draftPolicy: persisted });
    return persisted;
  },

  publishPolicy: async (
    nextPolicy,
    actor = 'Examination Coordinator',
    bumpKind = 'minor',
    summaryNote
  ) => {
    const state = get();
    const currentPublished = state.policy;
    const now = new Date().toISOString();
    const diffs = computePolicyDiff(currentPublished, nextPolicy);
    const nextVersion = bumpPolicyVersion(currentPublished.version, bumpKind);

    const publishedCandidate: Policy = {
      ...clonePolicy(nextPolicy),
      version: nextVersion,
      status: 'published',
      updatedAt: now,
      changeHistory: [
        ...currentPublished.changeHistory,
        {
          version: nextVersion,
          timestamp: now,
          author: actor,
          action: 'published',
          summary:
            summaryNote?.trim() ||
            `Published v${nextVersion} with ${diffs.length} configuration change(s).`,
          diffs,
        },
      ],
    };

    const persisted = await apiClient.publishPolicy(publishedCandidate);
    await apiClient.updateExaminationCalendar(state.examination.id, persisted.calendar);

    const rebuiltSlots = buildExaminationSlotsFromCalendar(
      state.examination.id,
      persisted.calendar
    );

    const archivedVersions = state.policyVersions.map((v) =>
      v.status === 'published' ? { ...v, status: 'archived' as const } : v
    );

    set({
      policy: persisted,
      draftPolicy: null,
      policyVersions: [...archivedVersions, clonePolicy(persisted)],
      slots: rebuiltSlots,
      examination: {
        ...state.examination,
        startDate: persisted.calendar.startDate,
        endDate: persisted.calendar.endDate,
      },
    });

    return { published: persisted, diffs };
  },

  discardDraft: () => set({ draftPolicy: null }),

  resetPolicy: () => {
    const fresh = generateSeedDataset(20261202);
    set({
      examination: fresh.examination,
      slots: fresh.slots,
      policy: fresh.defaultPolicy,
      draftPolicy: null,
      policyVersions: [clonePolicy(fresh.defaultPolicy)],
    });
  },
}));

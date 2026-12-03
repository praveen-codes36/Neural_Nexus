import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  FileCheck2,
  GitBranch,
  HelpCircle,
  RotateCcw,
  Save,
  Shield,
  Users,
  UserCheck,
} from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { useActivityStore } from '../../store/useActivityStore';
import { useAuthStore } from '../../store/useAuthStore';
import { useExaminationStore } from '../../store/useExaminationStore';
import { useResourceStore } from '../../store/useResourceStore';
import { useUiStore } from '../../store/useUiStore';
import type { Policy } from '../../types/domain';
import {
  buildExaminationSlotsFromCalendar,
  bumpPolicyVersion,
  clonePolicy,
  computePolicyDiff,
  validateExaminationCalendar,
  validateFullPolicy,
} from '../../utils/policyEngine';
import { CalendarPolicySection } from './CalendarPolicySection';
import { FacultyQuotasSection } from './FacultyQuotasSection';
import { PolicyVersionsSection } from './PolicyVersionsSection';
import { RulesPolicySection } from './RulesPolicySection';
import { TaPolicySection } from './TaPolicySection';

type PolicySectionId = 'calendar' | 'rules' | 'faculty' | 'ta' | 'versions';

const SECTION_NAV: Array<{
  id: PolicySectionId;
  label: string;
  description: string;
  validationSection?:
    | 'Calendar'
    | 'Mandatory Rules'
    | 'Optimization Preferences'
    | 'Faculty Quotas'
    | 'TA Configuration';
  icon: typeof Calendar;
}> = [
  {
    id: 'calendar',
    label: 'Examination Calendar',
    description: 'Dates, sessions & holidays',
    validationSection: 'Calendar',
    icon: Calendar,
  },
  {
    id: 'rules',
    label: 'Rules & Mandates',
    description: 'Hard locks vs preferences',
    validationSection: 'Mandatory Rules',
    icon: Shield,
  },
  {
    id: 'faculty',
    label: 'Faculty Quotas',
    description: 'Designation duty matrix',
    validationSection: 'Faculty Quotas',
    icon: UserCheck,
  },
  {
    id: 'ta',
    label: 'TA Configuration',
    description: 'Ratios & live staffing',
    validationSection: 'TA Configuration',
    icon: Users,
  },
  {
    id: 'versions',
    label: 'Versions & Diffs',
    description: 'Audit log & comparisons',
    icon: GitBranch,
  },
];

export function PoliciesPage() {
  const {
    examination,
    policy,
    draftPolicy,
    policyVersions,
    saveDraftPolicy,
    publishPolicy,
    discardDraft,
    resetPolicy,
  } = useExaminationStore();
  const { faculty, rooms, teachingAssistants } = useResourceStore();
  const user = useAuthStore((s) => s.user);
  const recordActivity = useActivityStore((s) => s.recordActivity);
  const { pushToast, openConfirmDialog } = useUiStore();

  const [activeSection, setActiveSection] = useState<PolicySectionId>('calendar');
  const [workingPolicy, setWorkingPolicy] = useState<Policy>(() =>
    clonePolicy(draftPolicy ?? policy)
  );
  const [showHelp, setShowHelp] = useState(false);
  const [showPublishModal, setShowPublishModal] = useState(false);
  const [bumpKind, setBumpKind] = useState<'minor' | 'major'>('minor');
  const [publishNote, setPublishNote] = useState('');
  const [savingDraft, setSavingDraft] = useState(false);
  const [publishing, setPublishing] = useState(false);

  // Sync working state if store policy changes via reset or publish
  useEffect(() => {
    setWorkingPolicy(clonePolicy(draftPolicy ?? policy));
  }, [policy, draftPolicy]);

  const calendarValidation = useMemo(
    () => validateExaminationCalendar(workingPolicy.calendar),
    [workingPolicy.calendar]
  );

  const fullValidation = useMemo(
    () => validateFullPolicy(workingPolicy),
    [workingPolicy]
  );

  const previewSlots = useMemo(
    () => buildExaminationSlotsFromCalendar(examination.id, workingPolicy.calendar),
    [examination.id, workingPolicy.calendar]
  );

  const diffsFromPublished = useMemo(
    () => computePolicyDiff(policy, workingPolicy),
    [policy, workingPolicy]
  );

  const hasUnsavedChanges = diffsFromPublished.length > 0 || draftPolicy !== null;
  const hardErrors = fullValidation.issues.filter((i) => i.severity === 'error');

  const errorCountForSection = (sectionId: PolicySectionId) => {
    if (sectionId === 'calendar') {
      return hardErrors.filter((i) => i.section === 'Calendar').length;
    }
    if (sectionId === 'rules') {
      return hardErrors.filter(
        (i) => i.section === 'Mandatory Rules' || i.section === 'Optimization Preferences'
      ).length;
    }
    if (sectionId === 'faculty') {
      return hardErrors.filter((i) => i.section === 'Faculty Quotas').length;
    }
    if (sectionId === 'ta') {
      return hardErrors.filter((i) => i.section === 'TA Configuration').length;
    }
    return 0;
  };

  const handleSaveDraft = async () => {
    setSavingDraft(true);
    try {
      await saveDraftPolicy(workingPolicy, user?.name ?? 'Examination Coordinator');
      recordActivity({
        category: 'policy-change',
        title: `Saved policy draft (${workingPolicy.id})`,
        detail: `${diffsFromPublished.length} change(s) staged against published v${policy.version}`,
        actor: user?.name,
        targetRoute: '/policies',
      });
      pushToast({
        title: 'Policy draft saved',
        description: `Draft checkpoint stored without altering published v${policy.version} or prior schedules.`,
        variant: 'info',
      });
    } catch (err) {
      pushToast({
        title: 'Failed to save draft',
        description: err instanceof Error ? err.message : 'Adapter error',
        variant: 'error',
      });
    } finally {
      setSavingDraft(false);
    }
  };

  const handleRevertChanges = () => {
    discardDraft();
    setWorkingPolicy(clonePolicy(policy));
    pushToast({
      title: 'Reverted unsaved policy changes',
      description: `Restored published configuration v${policy.version}.`,
      variant: 'info',
    });
  };

  const handleConfirmPublish = async () => {
    if (!fullValidation.valid) return;
    setPublishing(true);
    try {
      const result = await publishPolicy(
        workingPolicy,
        user?.name ?? 'Examination Coordinator',
        bumpKind,
        publishNote
      );
      setShowPublishModal(false);
      setPublishNote('');
      recordActivity({
        category: 'policy-change',
        title: `Published examination policy v${result.published.version}`,
        detail: `${result.diffs.length} parameter(s) updated · ${previewSlots.length} active slots rebuilt`,
        actor: user?.name,
        targetRoute: '/policies',
      });
      pushToast({
        title: `Policy v${result.published.version} published`,
        description:
          'Active calendar slots updated. Previous timetable runs remain preserved under their original version.',
        variant: 'success',
      });
    } catch (err) {
      pushToast({
        title: 'Publish failed',
        description: err instanceof Error ? err.message : 'Policy endpoint error',
        variant: 'error',
      });
    } finally {
      setPublishing(false);
    }
  };

  const handleResetToSeedBaseline = () => {
    openConfirmDialog({
      title: 'Restore Institutional Seed Policy Baseline?',
      description:
        'Resets the examination policy registry to initial seed v1.0.0. Previously generated schedule snapshots in Scheduling remain preserved.',
      confirmLabel: 'Restore Seed Policy',
      cancelLabel: 'Cancel',
      destructive: true,
      onConfirm: () => {
        resetPolicy();
        recordActivity({
          category: 'policy-change',
          title: 'Reset examination policy to seed baseline',
          detail: 'Restored v1.0.0 baseline configuration',
          actor: user?.name,
          status: 'warning',
          targetRoute: '/policies',
        });
        pushToast({ title: 'Restored institutional seed policy baseline', variant: 'info' });
      },
    });
  };

  const proposedVersion = bumpPolicyVersion(policy.version, bumpKind);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-[#0B2545]">
            Examination Policy & Configuration Centre
          </h1>
          <p className="text-xs text-[#64748B] mt-1">
            Configure institutional calendars, non-downgradable mandates, faculty duty quotas, TA ratios, and versioned policy releases.
          </p>
          <div className="flex flex-wrap items-center gap-3 mt-2.5 text-[11px] font-mono text-[#64748B] tabular-nums">
            <span className="px-2 py-0.5 bg-[#F4F6F9] border border-[#E2E8F0] rounded text-[#0B2545] font-semibold">
              {policy.id} · v{policy.version} ({policy.status})
            </span>
            {draftPolicy && (
              <span className="px-2 py-0.5 bg-amber-50 border border-[#F28C28]/50 rounded text-[#B45309] font-semibold">
                Draft Staged
              </span>
            )}
            <span>Modified: {policy.updatedAt.slice(0, 10)}</span>
            <span>Author: {policy.createdBy}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-expanded={showHelp}
            onClick={() => setShowHelp((v) => !v)}
          >
            <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Policy Guide</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleResetToSeedBaseline}
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Reset Baseline</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!hasUnsavedChanges}
            onClick={handleRevertChanges}
          >
            <span>Revert Changes</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            loading={savingDraft}
            disabled={diffsFromPublished.length === 0 && draftPolicy !== null}
            onClick={handleSaveDraft}
          >
            <Save className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Save Draft</span>
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={!fullValidation.valid || (diffsFromPublished.length === 0 && !draftPolicy)}
            onClick={() => setShowPublishModal(true)}
          >
            <FileCheck2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Publish Policy</span>
          </Button>
        </div>
      </div>

      {showHelp && (
        <div className="border border-[#13315C]/30 bg-[#F4F6F9] rounded-lg p-4 text-xs text-[#0B2545] space-y-1.5">
          <p className="font-semibold">Administrator Policy Governance Guide</p>
          <ul className="list-disc pl-5 text-[#64748B] space-y-1">
            <li>
              <strong>Calendar Changes:</strong> Publishing calendar updates automatically rebuilds active examination slots for future scheduling runs.
            </li>
            <li>
              <strong>Mandatory vs Preference Rules:</strong> Core safety mandates (zero student clashes, room capacity, accessibility, faculty eligibility) remain permanently locked.
            </li>
            <li>
              <strong>Version Isolation:</strong> Publishing creates an immutable policy version bump. Existing timetables retain their original policy snapshot and are never silently overwritten.
            </li>
          </ul>
        </div>
      )}

      {hardErrors.length > 0 && (
        <div
          role="alert"
          className="border border-[#C0392B]/40 bg-red-50/70 rounded-lg p-4 space-y-1.5"
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-[#C0392B]">
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              Policy Cannot Be Published — {hardErrors.length} Validation Error(s) Detected
            </span>
          </div>
          <ul className="list-disc pl-5 text-xs text-[#0B2545] space-y-0.5">
            {hardErrors.map((issue, idx) => (
              <li key={`${issue.section}-${issue.field}-${idx}`}>
                <strong>{issue.section}:</strong> {issue.message}
              </li>
            ))}
          </ul>
        </div>
      )}

      {diffsFromPublished.length > 0 && hardErrors.length === 0 && (
        <div className="border border-[#2E8B57]/30 bg-emerald-50/50 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 font-semibold text-[#2E8B57]">
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              {diffsFromPublished.length} pending modification(s) validated and ready to save as draft or publish.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setActiveSection('versions')}
            className="text-[#13315C] font-semibold hover:underline cursor-pointer"
          >
            Inspect Diffs →
          </button>
        </div>
      )}

      <nav
        aria-label="Policy configuration sections"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5"
      >
        {SECTION_NAV.map((sec) => {
          const Icon = sec.icon;
          const active = activeSection === sec.id;
          const errCount = errorCountForSection(sec.id);

          return (
            <button
              key={sec.id}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => setActiveSection(sec.id)}
              className={`text-left px-3.5 py-3 rounded-lg border transition-colors cursor-pointer ${
                active
                  ? 'bg-[#0B2545] text-white border-[#0B2545]'
                  : 'bg-white text-[#0B2545] border-[#E2E8F0] hover:border-[#13315C]/50'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-xs font-semibold">
                  <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>{sec.label}</span>
                </span>
                {errCount > 0 && (
                  <span className="px-1.5 py-0.5 text-[10px] font-mono font-bold bg-[#C0392B] text-white rounded">
                    {errCount}
                  </span>
                )}
              </div>
              <p
                className={`text-[11px] mt-1 ${
                  active ? 'text-slate-300' : 'text-[#64748B]'
                }`}
              >
                {sec.description}
              </p>
            </button>
          );
        })}
      </nav>

      {activeSection === 'calendar' && (
        <CalendarPolicySection
          policy={workingPolicy}
          validation={calendarValidation}
          onChange={setWorkingPolicy}
        />
      )}

      {activeSection === 'rules' && (
        <RulesPolicySection policy={workingPolicy} onChange={setWorkingPolicy} />
      )}

      {activeSection === 'faculty' && (
        <FacultyQuotasSection
          policy={workingPolicy}
          faculty={faculty}
          onChange={setWorkingPolicy}
        />
      )}

      {activeSection === 'ta' && (
        <TaPolicySection
          policy={workingPolicy}
          rooms={rooms}
          slots={previewSlots}
          teachingAssistants={teachingAssistants}
          onChange={setWorkingPolicy}
        />
      )}

      {activeSection === 'versions' && (
        <PolicyVersionsSection
          activePolicy={policy}
          workingPolicy={workingPolicy}
          versions={policyVersions}
          hasUnsavedChanges={hasUnsavedChanges}
        />
      )}

      {showPublishModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="publish-policy-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
        >
          <div className="bg-white border border-[#E2E8F0] rounded-lg max-w-2xl w-full p-6 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-4 border-b border-[#E2E8F0] pb-3">
              <div>
                <h2
                  id="publish-policy-modal-title"
                  className="text-base font-semibold text-[#0B2545]"
                >
                  Pre-Publish Policy Change Summary
                </h2>
                <p className="text-xs text-[#64748B] mt-0.5">
                  Review all modifications before publishing v{proposedVersion}. Previously generated examination runs remain preserved under v{policy.version}.
                </p>
              </div>
              <span className="px-2 py-1 text-xs font-mono font-semibold bg-[#F4F6F9] border border-[#E2E8F0] rounded text-[#0B2545] tabular-nums whitespace-nowrap shrink-0">
                v{policy.version} → v{proposedVersion}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="version-bump-kind"
                  className="block text-xs font-semibold text-[#0B2545] mb-1.5"
                >
                  Version Release Type
                </label>
                <select
                  id="version-bump-kind"
                  value={bumpKind}
                  onChange={(e) =>
                    setBumpKind(e.target.value === 'major' ? 'major' : 'minor')
                  }
                  className="w-full px-3 py-2 text-xs bg-white border border-[#E2E8F0] rounded-md text-[#0B2545]"
                >
                  <option value="minor">
                    Minor Policy Revision (v{bumpPolicyVersion(policy.version, 'minor')})
                  </option>
                  <option value="major">
                    Major Senate Mandate (v{bumpPolicyVersion(policy.version, 'major')})
                  </option>
                </select>
              </div>

              <Input
                label="Publish Audit Note (Optional)"
                placeholder="e.g., Added Convocation holiday & adjusted TA ratio"
                value={publishNote}
                onChange={(e) => setPublishNote(e.target.value)}
              />
            </div>

            <div className="text-xs bg-[#F4F6F9] border border-[#E2E8F0] rounded-md p-3 text-[#0B2545]">
              <strong>Calendar Slot Impact:</strong> Publishing will set{' '}
              <span className="font-mono font-semibold">{previewSlots.length}</span> active examination session slots across{' '}
              <span className="font-mono font-semibold">{calendarValidation.activeDates.length}</span> active day(s).
            </div>

            {diffsFromPublished.length === 0 ? (
              <p className="text-xs text-[#64748B] border border-[#E2E8F0] rounded-md p-3">
                Publishing staged draft checkpoint with no net field differences from v{policy.version}.
              </p>
            ) : (
              <div className="overflow-x-auto border border-[#E2E8F0] rounded-md max-h-60 overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#E2E8F0] bg-[#F4F6F9] text-[11px] font-semibold uppercase text-[#64748B]">
                      <th className="py-2 px-3">Section</th>
                      <th className="py-2 px-3">Changed Rule</th>
                      <th className="py-2 px-3">Previous</th>
                      <th className="py-2 px-3">Proposed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {diffsFromPublished.map((d) => (
                      <tr key={d.fieldPath} className="bg-white">
                        <td className="py-2 px-3 text-[#64748B]">{d.section}</td>
                        <td className="py-2 px-3 font-semibold text-[#0B2545]">{d.label}</td>
                        <td className="py-2 px-3 font-mono text-[#C0392B]">{d.before}</td>
                        <td className="py-2 px-3 font-mono text-[#2E8B57] font-semibold">
                          {d.after}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="flex items-center justify-end gap-3 pt-2 border-t border-[#E2E8F0]">
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowPublishModal(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="primary"
                loading={publishing}
                onClick={handleConfirmPublish}
              >
                Confirm & Publish v{proposedVersion}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

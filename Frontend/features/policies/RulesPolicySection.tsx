import { Lock, SlidersHorizontal, ShieldAlert } from 'lucide-react';
import { Panel } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import type { MandatoryRulesConfig, OptimizationPreferencesConfig, Policy } from '../../types/domain';

interface RulesPolicySectionProps {
  policy: Policy;
  onChange: (next: Policy) => void;
}

const LOCKED_SYSTEM_MANDATES: Array<{
  key: keyof MandatoryRulesConfig;
  title: string;
  description: string;
}> = [
  {
    key: 'preventDirectStudentClashes',
    title: 'Zero Direct Student Examination Clashes',
    description:
      'Guarantees no active student is ever assigned two examinations in the same session slot.',
  },
  {
    key: 'enforceRoomCapacityCeiling',
    title: 'Strict Room Capacity Ceiling',
    description:
      'Prevents assigned seat allocations from exceeding usable room seating capacity.',
  },
  {
    key: 'enforceAccessibilityAccommodations',
    title: 'Accessibility & Medical Isolation Accommodations',
    description:
      'Enforces ground-floor accessible room assignments and sick-room separation when required.',
  },
  {
    key: 'enforceFacultyEligibility',
    title: 'Verified Faculty Invigilation Eligibility',
    description:
      'Blocks ineligible or inactive faculty designations from invigilation duty rosters.',
  },
];

export function RulesPolicySection({ policy, onChange }: RulesPolicySectionProps) {
  const updateMandatory = (patch: Partial<MandatoryRulesConfig>) => {
    onChange({
      ...policy,
      mandatoryRules: {
        ...policy.mandatoryRules,
        ...patch,
      },
    });
  };

  const updatePreferences = (patch: Partial<OptimizationPreferencesConfig>) => {
    onChange({
      ...policy,
      optimizationPreferences: {
        ...policy.optimizationPreferences,
        ...patch,
      },
    });
  };

  return (
    <div className="space-y-6">
      <div className="border border-[#13315C]/25 bg-[#F4F6F9] rounded-lg p-4 flex items-start gap-3">
        <ShieldAlert className="w-4 h-4 text-[#0B2545] mt-0.5 shrink-0" aria-hidden="true" />
        <div className="text-xs text-[#0B2545] leading-relaxed">
          <p className="font-semibold">
            Strict Separation of Mandatory Constraints vs. Optimization Preferences
          </p>
          <p className="text-[#64748B] mt-0.5">
            Mandatory constraints act as non-negotiable hard guarantees during scheduling and audit validation. Core institutional integrity rules are permanently locked and cannot be silently downgraded into soft preferences.
          </p>
        </div>
      </div>

      <Panel
        title="Mandatory Institutional Constraints (Hard Guarantees)"
        subtitle="Violations block schedule validation or reject infeasible placements"
      >
        <div className="space-y-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#0B2545] mb-3">
              Locked Core Safety & Fairness Mandates (Non-Downgradable)
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {LOCKED_SYSTEM_MANDATES.map((rule) => (
                <div
                  key={rule.key}
                  className="border border-[#0B2545]/20 bg-[#F8FAFC] rounded-md p-3.5 flex items-start justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0B2545]">
                      <Lock className="w-3.5 h-3.5 text-[#0B2545] shrink-0" aria-hidden="true" />
                      <span>{rule.title}</span>
                    </div>
                    <p className="text-[11px] text-[#64748B] mt-1 leading-relaxed">
                      {rule.description}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <input
                      type="checkbox"
                      checked={policy.mandatoryRules[rule.key] === true}
                      disabled
                      aria-label={`${rule.title} (locked mandatory rule)`}
                      className="accent-[#0B2545] cursor-not-allowed"
                    />
                    <span className="block text-[10px] font-mono uppercase text-[#0B2545] mt-1">
                      LOCKED
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="border-t border-[#E2E8F0] pt-5 grid grid-cols-1 md:grid-cols-3 gap-4">
            <Input
              label="Max Exams Per Day Per Student"
              type="number"
              min={1}
              max={2}
              value={policy.maxExamsPerDayPerStudent}
              onChange={(e) => {
                const val = Math.max(1, Math.min(2, Number(e.target.value) || 1));
                onChange({
                  ...policy,
                  maxExamsPerDayPerStudent: val,
                  allowMorningAndAfternoonSameDay:
                    val === 1 ? false : policy.allowMorningAndAfternoonSameDay,
                });
              }}
              helperText="Hard ceiling per calendar day (1 or 2)."
            />
            <Input
              label="Invigilators Per Active Room"
              type="number"
              min={1}
              max={6}
              value={policy.invigilatorsPerRoom}
              onChange={(e) =>
                onChange({
                  ...policy,
                  invigilatorsPerRoom: Number(e.target.value) || 1,
                })
              }
              helperText="Minimum faculty invigilators required per room."
            />
            <Input
              label="Max Consecutive Faculty Duties"
              type="number"
              min={1}
              max={6}
              value={policy.maxConsecutiveDutiesPerFaculty}
              onChange={(e) =>
                onChange({
                  ...policy,
                  maxConsecutiveDutiesPerFaculty: Number(e.target.value) || 1,
                })
              }
              helperText="Hard cap on back-to-back invigilation sessions."
            />
            <Input
              label="Reserved Sick-Room Capacity"
              type="number"
              min={0}
              max={40}
              value={policy.reserveSickRoomCapacity}
              onChange={(e) =>
                onChange({
                  ...policy,
                  reserveSickRoomCapacity: Number(e.target.value) || 0,
                })
              }
              helperText="Minimum isolated seats reserved per slot."
            />

            <label className="flex items-start gap-2.5 border border-[#E2E8F0] rounded-md p-3 text-xs text-[#0B2545] cursor-pointer">
              <input
                type="checkbox"
                checked={policy.allowMorningAndAfternoonSameDay}
                disabled={policy.maxExamsPerDayPerStudent < 2}
                onChange={(e) =>
                  onChange({
                    ...policy,
                    allowMorningAndAfternoonSameDay: e.target.checked,
                  })
                }
                className="mt-0.5 accent-[#0B2545]"
              />
              <span>
                <strong className="block">Allow FN + AN Same-Day Student Exams</strong>
                <span className="text-[#64748B]">
                  {policy.maxExamsPerDayPerStudent < 2
                    ? 'Blocked while Max Exams/Day is set to 1.'
                    : 'Permits morning and afternoon papers for one student on the same day.'}
                </span>
              </span>
            </label>

            <label className="flex items-start gap-2.5 border border-[#E2E8F0] rounded-md p-3 text-xs text-[#0B2545] cursor-pointer">
              <input
                type="checkbox"
                checked={policy.mandatoryRules.requireDedicatedSickRoom}
                onChange={(e) => updateMandatory({ requireDedicatedSickRoom: e.target.checked })}
                className="mt-0.5 accent-[#0B2545]"
              />
              <span>
                <strong className="block">Require Dedicated Sick Room</strong>
                <span className="text-[#64748B]">
                  Isolate medical-isolation candidates away from standard halls.
                </span>
              </span>
            </label>
          </div>

          <div className="border-t border-[#E2E8F0] pt-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#0B2545] mb-3">
              Strictness Escalation Toggles (Promote Operational Rules to Hard Rejections)
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              <label className="flex items-start gap-2.5 border border-[#E2E8F0] rounded-md p-3 text-xs text-[#0B2545] cursor-pointer">
                <input
                  type="checkbox"
                  checked={policy.mandatoryRules.enforceStrictPreparationGap}
                  onChange={(e) =>
                    updateMandatory({ enforceStrictPreparationGap: e.target.checked })
                  }
                  className="mt-0.5 accent-[#0B2545]"
                />
                <span>
                  <strong className="block">Enforce Strict Preparation Gap</strong>
                  <span className="text-[#64748B]">
                    When enabled, the solver will not relax the preparation gap even if courses become unscheduled.
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2.5 border border-[#E2E8F0] rounded-md p-3 text-xs text-[#0B2545] cursor-pointer">
                <input
                  type="checkbox"
                  checked={policy.mandatoryRules.enforceStrictDepartmentMixing}
                  onChange={(e) =>
                    updateMandatory({ enforceStrictDepartmentMixing: e.target.checked })
                  }
                  className="mt-0.5 accent-[#0B2545]"
                />
                <span>
                  <strong className="block">Enforce Strict Department Mixing</strong>
                  <span className="text-[#64748B]">
                    Require multi-department allocation across standard halls whenever cohorts permit.
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2.5 border border-[#E2E8F0] rounded-md p-3 text-xs text-[#0B2545] cursor-pointer">
                <input
                  type="checkbox"
                  checked={policy.mandatoryRules.enforceStrictSeatAdjacency}
                  onChange={(e) =>
                    updateMandatory({ enforceStrictSeatAdjacency: e.target.checked })
                  }
                  className="mt-0.5 accent-[#0B2545]"
                />
                <span>
                  <strong className="block">Enforce Strict Seat Adjacency</strong>
                  <span className="text-[#64748B]">
                    Escalate horizontal same-department seat adjacency checks during audit validation.
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2.5 border border-[#E2E8F0] rounded-md p-3 text-xs text-[#0B2545] cursor-pointer">
                <input
                  type="checkbox"
                  checked={policy.mandatoryRules.enforceFacultyQuotaCaps}
                  onChange={(e) =>
                    updateMandatory({ enforceFacultyQuotaCaps: e.target.checked })
                  }
                  className="mt-0.5 accent-[#0B2545]"
                />
                <span>
                  <strong className="block">Enforce Faculty Duty Quotas</strong>
                  <span className="text-[#64748B]">
                    Cap invigilation assignments strictly by designation quota ceilings.
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2.5 border border-[#E2E8F0] rounded-md p-3 text-xs text-[#0B2545] cursor-pointer">
                <input
                  type="checkbox"
                  checked={policy.mandatoryRules.enforceTaWorkloadFairness}
                  onChange={(e) =>
                    updateMandatory({ enforceTaWorkloadFairness: e.target.checked })
                  }
                  className="mt-0.5 accent-[#0B2545]"
                />
                <span>
                  <strong className="block">Enforce TA Workload Fairness</strong>
                  <span className="text-[#64748B]">
                    Bound TA shift spread by the configured maximum duty workload difference.
                  </span>
                </span>
              </label>
            </div>
          </div>
        </div>
      </Panel>

      <Panel
        title="Optimization Preferences (Weighted Solver Objectives)"
        subtitle="Soft scoring targets used to improve fairness, seating dispersion, and room utilization"
        actions={
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#13315C]">
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Weight Scale 1–10</span>
          </span>
        }
      >
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <Input
              label="Min Preparation Gap Target (Days)"
              type="number"
              min={0}
              max={7}
              value={policy.minPreparationGapDays}
              onChange={(e) =>
                onChange({
                  ...policy,
                  minPreparationGapDays: Number(e.target.value) || 0,
                })
              }
              helperText={
                policy.mandatoryRules.enforceStrictPreparationGap
                  ? 'Currently enforced strictly (hard constraint).'
                  : 'Used as target gap with soft-warning fallback.'
              }
            />
            <Input
              label="Target Room Utilization (%)"
              type="number"
              min={30}
              max={100}
              value={policy.optimizationPreferences.targetRoomUtilizationPercent}
              onChange={(e) =>
                updatePreferences({
                  targetRoomUtilizationPercent: Number(e.target.value) || 85,
                })
              }
              helperText="Preferred hall occupancy balance."
            />

            <label className="flex items-start gap-2.5 border border-[#E2E8F0] rounded-md p-3 text-xs text-[#0B2545] cursor-pointer">
              <input
                type="checkbox"
                checked={policy.enforceDepartmentInterleaving}
                onChange={(e) =>
                  onChange({
                    ...policy,
                    enforceDepartmentInterleaving: e.target.checked,
                  })
                }
                className="mt-0.5 accent-[#0B2545]"
              />
              <span>
                <strong className="block">Department Interleaving</strong>
                <span className="text-[#64748B]">
                  Round-robin alternate departments across consecutive seats.
                </span>
              </span>
            </label>

            <label className="flex items-start gap-2.5 border border-[#E2E8F0] rounded-md p-3 text-xs text-[#0B2545] cursor-pointer">
              <input
                type="checkbox"
                checked={policy.prioritizeGroundFloorForAccessibility}
                onChange={(e) =>
                  onChange({
                    ...policy,
                    prioritizeGroundFloorForAccessibility: e.target.checked,
                  })
                }
                className="mt-0.5 accent-[#0B2545]"
              />
              <span>
                <strong className="block">Ground-Floor Accessibility First</strong>
                <span className="text-[#64748B]">
                  Allocate accessible ground rooms ahead of upper floors.
                </span>
              </span>
            </label>
          </div>

          <div className="border-t border-[#E2E8F0] pt-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <Input
              label="Dept Interleaving Weight (1–10)"
              type="number"
              min={1}
              max={10}
              value={policy.optimizationPreferences.departmentInterleavingWeight}
              onChange={(e) =>
                updatePreferences({
                  departmentInterleavingWeight: Math.max(1, Math.min(10, Number(e.target.value) || 1)),
                })
              }
            />
            <Input
              label="Seat Adjacency Avoidance (1–10)"
              type="number"
              min={1}
              max={10}
              value={policy.optimizationPreferences.seatAdjacencyAvoidanceWeight}
              onChange={(e) =>
                updatePreferences({
                  seatAdjacencyAvoidanceWeight: Math.max(1, Math.min(10, Number(e.target.value) || 1)),
                })
              }
            />
            <Input
              label="Faculty Balance Weight (1–10)"
              type="number"
              min={1}
              max={10}
              value={policy.optimizationPreferences.facultyWorkloadBalanceWeight}
              onChange={(e) =>
                updatePreferences({
                  facultyWorkloadBalanceWeight: Math.max(1, Math.min(10, Number(e.target.value) || 1)),
                })
              }
            />
            <Input
              label="TA Balance Weight (1–10)"
              type="number"
              min={1}
              max={10}
              value={policy.optimizationPreferences.taWorkloadBalanceWeight}
              onChange={(e) =>
                updatePreferences({
                  taWorkloadBalanceWeight: Math.max(1, Math.min(10, Number(e.target.value) || 1)),
                })
              }
            />
          </div>
        </div>
      </Panel>
    </div>
  );
}

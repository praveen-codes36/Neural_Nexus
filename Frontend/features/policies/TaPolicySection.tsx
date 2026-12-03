import { CheckCircle2, AlertTriangle, Users } from 'lucide-react';
import { Panel } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import type {
  ExaminationSlot,
  Policy,
  Room,
  TaPolicyConfig,
  TeachingAssistant,
} from '../../types/domain';
import { calculateTaStaffingRequirement } from '../../utils/policyEngine';

interface TaPolicySectionProps {
  policy: Policy;
  rooms: Room[];
  slots: ExaminationSlot[];
  teachingAssistants: TeachingAssistant[];
  onChange: (next: Policy) => void;
}

export function TaPolicySection({
  policy,
  rooms,
  slots,
  teachingAssistants,
  onChange,
}: TaPolicySectionProps) {
  const { taConfig } = policy;

  const updateTaConfig = (patch: Partial<TaPolicyConfig>) => {
    onChange({
      ...policy,
      taConfig: {
        ...taConfig,
        ...patch,
      },
    });
  };

  const toggleProgram = (program: 'PhD' | 'MTech') => {
    const exists = taConfig.eligiblePrograms.includes(program);
    const next = exists
      ? taConfig.eligiblePrograms.filter((p) => p !== program)
      : [...taConfig.eligiblePrograms, program];
    updateTaConfig({ eligiblePrograms: next });
  };

  const staffing = calculateTaStaffingRequirement({
    rooms,
    slots,
    taConfig,
    taPerRoom: policy.taPerRoom,
    teachingAssistants,
  });

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <Panel
        title="Teaching Assistant Staffing & Fairness Policy"
        subtitle="Configure TA-to-seat ratios, rounding rules, reserves, eligibility, and availability thresholds"
        className="lg:col-span-7"
      >
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="TA-to-Seat Ratio (1 TA per N seats)"
              type="number"
              min={5}
              max={200}
              value={taConfig.seatsPerTa}
              onChange={(e) =>
                updateTaConfig({ seatsPerTa: Number(e.target.value) || 40 })
              }
              helperText="Divides each active hall's usable capacity."
            />
            <Input
              label="Minimum TAs Per Active Room"
              type="number"
              min={0}
              max={4}
              value={policy.taPerRoom}
              onChange={(e) =>
                onChange({
                  ...policy,
                  taPerRoom: Math.max(0, Number(e.target.value) || 0),
                })
              }
              helperText="Per-room baseline floor regardless of seat count."
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="ta-rounding-method"
                className="block text-xs font-semibold text-[#0B2545] tracking-wide mb-1.5"
              >
                Ratio Rounding Method
              </label>
              <select
                id="ta-rounding-method"
                value={taConfig.roundingMethod}
                onChange={(e) =>
                  updateTaConfig({
                    roundingMethod: e.target.value as TaPolicyConfig['roundingMethod'],
                  })
                }
                className="w-full px-3 py-2 text-sm bg-white border border-[#E2E8F0] rounded-md text-[#0B2545] focus:outline-none focus:border-[#13315C]"
              >
                <option value="ceil">Ceiling (Round Up — Safety First)</option>
                <option value="round">Nearest Integer (Standard Round)</option>
                <option value="floor">Floor (Round Down)</option>
              </select>
            </div>

            <Input
              label="Max Duty Workload Difference"
              type="number"
              min={0}
              max={15}
              value={taConfig.maxWorkloadDifference}
              onChange={(e) =>
                updateTaConfig({
                  maxWorkloadDifference: Math.max(0, Number(e.target.value) || 0),
                })
              }
              helperText="Allowed spread between highest and lowest TA shifts."
            />
          </div>

          <div className="border-t border-[#E2E8F0] pt-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="ta-reserve-policy"
                className="block text-xs font-semibold text-[#0B2545] tracking-wide mb-1.5"
              >
                Standby Reserve Policy
              </label>
              <select
                id="ta-reserve-policy"
                value={taConfig.reservePolicy}
                onChange={(e) =>
                  updateTaConfig({
                    reservePolicy: e.target.value as TaPolicyConfig['reservePolicy'],
                  })
                }
                className="w-full px-3 py-2 text-sm bg-white border border-[#E2E8F0] rounded-md text-[#0B2545] focus:outline-none focus:border-[#13315C]"
              >
                <option value="fixed-per-slot">Fixed Reserve TAs Per Slot</option>
                <option value="percentage">Percentage Buffer (%)</option>
                <option value="none">No Reserve Pool</option>
              </select>
            </div>

            <Input
              label={
                taConfig.reservePolicy === 'percentage'
                  ? 'Reserve Buffer (%)'
                  : 'Reserve TAs Per Slot'
              }
              type="number"
              min={0}
              max={50}
              disabled={taConfig.reservePolicy === 'none'}
              value={taConfig.reserveValue}
              onChange={(e) =>
                updateTaConfig({
                  reserveValue: Math.max(0, Number(e.target.value) || 0),
                })
              }
            />
          </div>

          <div className="border-t border-[#E2E8F0] pt-4 space-y-3">
            <p className="text-xs font-semibold text-[#0B2545]">
              Eligibility & Availability Requirements
            </p>
            <div className="flex flex-wrap gap-3">
              {(['PhD', 'MTech'] as const).map((prog) => {
                const active = taConfig.eligiblePrograms.includes(prog);
                return (
                  <label
                    key={prog}
                    className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs border rounded-md cursor-pointer ${
                      active
                        ? 'bg-[#0B2545] text-white border-[#0B2545]'
                        : 'bg-white text-[#0B2545] border-[#E2E8F0]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={active}
                      onChange={() => toggleProgram(prog)}
                      className="sr-only"
                    />
                    <span>{prog} Scholars Eligible</span>
                  </label>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <label className="flex items-start gap-2.5 border border-[#E2E8F0] rounded-md p-3 text-xs text-[#0B2545] cursor-pointer">
                <input
                  type="checkbox"
                  checked={taConfig.requireVerifiedEligibility}
                  onChange={(e) =>
                    updateTaConfig({ requireVerifiedEligibility: e.target.checked })
                  }
                  className="mt-0.5 accent-[#0B2545]"
                />
                <span>
                  <strong className="block">Require Verified Eligibility Flag</strong>
                  <span className="text-[#64748B]">
                    Exclude scholars marked ineligible in TA registry.
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2.5 border border-[#E2E8F0] rounded-md p-3 text-xs text-[#0B2545] cursor-pointer">
                <input
                  type="checkbox"
                  checked={taConfig.requireFullWindowAvailability}
                  onChange={(e) =>
                    updateTaConfig({ requireFullWindowAvailability: e.target.checked })
                  }
                  className="mt-0.5 accent-[#0B2545]"
                />
                <span>
                  <strong className="block">Require Full-Window Availability</strong>
                  <span className="text-[#64748B]">
                    Exclude TAs who have any leave or unavailable dates in window.
                  </span>
                </span>
              </label>
            </div>

            <div className="max-w-xs">
              <Input
                label="Minimum Available Slots Required"
                type="number"
                min={1}
                max={40}
                value={taConfig.minAvailableSlotsRequired}
                onChange={(e) =>
                  updateTaConfig({
                    minAvailableSlotsRequired: Math.max(1, Number(e.target.value) || 1),
                  })
                }
              />
            </div>
          </div>
        </div>
      </Panel>

      <Panel
        title="Live Calculated TA Staffing Requirement"
        subtitle="Computed dynamically from real rooms, active calendar slots, and TA registry"
        className="lg:col-span-5"
        actions={<Users className="w-4 h-4 text-[#13315C]" aria-hidden="true" />}
      >
        <div className="space-y-4">
          <div
            className={`border rounded-md p-3.5 flex items-start gap-2.5 ${
              staffing.isRegistrySufficientForPeakSlot
                ? 'border-[#2E8B57]/40 bg-emerald-50/60'
                : 'border-[#C0392B]/40 bg-red-50/70'
            }`}
          >
            {staffing.isRegistrySufficientForPeakSlot ? (
              <CheckCircle2 className="w-4 h-4 text-[#2E8B57] mt-0.5 shrink-0" aria-hidden="true" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-[#C0392B] mt-0.5 shrink-0" aria-hidden="true" />
            )}
            <div className="text-xs">
              <p className="font-semibold text-[#0B2545]">
                {staffing.isRegistrySufficientForPeakSlot
                  ? 'Eligible TA Pool Meets Peak Slot Staffing Demand'
                  : 'Staffing Shortfall Detected for Peak Concurrent Slot'}
              </p>
              <p className="text-[#64748B] mt-0.5 tabular-nums">
                {staffing.availableEligibleTasCount} eligible TAs available vs.{' '}
                {staffing.totalTasNeededPerSlot} required per full-capacity slot.
              </p>
            </div>
          </div>

          <dl className="divide-y divide-[#E2E8F0] border border-[#E2E8F0] rounded-md text-xs tabular-nums">
            <div className="flex justify-between px-3.5 py-2.5 bg-white">
              <dt className="text-[#64748B]">Active Examination Halls</dt>
              <dd className="font-semibold text-[#0B2545]">
                {staffing.activeRegularRoomsCount} regular + {staffing.activeSickRoomsCount} sick room
              </dd>
            </div>
            <div className="flex justify-between px-3.5 py-2.5 bg-white">
              <dt className="text-[#64748B]">Total Usable Examination Seats</dt>
              <dd className="font-mono font-semibold text-[#0B2545]">
                {staffing.totalUsableSeats} seats
              </dd>
            </div>
            <div className="flex justify-between px-3.5 py-2.5 bg-white">
              <dt className="text-[#64748B]">
                Ratio Requirement (1 : {taConfig.seatsPerTa}, {taConfig.roundingMethod})
              </dt>
              <dd className="font-mono font-semibold text-[#0B2545]">
                {staffing.baseTasPerSlotByRatio} TAs / slot
              </dd>
            </div>
            <div className="flex justify-between px-3.5 py-2.5 bg-white">
              <dt className="text-[#64748B]">Per-Room Floor ({policy.taPerRoom} / room)</dt>
              <dd className="font-mono font-semibold text-[#0B2545]">
                {staffing.perRoomFloorTasPerSlot} TAs / slot
              </dd>
            </div>
            <div className="flex justify-between px-3.5 py-2.5 bg-white">
              <dt className="text-[#64748B]">Operational + Standby Reserve</dt>
              <dd className="font-mono font-semibold text-[#0B2545]">
                {staffing.effectiveOperationalTasPerSlot} + {staffing.reserveTasPerSlot} reserve
              </dd>
            </div>
            <div className="flex justify-between px-3.5 py-3 bg-[#F4F6F9]">
              <dt className="font-semibold text-[#0B2545]">Total TAs Required Per Peak Slot</dt>
              <dd className="font-mono font-bold text-[#0B2545]">
                {staffing.totalTasNeededPerSlot} TAs
              </dd>
            </div>
            <div className="flex justify-between px-3.5 py-2.5 bg-white">
              <dt className="text-[#64748B]">
                Total Shifts Across Window ({staffing.activeSlotCount} slots)
              </dt>
              <dd className="font-mono font-semibold text-[#0B2545]">
                {staffing.totalTaShiftsAcrossWindow} shifts
              </dd>
            </div>
            <div className="flex justify-between px-3.5 py-2.5 bg-white">
              <dt className="text-[#64748B]">Eligible & Available TAs in Registry</dt>
              <dd className="font-mono font-semibold text-[#13315C]">
                {staffing.availableEligibleTasCount} / {teachingAssistants.length} TAs
              </dd>
            </div>
            <div className="flex justify-between px-3.5 py-2.5 bg-white">
              <dt className="text-[#64748B]">Projected Mean Duties / Eligible TA</dt>
              <dd className="font-mono font-semibold text-[#0B2545]">
                {staffing.averageDutiesPerEligibleTa} shifts (max spread ±{staffing.fairnessMaxSpread})
              </dd>
            </div>
          </dl>
        </div>
      </Panel>
    </div>
  );
}

import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { AlertTriangle, CheckCircle2, Scale } from 'lucide-react';
import { Panel } from '../../components/ui/Card';
import type { Policy } from '../../types/domain';
import {
  evaluateWorkloadFairness,
  type FacultyWorkloadSummary,
  type TaWorkloadSummary,
} from '../../utils/dutyRosterLogic';

interface FairnessEqualizerPanelProps {
  facultySummaries: FacultyWorkloadSummary[];
  taSummaries: TaWorkloadSummary[];
  policy: Policy;
  reduceMotion: boolean;
}

export function FairnessEqualizerPanel({
  facultySummaries,
  taSummaries,
  policy,
  reduceMotion,
}: FairnessEqualizerPanelProps) {
  const [cadreView, setCadreView] = useState<'ta' | 'faculty'>('ta');
  const [customThreshold, setCustomThreshold] = useState<number>(
    policy.taConfig.maxWorkloadDifference
  );
  const [showBalancedGuide, setShowBalancedGuide] = useState(true);

  const fairness = useMemo(
    () =>
      evaluateWorkloadFairness({
        facultySummaries,
        taSummaries,
        policy,
        customThreshold,
      }),
    [facultySummaries, taSummaries, policy, customThreshold]
  );

  const activeTas = useMemo(
    () =>
      [...taSummaries]
        .filter((t) => t.ta.available)
        .sort((a, b) => b.dutyCount - a.dutyCount || a.ta.rollCode.localeCompare(b.ta.rollCode)),
    [taSummaries]
  );

  const activeFaculty = useMemo(
    () =>
      [...facultySummaries]
        .filter((f) => f.faculty.available)
        .sort(
          (a, b) =>
            b.totalDuties - a.totalDuties ||
            a.faculty.employeeCode.localeCompare(b.faculty.employeeCode)
        ),
    [facultySummaries]
  );

  const taMean =
    activeTas.length > 0
      ? Number(
          (
            activeTas.reduce((sum, t) => sum + t.dutyCount, 0) / activeTas.length
          ).toFixed(1)
        )
      : 0;

  const facultyMean =
    activeFaculty.length > 0
      ? Number(
          (
            activeFaculty.reduce((sum, f) => sum + f.totalDuties, 0) /
            activeFaculty.length
          ).toFixed(1)
        )
      : 0;

  const taMaxScale = Math.max(
    1,
    ...activeTas.map((t) => Math.max(t.dutyCount, t.maxDuties))
  );
  const facMaxScale = Math.max(
    1,
    ...activeFaculty.map((f) => Math.max(f.totalDuties, f.effectiveQuotaCap))
  );

  const overLimitPersons = useMemo(() => {
    const items: Array<{ code: string; name: string; cadre: string; reason: string }> = [];
    for (const fs of facultySummaries) {
      if (fs.policyViolations.length > 0) {
        items.push({
          code: fs.faculty.employeeCode,
          name: fs.faculty.name,
          cadre: 'Faculty',
          reason: fs.policyViolations.join(' '),
        });
      }
    }
    for (const ts of taSummaries) {
      if (ts.policyViolations.length > 0) {
        items.push({
          code: ts.ta.rollCode,
          name: ts.ta.name,
          cadre: 'TA',
          reason: ts.policyViolations.join(' '),
        });
      }
    }
    return items;
  }, [facultySummaries, taSummaries]);

  return (
    <div className="space-y-4">
      {/* Equalizer Summary Strip */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-4 tabular-nums">
          <p className="text-[11px] font-medium text-[#64748B]">TA Duty Spread (Max − Min)</p>
          <p className="text-xl font-bold font-mono text-[#0B2545] mt-1">
            {fairness.taSpread} ({fairness.taMin}–{fairness.taMax})
          </p>
          <p className="text-[11px] text-[#64748B] mt-0.5">Mean: {taMean} shifts/TA</p>
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-lg p-4 tabular-nums">
          <p className="text-[11px] font-medium text-[#64748B]">Faculty Duty Spread</p>
          <p className="text-xl font-bold font-mono text-[#0B2545] mt-1">
            {fairness.facultySpread} ({fairness.facultyMin}–{fairness.facultyMax})
          </p>
          <p className="text-[11px] text-[#64748B] mt-0.5">
            Mean: {facultyMean} duties/faculty
          </p>
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-lg p-4">
          <label
            htmlFor="ta-fairness-threshold"
            className="block text-[11px] font-medium text-[#64748B]"
          >
            Target Max Difference (±N Shifts)
          </label>
          <div className="flex items-center gap-2 mt-1.5">
            <input
              id="ta-fairness-threshold"
              type="number"
              min={0}
              max={10}
              value={customThreshold}
              onChange={(e) =>
                setCustomThreshold(Math.max(0, Number(e.target.value) || 0))
              }
              className="w-20 px-2.5 py-1 text-sm font-mono font-bold border border-[#E2E8F0] rounded text-[#0B2545]"
            />
            <span className="text-xs text-[#64748B]">
              (Policy default: ±{policy.taConfig.maxWorkloadDifference})
            </span>
          </div>
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-lg p-4">
          <p className="text-[11px] font-medium text-[#64748B]">
            TA Fairness Rule Validation
          </p>
          <div className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold">
            {fairness.taRuleSatisfied ? (
              <span className="inline-flex items-center gap-1.5 text-[#2E8B57]">
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Satisfied (Spread ≤ ±{fairness.configuredTaThreshold})</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-[#C0392B]">
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>
                  Unmet (Spread {fairness.taSpread} &gt; ±{fairness.configuredTaThreshold} or violations)
                </span>
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Equalizer Bars Panel */}
      <Panel
        title="Workload Fairness Equalizer"
        subtitle="Individual workload bars relative to configured quota ceiling and balanced mean"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowBalancedGuide((v) => !v)}
              className={`px-2.5 py-1 text-xs font-medium border rounded cursor-pointer ${
                showBalancedGuide
                  ? 'bg-[#F8FAFC] border-[#0B2545] text-[#0B2545]'
                  : 'bg-white border-[#E2E8F0] text-[#64748B]'
              }`}
            >
              {showBalancedGuide ? 'Hide Mean Target Line' : 'Show Mean Target Line'}
            </button>
            <div className="inline-flex border border-[#E2E8F0] rounded bg-[#F8FAFC] p-0.5">
              <button
                type="button"
                onClick={() => setCadreView('ta')}
                className={`px-3 py-1 text-xs font-medium rounded cursor-pointer ${
                  cadreView === 'ta'
                    ? 'bg-[#0B2545] text-white'
                    : 'text-[#0B2545] hover:bg-slate-200/60'
                }`}
              >
                Teaching Assistants ({activeTas.length})
              </button>
              <button
                type="button"
                onClick={() => setCadreView('faculty')}
                className={`px-3 py-1 text-xs font-medium rounded cursor-pointer ${
                  cadreView === 'faculty'
                    ? 'bg-[#0B2545] text-white'
                    : 'text-[#0B2545] hover:bg-slate-200/60'
                }`}
              >
                Faculty Invigilators ({activeFaculty.length})
              </button>
            </div>
          </div>
        }
      >
        {cadreView === 'ta' ? (
          <div className="space-y-2.5">
            {activeTas.map((item) => {
              const widthPct = Math.round((item.dutyCount / taMaxScale) * 100);
              const meanPct = Math.round((taMean / taMaxScale) * 100);
              const isOver = item.exceedsLimit || item.policyViolations.length > 0;
              return (
                <div
                  key={item.ta.id}
                  className="grid grid-cols-12 items-center gap-3 text-xs"
                >
                  <div className="col-span-4 sm:col-span-3 truncate">
                    <span className="font-mono font-semibold text-[#13315C] mr-1.5">
                      {item.ta.rollCode}
                    </span>
                    <span className="text-[#0B2545] font-medium">{item.ta.name}</span>
                  </div>
                  <div className="col-span-6 sm:col-span-7 relative h-5 bg-[#F1F5F9] rounded overflow-hidden border border-[#E2E8F0]">
                    <motion.div
                      initial={reduceMotion ? false : { width: 0 }}
                      animate={{ width: `${Math.min(100, widthPct)}%` }}
                      transition={reduceMotion ? { duration: 0 } : { duration: 0.35 }}
                      className={`h-full ${isOver ? 'bg-[#C0392B]' : 'bg-[#0F766E]'}`}
                    />
                    {showBalancedGuide && (
                      <div
                        className="absolute top-0 bottom-0 w-0.5 bg-[#0B2545]/70"
                        style={{ left: `${Math.min(99, meanPct)}%` }}
                        title={`Balanced mean target: ${taMean}`}
                      />
                    )}
                  </div>
                  <div className="col-span-2 text-right font-mono tabular-nums">
                    <span
                      className={`font-semibold ${
                        isOver ? 'text-[#C0392B]' : 'text-[#0B2545]'
                      }`}
                    >
                      {item.dutyCount}
                    </span>
                    <span className="text-[#64748B]"> / {item.maxDuties}</span>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
            {activeFaculty.map((item) => {
              const widthPct = Math.round((item.totalDuties / facMaxScale) * 100);
              const meanPct = Math.round((facultyMean / facMaxScale) * 100);
              const isOver = item.exceedsQuota || item.policyViolations.length > 0;
              return (
                <div
                  key={item.faculty.id}
                  className="grid grid-cols-12 items-center gap-3 text-xs"
                >
                  <div className="col-span-4 sm:col-span-3 truncate">
                    <span className="font-mono font-semibold text-[#13315C] mr-1.5">
                      {item.faculty.employeeCode}
                    </span>
                    <span className="text-[#0B2545] font-medium">{item.faculty.name}</span>
                  </div>
                  <div className="col-span-6 sm:col-span-7 relative h-5 bg-[#F1F5F9] rounded overflow-hidden border border-[#E2E8F0]">
                    <motion.div
                      initial={reduceMotion ? false : { width: 0 }}
                      animate={{ width: `${Math.min(100, widthPct)}%` }}
                      transition={reduceMotion ? { duration: 0 } : { duration: 0.35 }}
                      className={`h-full ${isOver ? 'bg-[#C0392B]' : 'bg-[#13315C]'}`}
                    />
                    {showBalancedGuide && (
                      <div
                        className="absolute top-0 bottom-0 w-0.5 bg-[#F28C28]"
                        style={{ left: `${Math.min(99, meanPct)}%` }}
                        title={`Balanced mean target: ${facultyMean}`}
                      />
                    )}
                  </div>
                  <div className="col-span-2 text-right font-mono tabular-nums">
                    <span
                      className={`font-semibold ${
                        isOver ? 'text-[#C0392B]' : 'text-[#0B2545]'
                      }`}
                    >
                      {item.totalDuties}
                    </span>
                    <span className="text-[#64748B]"> / {item.effectiveQuotaCap}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Panel>

      {/* Individuals Exceeding Configured Limits or Policy Flags */}
      <Panel
        title="Policy Limit & Conflict Exceptions"
        subtitle="Personnel exceeding designation quotas, shift limits, or scheduled on unavailable dates"
      >
        {overLimitPersons.length === 0 ? (
          <div className="flex items-center gap-2 text-xs text-[#2E8B57] font-medium">
            <Scale className="w-4 h-4" aria-hidden="true" />
            <span>
              All assigned faculty and teaching assistants are within configured duty caps and availability windows.
            </span>
          </div>
        ) : (
          <div className="space-y-2">
            {overLimitPersons.map((p) => (
              <div
                key={`${p.cadre}-${p.code}`}
                className="flex flex-wrap items-center justify-between gap-2 p-2.5 bg-red-50/50 border border-red-200 rounded text-xs"
              >
                <div>
                  <span className="font-mono font-semibold text-[#C0392B] mr-2">
                    [{p.cadre}] {p.code}
                  </span>
                  <span className="font-medium text-[#0B2545]">{p.name}</span>
                </div>
                <p className="text-[#C0392B]">{p.reason}</p>
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}

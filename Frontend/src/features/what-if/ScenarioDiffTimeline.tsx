import { useMemo, useState } from 'react';
import { ArrowRight, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { motion } from 'motion/react';
import { useUiStore } from '../../store/useUiStore';
import type { ScenarioEntityChange, ScenarioRepairResponse } from '../../utils/whatIfResilienceLogic';

interface ScenarioDiffTimelineProps {
  result: ScenarioRepairResponse;
}

const CHANGE_COLORS: Record<
  ScenarioEntityChange['changeKind'],
  { text: string; bg: string; label: string }
> = {
  reassigned: { text: '#13315C', bg: '#EFF6FF', label: 'REASSIGNED' },
  added: { text: '#166534', bg: '#F0FDF4', label: 'ADDED' },
  removed: { text: '#9A3412', bg: '#FFF7ED', label: 'REMOVED' },
  unscheduled: { text: '#991B1B', bg: '#FEF2F2', label: 'UNSCHEDULED' },
};

export function ScenarioDiffTimeline({ result }: ScenarioDiffTimelineProps) {
  const reduceMotion = useUiStore((s) => s.reduceMotion);
  const [filterType, setFilterType] = useState<'all' | ScenarioEntityChange['entityType']>('all');

  const countsByType = useMemo(() => {
    const counts: Record<string, number> = {
      all: result.entityChanges.length,
      'course-slot': 0,
      'room-allocation': 0,
      'faculty-duty': 0,
      'ta-duty': 0,
      unscheduled: 0,
    };
    for (const chg of result.entityChanges) {
      counts[chg.entityType] = (counts[chg.entityType] ?? 0) + 1;
    }
    return counts;
  }, [result.entityChanges]);

  const visibleChanges = useMemo(
    () =>
      filterType === 'all'
        ? result.entityChanges
        : result.entityChanges.filter((c) => c.entityType === filterType),
    [result.entityChanges, filterType]
  );

  return (
    <div className="space-y-4">
      {/* Repair Status Banner */}
      <div
        className={`p-4 rounded-lg border flex items-start gap-3 text-xs ${
          result.repairStatus === 'REPAIRED_VALID'
            ? 'border-[#2E8B57]/30 bg-[#F0FDF4]/60 text-[#166534]'
            : result.repairStatus === 'PARTIAL_OR_WARNINGS'
              ? 'border-[#F28C28]/40 bg-[#FFF7ED] text-[#9A3412]'
              : 'border-[#C0392B]/30 bg-[#FEF2F2] text-[#991B1B]'
        }`}
      >
        {result.repairStatus === 'REPAIRED_VALID' ? (
          <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5 text-[#2E8B57]" aria-hidden="true" />
        ) : (
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
        )}
        <div>
          <p className="font-mono font-bold text-xs uppercase tracking-wider">
            Repair Status: {result.repairStatus} · Scenario {result.scenarioId}
          </p>
          <p className="text-sm font-medium text-[#0B2545] mt-1">{result.repairSummary}</p>
        </div>
      </div>

      {result.remainingShortages.length > 0 && (
        <div className="border border-[#C0392B]/30 bg-white rounded-lg p-4 space-y-1.5 text-xs">
          <p className="font-semibold text-[#991B1B]">Remaining Unresolved Shortages</p>
          <ul className="space-y-1 text-[#0B2545]">
            {result.remainingShortages.map((s) => (
              <li key={s}>• {s}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {(
          [
            { key: 'all', label: 'All Changes' },
            { key: 'course-slot', label: 'Course Slots' },
            { key: 'room-allocation', label: 'Room Swaps' },
            { key: 'faculty-duty', label: 'Faculty Duties' },
            { key: 'ta-duty', label: 'TA Shifts' },
            { key: 'unscheduled', label: 'Unscheduled' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setFilterType(tab.key)}
            className={`px-3 py-1.5 rounded-md border font-medium cursor-pointer tabular-nums ${
              filterType === tab.key
                ? 'bg-[#0B2545] text-white border-[#0B2545]'
                : 'bg-white text-[#0B2545] border-[#E2E8F0] hover:bg-[#F8FAFC]'
            }`}
          >
            {tab.label} ({countsByType[tab.key] ?? 0})
          </button>
        ))}
      </div>

      {/* Resource-Diff Timeline */}
      {visibleChanges.length === 0 ? (
        <p className="text-xs text-[#64748B] py-4">
          No resource assignment changes recorded for this filter.
        </p>
      ) : (
        <div className="border border-[#E2E8F0] rounded-lg divide-y divide-[#E2E8F0] bg-white max-h-[380px] overflow-y-auto">
          {visibleChanges.slice(0, 60).map((item, idx) => {
            const style = CHANGE_COLORS[item.changeKind];
            const rowContent = (
              <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2.5">
                    <span
                      className="font-mono font-bold text-[10px] tracking-wider"
                      style={{ color: style.text }}
                    >
                      {style.label}
                    </span>
                    <span className="font-mono font-semibold text-[#0B2545]">
                      {item.subjectCode}
                    </span>
                    <span className="text-[11px] text-[#64748B] capitalize">
                      ({item.entityType.replace('-', ' ')})
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 mt-1 text-[#64748B]">
                    <span className="line-through">{item.beforeValue}</span>
                    <ArrowRight className="w-3.5 h-3.5 text-[#13315C] shrink-0" aria-hidden="true" />
                    <span className="font-medium text-[#0B2545]">{item.afterValue}</span>
                  </div>
                </div>
              </div>
            );

            if (reduceMotion) {
              return <div key={item.id}>{rowContent}</div>;
            }
            return (
              <motion.div
                key={item.id}
                initial={{ opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.18, delay: Math.min(idx * 0.015, 0.25) }}
              >
                {rowContent}
              </motion.div>
            );
          })}
          {visibleChanges.length > 60 && (
            <div className="px-4 py-2 text-[11px] text-[#64748B] bg-[#F8FAFC]">
              Showing first 60 of {visibleChanges.length} diffs.
            </div>
          )}
        </div>
      )}
    </div>
  );
}

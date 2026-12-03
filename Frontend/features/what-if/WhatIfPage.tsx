import { useMemo, useState } from 'react';
import { AlertCircle, FlaskConical, History, Play, Wrench } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Panel } from '../../components/ui/Card';
import { scenarioService } from '../../services/domainServices';
import { useAuthStore } from '../../store/useAuthStore';
import { useExaminationStore } from '../../store/useExaminationStore';
import { useInstitutionalStore } from '../../store/useInstitutionalStore';
import { useResourceStore } from '../../store/useResourceStore';
import { useSchedulingStore } from '../../store/useSchedulingStore';
import { useUiStore } from '../../store/useUiStore';
import {
  analyzeScenarioImpact,
  type ScenarioDisruptionConfig,
  type ScenarioDisruptionType,
  type ScenarioRepairResponse,
} from '../../utils/whatIfResilienceLogic';
import { ScenarioDiffTimeline } from './ScenarioDiffTimeline';

export function WhatIfPage() {
  const dataMode = useAuthStore((s) => s.dataMode);
  const departments = useInstitutionalStore((s) => s.departments);
  const { examination, slots, policy } = useExaminationStore();
  const { students, courses, registrations, rooms, seats, faculty, teachingAssistants } =
    useResourceStore();
  const {
    timetable,
    roomAllocations,
    seatAllocations,
    facultyAssignments,
    taAssignments,
    validationReport,
    pastRuns,
  } = useSchedulingStore();
  const pushToast = useUiStore((s) => s.pushToast);

  const [disruptionType, setDisruptionType] =
    useState<ScenarioDisruptionType>('room-unavailable');
  const [targetId, setTargetId] = useState<string>(rooms[0]?.id ?? '');
  const [newRoomCapacity, setNewRoomCapacity] = useState<number>(30);
  const [simGapDays, setSimGapDays] = useState<number>(policy.minPreparationGapDays);
  const [simInterleave, setSimInterleave] = useState<boolean>(policy.enforceDepartmentInterleaving);

  const [repairResult, setRepairResult] = useState<ScenarioRepairResponse | null>(null);
  const [scenarioHistory, setScenarioHistory] = useState<ScenarioRepairResponse[]>([]);
  const [compareScenarioId, setCompareScenarioId] = useState<string>('');
  const [repairing, setRepairing] = useState(false);
  const [repairError, setRepairError] = useState<string | null>(null);

  const targetOptions = useMemo(() => {
    if (disruptionType === 'room-unavailable' || disruptionType === 'room-capacity-change') {
      return rooms.map((r) => ({
        id: r.id,
        label: `${r.code} — ${r.name} (${r.capacity} seats, Floor ${r.floor})`,
        shortLabel: r.code,
      }));
    }
    if (disruptionType === 'faculty-unavailable') {
      return faculty.map((f) => ({
        id: f.id,
        label: `${f.employeeCode} · ${f.name} (${f.designation})`,
        shortLabel: f.name,
      }));
    }
    if (disruptionType === 'ta-unavailable') {
      return teachingAssistants.map((t) => ({
        id: t.id,
        label: `${t.rollCode} · ${t.name} (${t.program})`,
        shortLabel: t.name,
      }));
    }
    return slots.map((s) => ({
      id: s.id,
      label: `${s.label} (${s.startTime}–${s.endTime})`,
      shortLabel: s.label,
    }));
  }, [disruptionType, rooms, faculty, teachingAssistants, slots]);

  const activeTarget = useMemo(() => {
    const match = targetOptions.find((o) => o.id === targetId);
    return match ?? targetOptions[0] ?? { id: '', label: 'None', shortLabel: 'None' };
  }, [targetOptions, targetId]);

  const handleTypeChange = (nextType: ScenarioDisruptionType) => {
    setDisruptionType(nextType);
    if (nextType === 'room-unavailable' || nextType === 'room-capacity-change') {
      setTargetId(rooms[0]?.id ?? '');
    } else if (nextType === 'faculty-unavailable') {
      setTargetId(faculty[0]?.id ?? '');
    } else if (nextType === 'ta-unavailable') {
      setTargetId(teachingAssistants[0]?.id ?? '');
    } else {
      setTargetId(slots[0]?.id ?? '');
    }
  };

  const currentDisruption: ScenarioDisruptionConfig = useMemo(
    () => ({
      type: disruptionType,
      targetId: activeTarget.id,
      targetLabel: activeTarget.shortLabel,
      newRoomCapacity: disruptionType === 'room-capacity-change' ? newRoomCapacity : undefined,
      simMinGapDays: simGapDays,
      simEnforceInterleaving: simInterleave,
    }),
    [disruptionType, activeTarget, newRoomCapacity, simGapDays, simInterleave]
  );

  const localContext = useMemo(
    () => ({
      examinationId: examination.id,
      originalGenerationId: pastRuns[0]?.id ?? 'baseline-active',
      students,
      courses,
      departments,
      registrations,
      rooms,
      seats,
      slots,
      faculty,
      teachingAssistants,
      policy,
      baselineTimetable: timetable,
      baselineRoomAllocations: roomAllocations,
      baselineSeatAllocations: seatAllocations,
      baselineFacultyAssignments: facultyAssignments,
      baselineTaAssignments: taAssignments,
      baselineValidationReport: validationReport,
    }),
    [
      examination.id,
      pastRuns,
      students,
      courses,
      departments,
      registrations,
      rooms,
      seats,
      slots,
      faculty,
      teachingAssistants,
      policy,
      timetable,
      roomAllocations,
      seatAllocations,
      facultyAssignments,
      taAssignments,
      validationReport,
    ]
  );

  const impactSummary = useMemo(
    () => analyzeScenarioImpact(currentDisruption, localContext),
    [currentDisruption, localContext]
  );

  const handleRunRepair = async () => {
    setRepairing(true);
    setRepairError(null);
    const controller = new AbortController();
    try {
      const response = await scenarioService.repairScenario(
        {
          examinationId: examination.id,
          disruption: currentDisruption,
          mode: dataMode,
          localContext,
        },
        controller.signal
      );
      setRepairResult(response);
      setScenarioHistory((prev) => [response, ...prev].slice(0, 15));
      if (!compareScenarioId && scenarioHistory.length > 0) {
        setCompareScenarioId(scenarioHistory[0].scenarioId);
      }
      pushToast({
        title: `Scenario repair finished (${response.repairStatus})`,
        description: `${response.entityChanges.length} assignment change(s) computed without altering baseline.`,
        variant:
          response.repairStatus === 'REPAIRED_VALID'
            ? 'success'
            : response.repairStatus === 'PARTIAL_OR_WARNINGS'
              ? 'warning'
              : 'error',
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Backend scenario repair endpoint failed or unreachable.';
      setRepairError(msg);
      pushToast({
        title: 'Scenario repair failed',
        description: msg,
        variant: 'error',
      });
    } finally {
      setRepairing(false);
    }
  };

  const comparedScenario = useMemo(
    () => scenarioHistory.find((s) => s.scenarioId === compareScenarioId) ?? null,
    [scenarioHistory, compareScenarioId]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <FlaskConical className="w-6 h-6 text-[#13315C] mt-1 shrink-0" aria-hidden="true" />
          <div>
            <h1 className="text-2xl font-display font-bold text-[#0B2545]">
              What-If Resilience &amp; Repair Simulator
            </h1>
            <p className="text-xs text-[#64748B] mt-1">
              Simulate faculty/TA unavailability, room closures, capacity drops, or session cancellations in isolation without mutating the active baseline schedule.
            </p>
          </div>
        </div>
        <Button
          type="button"
          variant="primary"
          size="sm"
          loading={repairing}
          onClick={handleRunRepair}
        >
          <Wrench className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Run Isolated Repair Workflow</span>
        </Button>
      </div>

      {repairError && (
        <div
          role="alert"
          className="p-4 rounded-lg border border-[#C0392B]/30 bg-[#FEF2F2] text-xs text-[#991B1B] flex items-start gap-2.5"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <p className="font-semibold">Scenario Repair Service Error</p>
            <p className="mt-0.5">{repairError}</p>
          </div>
        </div>
      )}

      {/* Scenario Workspace Controls */}
      <Panel
        title="1. Scenario Disruption Workspace"
        subtitle="Configure hypothetical resource disruption; live baseline stores remain locked"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 items-end">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="disruption-type" className="text-xs font-semibold text-[#0B2545]">
              Disruption Type
            </label>
            <select
              id="disruption-type"
              value={disruptionType}
              onChange={(e) => handleTypeChange(e.target.value as ScenarioDisruptionType)}
              className="px-3 py-2 text-xs bg-white border border-[#E2E8F0] rounded-md text-[#0B2545]"
            >
              <option value="room-unavailable">Classroom Unavailable / Closure</option>
              <option value="room-capacity-change">Classroom Capacity Change</option>
              <option value="faculty-unavailable">Faculty Member Unavailable</option>
              <option value="ta-unavailable">Teaching Assistant Unavailable</option>
              <option value="session-unavailable">Examination Session Cancelled</option>
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="disruption-target" className="text-xs font-semibold text-[#0B2545]">
              Target Resource
            </label>
            <select
              id="disruption-target"
              value={activeTarget.id}
              onChange={(e) => setTargetId(e.target.value)}
              className="px-3 py-2 text-xs bg-white border border-[#E2E8F0] rounded-md text-[#0B2545]"
            >
              {targetOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {disruptionType === 'room-capacity-change' ? (
            <div className="flex flex-col gap-1.5">
              <label htmlFor="sim-room-cap" className="text-xs font-semibold text-[#0B2545]">
                Simulated Usable Seats
              </label>
              <input
                id="sim-room-cap"
                type="number"
                min={0}
                max={200}
                value={newRoomCapacity}
                onChange={(e) => setNewRoomCapacity(Number(e.target.value))}
                className="px-3 py-2 text-xs bg-white border border-[#E2E8F0] rounded-md font-mono"
              />
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              <label htmlFor="sim-gap" className="text-xs font-semibold text-[#0B2545]">
                Simulated Min Prep Gap (Days)
              </label>
              <input
                id="sim-gap"
                type="number"
                min={0}
                max={4}
                value={simGapDays}
                onChange={(e) => setSimGapDays(Number(e.target.value))}
                className="px-3 py-2 text-xs bg-white border border-[#E2E8F0] rounded-md font-mono"
              />
            </div>
          )}

          <label className="flex items-center gap-2.5 text-xs font-medium text-[#0B2545] pb-2 cursor-pointer">
            <input
              type="checkbox"
              checked={simInterleave}
              onChange={(e) => setSimInterleave(e.target.checked)}
              className="accent-[#0B2545]"
            />
            <span>Enforce Dept Interleaving</span>
          </label>
        </div>
      </Panel>

      {/* Pre-Repair Impact Analysis */}
      <Panel
        title="2. Pre-Repair Impact Analysis"
        subtitle={impactSummary.disruptionSummary}
      >
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 text-xs tabular-nums">
          <div className="p-3 bg-[#F8FAFC] border border-[#E2E8F0] rounded-md">
            <span className="text-[#64748B] block">Impacted Courses</span>
            <span className="font-mono text-lg font-bold text-[#0B2545]">
              {impactSummary.affectedCoursesCount}
            </span>
          </div>
          <div className="p-3 bg-[#F8FAFC] border border-[#E2E8F0] rounded-md">
            <span className="text-[#64748B] block">Impacted Students</span>
            <span className="font-mono text-lg font-bold text-[#0B2545]">
              {impactSummary.affectedStudentsCount}
            </span>
          </div>
          <div className="p-3 bg-[#F8FAFC] border border-[#E2E8F0] rounded-md">
            <span className="text-[#64748B] block">Impacted Rooms</span>
            <span className="font-mono text-lg font-bold text-[#0B2545]">
              {impactSummary.affectedRoomsCount}
            </span>
          </div>
          <div className="p-3 bg-[#F8FAFC] border border-[#E2E8F0] rounded-md">
            <span className="text-[#64748B] block">Impacted Faculty</span>
            <span className="font-mono text-lg font-bold text-[#0B2545]">
              {impactSummary.affectedFacultyCount}
            </span>
          </div>
          <div className="p-3 bg-[#F8FAFC] border border-[#E2E8F0] rounded-md">
            <span className="text-[#64748B] block">Impacted TAs</span>
            <span className="font-mono text-lg font-bold text-[#0B2545]">
              {impactSummary.affectedTasCount}
            </span>
          </div>
          <div className="p-3 bg-[#F8FAFC] border border-[#E2E8F0] rounded-md">
            <span className="text-[#64748B] block">Constraints Affected</span>
            <span className="font-mono text-lg font-bold text-[#13315C]">
              {impactSummary.impactedConstraints.length}
            </span>
          </div>
        </div>

        <div className="mt-4 pt-3 border-t border-[#E2E8F0] grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div>
            <p className="font-semibold text-[#0B2545]">Impacted Constraints</p>
            <p className="text-[#64748B] mt-1">
              {impactSummary.impactedConstraints.join(' · ') || 'None'}
            </p>
          </div>
          <div>
            <p className="font-semibold text-[#0B2545]">Sample Affected Entities</p>
            <p className="font-mono text-[#64748B] mt-1 truncate">
              {[
                ...impactSummary.affectedCourseCodes.slice(0, 5),
                ...impactSummary.affectedRoomCodes,
                ...impactSummary.affectedFacultyNames.slice(0, 3),
                ...impactSummary.affectedTaNames.slice(0, 3),
              ].join(', ') || 'No baseline entities affected'}
            </p>
          </div>
        </div>
      </Panel>

      {/* Before / After Comparison & Repair Timeline */}
      {!repairResult ? (
        <Panel
          title="3. Repair Output & Before/After Comparison"
          subtitle="Execute the isolated repair workflow to inspect resource swaps and validation status"
        >
          <div className="flex flex-wrap items-center justify-between gap-4 py-3">
            <p className="text-xs text-[#64748B]">
              No repair executed for the selected disruption yet.
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              loading={repairing}
              onClick={handleRunRepair}
            >
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Execute Repair Simulation</span>
            </Button>
          </div>
        </Panel>
      ) : (
        <>
          <Panel
            title="3. Before vs. After Resilience Comparison"
            subtitle={`Baseline (${repairResult.originalGenerationId}) compared against isolated scenario (${repairResult.scenarioId})`}
          >
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse tabular-nums">
                <thead>
                  <tr className="border-b border-[#E2E8F0] text-[#64748B]">
                    <th className="py-2 pr-4 font-semibold">Metric</th>
                    <th className="py-2 pr-4 font-semibold text-right">Baseline Schedule</th>
                    <th className="py-2 pr-4 font-semibold text-right">Repaired Scenario</th>
                    {comparedScenario && (
                      <th className="py-2 font-semibold text-right">
                        Compare ({comparedScenario.disruption.targetLabel})
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {[
                    {
                      label: 'Scheduled Courses',
                      b: repairResult.beforeMetrics.scheduledCourses,
                      a: repairResult.afterMetrics.scheduledCourses,
                      c: comparedScenario?.afterMetrics.scheduledCourses,
                    },
                    {
                      label: 'Unscheduled Courses',
                      b: repairResult.beforeMetrics.unscheduledCourses,
                      a: repairResult.afterMetrics.unscheduledCourses,
                      c: comparedScenario?.afterMetrics.unscheduledCourses,
                    },
                    {
                      label: 'Active Rooms Used',
                      b: repairResult.beforeMetrics.roomsUsed,
                      a: repairResult.afterMetrics.roomsUsed,
                      c: comparedScenario?.afterMetrics.roomsUsed,
                    },
                    {
                      label: 'Faculty Invigilation Duties',
                      b: repairResult.beforeMetrics.facultyDuties,
                      a: repairResult.afterMetrics.facultyDuties,
                      c: comparedScenario?.afterMetrics.facultyDuties,
                    },
                    {
                      label: 'TA Support Shifts',
                      b: repairResult.beforeMetrics.taDuties,
                      a: repairResult.afterMetrics.taDuties,
                      c: comparedScenario?.afterMetrics.taDuties,
                    },
                    {
                      label: 'Hard Violations',
                      b: repairResult.beforeMetrics.hardViolations,
                      a: repairResult.afterMetrics.hardViolations,
                      c: comparedScenario?.afterMetrics.hardViolations,
                    },
                    {
                      label: 'Soft Warnings',
                      b: repairResult.beforeMetrics.softWarnings,
                      a: repairResult.afterMetrics.softWarnings,
                      c: comparedScenario?.afterMetrics.softWarnings,
                    },
                    {
                      label: 'Validation Verdict',
                      b: repairResult.beforeMetrics.validationStatus,
                      a: repairResult.afterMetrics.validationStatus,
                      c: comparedScenario?.afterMetrics.validationStatus,
                    },
                  ].map((row) => (
                    <tr key={row.label}>
                      <td className="py-2.5 pr-4 font-medium text-[#0B2545]">{row.label}</td>
                      <td className="py-2.5 pr-4 text-right font-mono text-[#64748B]">{row.b}</td>
                      <td className="py-2.5 pr-4 text-right font-mono font-semibold text-[#0B2545]">
                        {row.a}
                      </td>
                      {comparedScenario && (
                        <td className="py-2.5 text-right font-mono text-[#13315C]">
                          {row.c ?? '-'}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>

          <Panel
            title="4. Change Visualization & Resource-Diff Timeline"
            subtitle="Detailed before/after reassignment log across timetable slots, rooms, faculty, and TAs"
          >
            <ScenarioDiffTimeline result={repairResult} />
          </Panel>
        </>
      )}

      {/* Scenario History & Side-by-Side Comparison */}
      <Panel
        title="5. Scenario History & Side-by-Side Comparison"
        subtitle="Audit trail of simulated resilience runs with original generation tracking"
        actions={
          scenarioHistory.length > 1 ? (
            <select
              aria-label="Compare with previous scenario"
              value={compareScenarioId}
              onChange={(e) => setCompareScenarioId(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-white border border-[#E2E8F0] rounded-md text-[#0B2545]"
            >
              <option value="">No comparison selected</option>
              {scenarioHistory
                .filter((s) => s.scenarioId !== repairResult?.scenarioId)
                .map((s) => (
                  <option key={s.scenarioId} value={s.scenarioId}>
                    Compare: {s.disruption.type} ({s.disruption.targetLabel})
                  </option>
                ))}
            </select>
          ) : undefined
        }
      >
        {scenarioHistory.length === 0 ? (
          <div className="flex items-center gap-2 text-xs text-[#64748B] py-2">
            <History className="w-4 h-4" aria-hidden="true" />
            <span>No scenarios saved yet in this session.</span>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse tabular-nums">
              <thead>
                <tr className="border-b border-[#E2E8F0] text-[#64748B]">
                  <th className="py-2 pr-3 font-semibold">Scenario ID</th>
                  <th className="py-2 pr-3 font-semibold">Baseline Gen</th>
                  <th className="py-2 pr-3 font-semibold">Disruption</th>
                  <th className="py-2 pr-3 font-semibold">Repair Status</th>
                  <th className="py-2 pr-3 font-semibold text-right">Diffs</th>
                  <th className="py-2 pr-3 font-semibold">Timestamp</th>
                  <th className="py-2 font-semibold text-right">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {scenarioHistory.map((item) => (
                  <tr key={item.scenarioId}>
                    <td className="py-2.5 pr-3 font-mono text-[#13315C]">{item.scenarioId}</td>
                    <td className="py-2.5 pr-3 font-mono text-[#64748B]">
                      {item.originalGenerationId}
                    </td>
                    <td className="py-2.5 pr-3 text-[#0B2545]">
                      {item.disruption.type}: <strong>{item.disruption.targetLabel}</strong>
                    </td>
                    <td className="py-2.5 pr-3 font-mono font-semibold text-[#0B2545]">
                      {item.repairStatus}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono">{item.entityChanges.length}</td>
                    <td className="py-2.5 pr-3 font-mono text-[#64748B]">
                      {new Date(item.executedAt).toLocaleTimeString()}
                    </td>
                    <td className="py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => setRepairResult(item)}
                        className="font-semibold text-[#13315C] hover:underline cursor-pointer"
                      >
                        Load
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}

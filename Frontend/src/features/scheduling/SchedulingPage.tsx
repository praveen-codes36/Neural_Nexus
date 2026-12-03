import { useMemo, useState } from 'react';
import { History, Info, Play, RefreshCw, Square } from 'lucide-react';
import { ErrorBanner } from '../../components/feedback/States';
import { Button } from '../../components/ui/Button';
import { Panel } from '../../components/ui/Card';
import { createSolverAdapter } from '../../services/solverAdapter';
import { useActivityStore } from '../../store/useActivityStore';
import { useAuthStore } from '../../store/useAuthStore';
import { useExaminationStore } from '../../store/useExaminationStore';
import { useInstitutionalStore } from '../../store/useInstitutionalStore';
import { useResourceStore } from '../../store/useResourceStore';
import { useSchedulingStore } from '../../store/useSchedulingStore';
import { useUiStore } from '../../store/useUiStore';
import { evaluatePreGenerationChecklist } from '../../utils/schedulingWorkspaceLogic';
import { InfeasibilityPanel } from './InfeasibilityPanel';
import { PreGenerationChecklistPanel } from './PreGenerationChecklistPanel';
import { SchedulingResultPanel } from './SchedulingResultPanel';
import { SolverTopologyVisualizer } from './SolverTopologyVisualizer';

export function SchedulingPage() {
  const dataMode = useAuthStore((s) => s.dataMode);
  const setDataMode = useAuthStore((s) => s.setDataMode);
  const apiBaseUrl = useAuthStore((s) => s.apiBaseUrl);
  const user = useAuthStore((s) => s.user);

  const departments = useInstitutionalStore((s) => s.departments);
  const semesters = useInstitutionalStore((s) => s.semesters);
  const { examination, slots, policy } = useExaminationStore();
  const {
    students,
    courses,
    registrations,
    rooms,
    seats,
    faculty,
    teachingAssistants,
  } = useResourceStore();
  const {
    generationJob,
    solverStatus,
    selectedDepartmentIds,
    timetable,
    roomAllocations,
    facultyAssignments,
    taAssignments,
    validationReport,
    pastRuns,
    lastError,
    setSelectedDepartmentIds,
    startSolverGeneration,
    cancelSolverGeneration,
    clearSchedule,
  } = useSchedulingStore();
  const { pushToast, addNotification } = useUiStore();
  const { recordActivity, ensureBaselineCaptured } = useActivityStore();

  const [showPreviousRuns, setShowPreviousRuns] = useState(true);

  const checklist = useMemo(
    () =>
      evaluatePreGenerationChecklist({
        students,
        courses,
        registrations,
        rooms,
        faculty,
        teachingAssistants,
        slots,
        policy,
        departments,
        selectedDepartmentIds,
      }),
    [
      students,
      courses,
      registrations,
      rooms,
      faculty,
      teachingAssistants,
      slots,
      policy,
      departments,
      selectedDepartmentIds,
    ]
  );

  const isRunning =
    generationJob.status === 'running' ||
    solverStatus?.state === 'QUEUED' ||
    solverStatus?.state === 'VALIDATING' ||
    solverStatus?.state === 'RUNNING' ||
    solverStatus?.state === 'VALIDATING_RESULT';

  const activeScheduleUsesOlderPolicy =
    Boolean(timetable?.policyVersion) && timetable?.policyVersion !== policy.version;

  const toggleDepartmentScope = (deptId: string) => {
    const exists = selectedDepartmentIds.includes(deptId);
    const next = exists
      ? selectedDepartmentIds.filter((id) => id !== deptId)
      : [...selectedDepartmentIds, deptId];
    setSelectedDepartmentIds(next);
  };

  const handleStartGeneration = async () => {
    if (!checklist.canGenerate || isRunning) return;

    ensureBaselineCaptured({
      studentCount: students.length,
      courseCount: courses.length,
      roomCount: rooms.length,
      availableFacultyCount: faculty.filter((f) => f.available).length,
    });

    const adapter = createSolverAdapter({
      mode: dataMode,
      baseUrl: apiBaseUrl,
      getLocalDataset: () => ({
        students,
        courses,
        registrations,
        rooms,
        seats,
        slots,
        faculty,
        teachingAssistants,
        policy,
      }),
    });

    await startSolverGeneration({
      adapter,
      request: {
        examinationId: examination.id,
        semesterId: Number.isSafeInteger(Number(semesters.find((item) => item.isActive)?.id))
          ? Number(semesters.find((item) => item.isActive)?.id)
          : undefined,
        selectedDepartmentIds,
        policy,
        slots,
        mode: dataMode,
        datasetMetadata: {
          studentCount: students.length,
          courseCount: checklist.scopedCourseCount,
          registrationCount: checklist.scopedRegistrationCount,
          roomCount: rooms.length,
          facultyCount: faculty.length,
          taCount: teachingAssistants.length,
        },
      },
      onTerminal: (finalSnapshot) => {
        if (finalSnapshot.state === 'COMPLETED') {
          recordActivity({
            category: 'generation-attempt',
            title: `Schedule generated under Policy v${policy.version}`,
            detail: `Processed ${checklist.scopedCourseCount} courses across ${slots.length} slots (${dataMode})`,
            actor: user?.name,
            targetRoute: '/timetable',
          });
          pushToast({
            title: 'Schedule generation completed',
            description: `Validated under Policy v${policy.version} with zero hard violations.`,
            variant: 'success',
          });
          addNotification({
            title: 'Timetable Generated',
            message: `Solver completed using Policy v${policy.version}.`,
            severity: 'info',
          });
        } else if (finalSnapshot.state === 'INFEASIBLE') {
          recordActivity({
            category: 'generation-attempt',
            title: 'Schedule generation reported infeasible constraints',
            detail: finalSnapshot.infeasibility?.affectedConstraint ?? 'Constraint conflict',
            actor: user?.name,
            status: 'warning',
            targetRoute: '/scheduling',
          });
          pushToast({
            title: 'Schedule constraints infeasible',
            description: 'Review infeasibility diagnostics below; previous valid schedule retained.',
            variant: 'warning',
          });
        } else if (finalSnapshot.state === 'CANCELLED') {
          pushToast({
            title: 'Schedule generation cancelled',
            description: 'Solver job stopped; prior timetable untouched.',
            variant: 'info',
          });
        } else if (finalSnapshot.state === 'FAILED') {
          recordActivity({
            category: 'generation-attempt',
            title: 'Schedule generation failed',
            detail: finalSnapshot.errorMessage ?? `Solver halted in ${dataMode} mode`,
            actor: user?.name,
            status: 'failed',
            targetRoute: '/scheduling',
          });
          pushToast({
            title: 'Schedule generation failed',
            description: finalSnapshot.errorMessage ?? 'Inspect adapter error banner.',
            variant: 'error',
          });
        }
      },
    });
  };

  const handleCancel = async () => {
    await cancelSolverGeneration();
    recordActivity({
      category: 'generation-attempt',
      title: 'Cancelled active schedule generation job',
      detail: 'Coordinator stopped optimization job prior to completion',
      actor: user?.name,
      status: 'warning',
      targetRoute: '/scheduling',
    });
  };

  const hasExistingSchedule = Boolean(timetable && timetable.entries.length > 0);
  const usableRoomsCount = rooms.filter((r) => !r.isSickRoom && (r.available ?? true)).length;
  const availableFacultyCount = faculty.filter((f) => f.available).length;
  const availableTaCount = teachingAssistants.filter((t) => t.available).length;

  return (
    <div className="space-y-6">
      {/* Header + Primary Actions */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-[280px] flex-1">
          <h1 className="text-2xl font-display font-bold text-[#0B2545]">
            Intelligent Examination Schedule Generator
          </h1>
          <p className="text-xs text-[#64748B] mt-1">
            Typed solver adapter workspace with prerequisite verification, constraint topology tracking, and independent post-solve auditing.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowPreviousRuns((v) => !v)}
          >
            <History className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{showPreviousRuns ? 'Hide Previous Runs' : `View Previous Runs (${pastRuns.length})`}</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isRunning || !timetable}
            onClick={() => {
              clearSchedule();
              recordActivity({
                category: 'generation-attempt',
                title: 'Cleared generated examination schedule',
                detail: 'Timetable and room allocations reset by coordinator',
                actor: user?.name,
                status: 'warning',
                targetRoute: '/scheduling',
              });
            }}
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Clear Schedule</span>
          </Button>
          {isRunning && (
            <Button
              type="button"
              variant="danger"
              size="sm"
              disabled={solverStatus ? !solverStatus.supportsCancellation : false}
              onClick={handleCancel}
            >
              <Square className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Cancel Generation</span>
            </Button>
          )}
          <Button
            type="button"
            variant="primary"
            size="sm"
            loading={isRunning}
            disabled={!checklist.canGenerate || isRunning}
            onClick={handleStartGeneration}
          >
            <Play className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{hasExistingSchedule ? 'Regenerate Schedule' : 'Generate Schedule'}</span>
          </Button>
        </div>
      </div>

      {/* Policy Drift Preservation Notice */}
      {activeScheduleUsesOlderPolicy && (
        <div
          role="status"
          className="border border-[#F28C28]/50 bg-amber-50/70 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5 text-xs text-[#0B2545]">
            <Info className="w-4 h-4 text-[#B45309] mt-0.5 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold">
                Current Timetable Preserved Under Prior Policy v{timetable?.policyVersion}
              </p>
              <p className="text-[#64748B] mt-0.5">
                Active institutional policy was updated to v{policy.version}. Existing schedule outputs were not silently altered; regenerate when ready to apply v{policy.version}.
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={!checklist.canGenerate || isRunning}
            onClick={handleStartGeneration}
          >
            Regenerate Under v{policy.version}
          </Button>
        </div>
      )}

      {/* Backend Technical Failure Banner (distinguished from Infeasibility) */}
      {lastError && solverStatus?.state !== 'INFEASIBLE' && (
        <ErrorBanner
          title="Optimization Service Error (No Silent Fallback)"
          message={lastError}
          action={
            dataMode === 'live-api' ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setDataMode('development-seed')}
              >
                Switch to Development Seed Adapter
              </Button>
            ) : undefined
          }
        />
      )}

      {/* 1. Generation Workspace Context & Department Scope */}
      <Panel
        title="Generation Workspace & Dataset Versions"
        subtitle="Verify examination period, department scope, active policy version, and underlying dataset snapshots"
        actions={
          <span className="text-xs font-mono text-[#13315C] font-semibold">
            Adapter: {dataMode === 'live-api' ? 'External Optimization API' : 'Development Seed Solver'}
          </span>
        }
      >
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs tabular-nums">
            <div className="border border-[#E2E8F0] rounded-md p-3 bg-[#F8FAFC]">
              <p className="text-[#64748B]">Examination Period</p>
              <p className="font-mono font-semibold text-[#0B2545] mt-1">
                {examination.startDate} → {examination.endDate} ({slots.length} slots)
              </p>
            </div>
            <div className="border border-[#E2E8F0] rounded-md p-3 bg-[#F8FAFC]">
              <p className="text-[#64748B]">Active Policy Version</p>
              <p className="font-mono font-semibold text-[#0B2545] mt-1">
                {policy.id} · v{policy.version} ({policy.status})
              </p>
            </div>
            <div className="border border-[#E2E8F0] rounded-md p-3 bg-[#F8FAFC]">
              <p className="text-[#64748B]">Resource Readiness</p>
              <p className="font-semibold text-[#0B2545] mt-1">
                {checklist.canGenerate
                  ? `Ready (${checklist.passed.length}/7 checks passed, ${checklist.warnings.length} advisories)`
                  : `Blocked (${checklist.blockers.length} mandatory prerequisite blocker(s))`}
              </p>
            </div>
            <div className="border border-[#E2E8F0] rounded-md p-3 bg-white">
              <p className="text-[#64748B]">Student Dataset Snapshot</p>
              <p className="font-mono font-semibold text-[#0B2545] mt-1">
                {students.length} students · {checklist.scopedRegistrationCount} scoped regs
              </p>
            </div>
            <div className="border border-[#E2E8F0] rounded-md p-3 bg-white">
              <p className="text-[#64748B]">Faculty & TA Dataset Snapshot</p>
              <p className="font-mono font-semibold text-[#0B2545] mt-1">
                {availableFacultyCount}/{faculty.length} faculty · {availableTaCount}/{teachingAssistants.length} TAs
              </p>
            </div>
            <div className="border border-[#E2E8F0] rounded-md p-3 bg-white">
              <p className="text-[#64748B]">Infrastructure Dataset Snapshot</p>
              <p className="font-mono font-semibold text-[#0B2545] mt-1">
                {usableRoomsCount} regular halls · {checklist.totalUsableRegularSeats} usable seats
              </p>
            </div>
          </div>

          <div className="border-t border-[#E2E8F0] pt-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[#0B2545]">
                Selected Departments Scope (
                {selectedDepartmentIds.length === 0
                  ? `All ${departments.length} Departments`
                  : `${selectedDepartmentIds.length} of ${departments.length} Selected`}
                )
              </p>
              {selectedDepartmentIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedDepartmentIds([])}
                  className="text-xs font-semibold text-[#13315C] hover:underline cursor-pointer"
                >
                  Reset to All Departments
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {departments.map((dept) => {
                const selected =
                  selectedDepartmentIds.length === 0 ||
                  selectedDepartmentIds.includes(dept.id);
                return (
                  <button
                    key={dept.id}
                    type="button"
                    aria-pressed={selectedDepartmentIds.includes(dept.id)}
                    onClick={() => toggleDepartmentScope(dept.id)}
                    className={`px-3 py-1.5 text-xs font-mono border rounded-md transition-colors cursor-pointer ${
                      selectedDepartmentIds.includes(dept.id)
                        ? 'bg-[#0B2545] text-white border-[#0B2545] font-semibold'
                        : selected
                        ? 'bg-white text-[#0B2545] border-[#E2E8F0] hover:border-[#13315C]'
                        : 'bg-[#F4F6F9] text-[#64748B] border-[#E2E8F0]'
                    }`}
                  >
                    {dept.code}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </Panel>

      {/* 2. Pre-Generation Checklist */}
      <PreGenerationChecklistPanel checklist={checklist} />

      {/* 3. Interactive Technical Solver Visualization */}
      <SolverTopologyVisualizer
        status={solverStatus}
        activeCourseCount={checklist.scopedCourseCount}
        activeSlotCount={slots.length}
        activeRoomCount={usableRoomsCount}
        activeFacultyCount={availableFacultyCount}
        activeTaCount={availableTaCount}
      />

      {/* 4. Infeasibility Report (never shows invalid schedule as successful) */}
      {solverStatus?.state === 'INFEASIBLE' && solverStatus.infeasibility && (
        <InfeasibilityPanel report={solverStatus.infeasibility} />
      )}

      {/* 5. Actual Returned Result Summary */}
      {timetable &&
        validationReport &&
        solverStatus?.state !== 'INFEASIBLE' &&
        timetable.unscheduledCourseIds.length === 0 &&
        validationReport.hardViolationsCount === 0 && (
          <SchedulingResultPanel
            timetable={timetable}
            roomAllocations={roomAllocations}
            facultyAssignments={facultyAssignments}
            taAssignments={taAssignments}
            validationReport={validationReport}
            totalCoursesInScope={courses.length}
          />
        )}

      {/* 6. Previous Generation History */}
      {showPreviousRuns && (
        <Panel
          title="Previous Generation Runs & Policy Snapshots"
          subtitle="Immutable historical record of schedule runs and exact policy versions used"
          actions={<History className="w-4 h-4 text-[#13315C]" aria-hidden="true" />}
          noPadding
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E2E8F0] bg-[#F4F6F9] text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                  <th className="py-3 px-4">Run ID</th>
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4">Frozen Policy</th>
                  <th className="py-3 px-4">Configuration Snapshot</th>
                  <th className="py-3 px-4">Placed Courses</th>
                  <th className="py-3 px-4">Resources</th>
                  <th className="py-3 px-4">Audit Result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {pastRuns.map((run) => (
                  <tr key={run.id} className="bg-white hover:bg-[#F8FAFC]">
                    <td className="py-3 px-4 font-mono font-semibold text-[#0B2545]">
                      {run.id}
                    </td>
                    <td className="py-3 px-4 font-mono text-[#64748B] tabular-nums">
                      {run.generatedAt.slice(0, 19).replace('T', ' ')}
                    </td>
                    <td className="py-3 px-4 font-mono font-semibold text-[#13315C]">
                      v{run.policyVersion}
                    </td>
                    <td className="py-3 px-4 text-[#64748B]">{run.policySnapshotSummary}</td>
                    <td className="py-3 px-4 font-mono tabular-nums text-[#0B2545]">
                      {run.scheduledCount} / {run.totalCoursesCount}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-[#64748B]">
                      {run.roomsAllocatedCount ?? '—'} halls · {run.facultyAssignmentsCount ?? '—'} fac · {run.taAssignmentsCount ?? '—'} TA
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums">
                      <span
                        className={
                          run.hardViolationsCount === 0
                            ? 'text-[#2E8B57] font-semibold'
                            : 'text-[#C0392B] font-semibold'
                        }
                      >
                        {run.hardViolationsCount} hard
                      </span>{' '}
                      · <span className="text-[#B45309]">{run.softWarningsCount} warn</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </div>
  );
}

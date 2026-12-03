import { create } from 'zustand';
import { apiClient, type ScheduleVersionPublishResponse } from '../services/apiClient';
import {
  createIdleDomains,
  type SolverAdapter,
  type SolverStartRequest,
  type SolverStatusSnapshot,
} from '../services/solverAdapter';
import type {
  DataMode,
  FacultyAssignment,
  GenerationJob,
  RoomAllocation,
  SeatAllocation,
  TAAssignment,
  Timetable,
  ValidationReport,
} from '../types/domain';
import { generateSeedDataset } from '../utils/seedData';
import { runSchedulingPipeline, type SchedulingInput } from '../utils/schedulerEngine';

export interface ScheduleRunRecord {
  id: string;
  versionId?: number;
  generatedAt: string;
  mode: DataMode;
  policyId: string;
  policyVersion: string;
  policySnapshotSummary: string;
  hardViolationsCount: number;
  softWarningsCount: number;
  scheduledCount: number;
  totalCoursesCount: number;
  roomsAllocatedCount?: number;
  facultyAssignmentsCount?: number;
  taAssignmentsCount?: number;
  sessionsUsedCount?: number;
}

const initialSeed = generateSeedDataset(20261202);
const initialSchedule = runSchedulingPipeline({
  examinationId: initialSeed.examination.id,
  mode: 'development-seed',
  students: initialSeed.students,
  courses: initialSeed.courses,
  registrations: initialSeed.registrations,
  rooms: initialSeed.rooms,
  seats: initialSeed.seats,
  slots: initialSeed.slots,
  faculty: initialSeed.faculty,
  teachingAssistants: initialSeed.teachingAssistants,
  policy: initialSeed.defaultPolicy,
});

const initialRunRecord: ScheduleRunRecord = {
  id: 'run-seed-v1',
  generatedAt: initialSchedule.timetable.generatedAt,
  mode: 'development-seed',
  policyId: initialSchedule.timetable.policyId ?? initialSeed.defaultPolicy.id,
  policyVersion: initialSchedule.timetable.policyVersion ?? initialSeed.defaultPolicy.version,
  policySnapshotSummary:
    initialSchedule.timetable.policySnapshotSummary ??
    `v${initialSeed.defaultPolicy.version} · Baseline institutional policy`,
  hardViolationsCount: initialSchedule.validationReport.hardViolationsCount,
  softWarningsCount: initialSchedule.validationReport.softWarningsCount,
  scheduledCount: initialSchedule.timetable.entries.length,
  totalCoursesCount: initialSeed.courses.length,
  roomsAllocatedCount: new Set(initialSchedule.roomAllocations.map((r) => r.roomId)).size,
  facultyAssignmentsCount: initialSchedule.facultyAssignments.length,
  taAssignmentsCount: initialSchedule.taAssignments.length,
  sessionsUsedCount: new Set(initialSchedule.timetable.entries.map((e) => e.slotId)).size,
};

interface ActiveSolverHandle {
  adapter: SolverAdapter;
  jobId: string;
  pollTimer: ReturnType<typeof setInterval> | null;
  unsubscribeSse: (() => void) | null;
}

let activeSolverHandle: ActiveSolverHandle | null = null;

function cleanupActiveHandle() {
  if (!activeSolverHandle) return;
  if (activeSolverHandle.pollTimer) {
    clearInterval(activeSolverHandle.pollTimer);
  }
  if (activeSolverHandle.unsubscribeSse) {
    activeSolverHandle.unsubscribeSse();
  }
  activeSolverHandle = null;
}

interface SchedulingState {
  generationJob: GenerationJob;
  solverStatus: SolverStatusSnapshot | null;
  selectedDepartmentIds: string[];
  timetable: Timetable | null;
  scheduleVersionId: number | null;
  scheduleVersionStatus: string | null;
  roomAllocations: RoomAllocation[];
  seatAllocations: SeatAllocation[];
  facultyAssignments: FacultyAssignment[];
  taAssignments: TAAssignment[];
  validationReport: ValidationReport | null;
  pastRuns: ScheduleRunRecord[];
  lastError: string | null;

  setSelectedDepartmentIds: (ids: string[]) => void;
  startSolverGeneration: (params: {
    adapter: SolverAdapter;
    request: SolverStartRequest;
    onTerminal?: (snapshot: SolverStatusSnapshot) => void;
  }) => Promise<void>;
  cancelSolverGeneration: () => Promise<void>;
  runGeneration: (input: SchedulingInput) => Promise<boolean>;
  clearSchedule: () => void;
  publishScheduleVersion: () => Promise<ScheduleVersionPublishResponse>;
}

export const useSchedulingStore = create<SchedulingState>((set, get) => ({
  generationJob: {
    id: 'job-seed-initial',
    status: 'completed',
    startedAt: initialSchedule.timetable.generatedAt,
    completedAt: initialSchedule.timetable.generatedAt,
    progressPercent: 100,
    stageLabel: 'Initial development seed schedule computed',
    scheduledCount: initialSchedule.timetable.entries.length,
    totalCoursesCount: initialSeed.courses.length,
    errorMessage: null,
  },
  solverStatus: {
    jobId: 'job-seed-initial',
    state: 'COMPLETED',
    stageLabel: 'Initial development seed schedule validated (0 hard violations)',
    progressPercent: null,
    supportsProgressPercent: false,
    supportsCancellation: false,
    startedAt: initialSchedule.timetable.generatedAt,
    updatedAt: initialSchedule.timetable.generatedAt,
    domains: {
      timetable: {
        status: initialSchedule.validationReport.gapViolationsCount > 0 ? 'warning' : 'passed',
        detail: `${initialSchedule.timetable.entries.length} courses · 0 student clashes`,
      },
      classrooms: {
        status: 'passed',
        detail: `${initialSchedule.roomAllocations.length} room-slots · ${initialSchedule.validationReport.averageRoomUtilization}% avg util`,
      },
      faculty: {
        status: 'passed',
        detail: `${initialSchedule.facultyAssignments.length} duties assigned`,
      },
      teachingAssistants: {
        status: 'passed',
        detail: `${initialSchedule.taAssignments.length} TA shifts assigned`,
      },
    },
    infeasibility: null,
    errorMessage: null,
  },
  selectedDepartmentIds: [],
  timetable: initialSchedule.timetable,
  scheduleVersionId: null,
  scheduleVersionStatus: null,
  roomAllocations: initialSchedule.roomAllocations,
  seatAllocations: initialSchedule.seatAllocations,
  facultyAssignments: initialSchedule.facultyAssignments,
  taAssignments: initialSchedule.taAssignments,
  validationReport: initialSchedule.validationReport,
  pastRuns: [initialRunRecord],
  lastError: null,

  setSelectedDepartmentIds: (ids) => set({ selectedDepartmentIds: ids }),

  startSolverGeneration: async ({ adapter, request, onTerminal }) => {
    cleanupActiveHandle();
    const startedAt = new Date().toISOString();

    set({
      lastError: null,
      generationJob: {
        id: 'pending-start',
        status: 'running',
        startedAt,
        completedAt: null,
        progressPercent: 0,
        stageLabel: 'Submitting generation request to optimization adapter...',
        scheduledCount: 0,
        totalCoursesCount: request.datasetMetadata.courseCount,
        errorMessage: null,
      },
    });

    try {
      const startResp = await adapter.startGeneration(request);
      const { jobId, initialStatus } = startResp;

      set({
        solverStatus: initialStatus,
        generationJob: {
          id: jobId,
          status: 'running',
          startedAt: initialStatus.startedAt,
          completedAt: null,
          progressPercent: initialStatus.progressPercent ?? 0,
          stageLabel: initialStatus.stageLabel,
          scheduledCount: 0,
          totalCoursesCount: request.datasetMetadata.courseCount,
          errorMessage: null,
        },
      });

      let settling = false;

      const handleSnapshot = async (snapshot: SolverStatusSnapshot) => {
        if (settling) return;
        set({
          solverStatus: snapshot,
          generationJob: {
            ...get().generationJob,
            id: snapshot.jobId,
            stageLabel: snapshot.stageLabel,
            progressPercent: snapshot.progressPercent ?? 0,
          },
        });

        const isTerminal =
          snapshot.state === 'COMPLETED' ||
          snapshot.state === 'INFEASIBLE' ||
          snapshot.state === 'FAILED' ||
          snapshot.state === 'CANCELLED';

        if (!isTerminal) return;
        settling = true;
        cleanupActiveHandle();

        if (snapshot.state === 'COMPLETED') {
          try {
            const output = await adapter.getGenerationResult(snapshot.jobId);
            if (
              output.timetable.unscheduledCourseIds.length > 0 ||
              output.validationReport.hardViolationsCount > 0
            ) {
              const failedSnap: SolverStatusSnapshot = {
                ...snapshot,
                state: 'INFEASIBLE',
                stageLabel:
                  'Independent verification rejected output due to unscheduled courses or hard violations',
                errorMessage: null,
              };
              set({
                solverStatus: failedSnap,
                lastError: failedSnap.stageLabel,
                generationJob: {
                  ...get().generationJob,
                  status: 'failed',
                  completedAt: new Date().toISOString(),
                  stageLabel: failedSnap.stageLabel,
                  errorMessage: failedSnap.stageLabel,
                },
              });
              onTerminal?.(failedSnap);
              return;
            }

            const runRecord: ScheduleRunRecord = {
              id: `run-${Date.now()}`,
              versionId: output.scheduleVersionId,
              generatedAt: output.timetable.generatedAt,
              mode: output.timetable.mode,
              policyId: output.timetable.policyId ?? request.policy.id,
              policyVersion: output.timetable.policyVersion ?? request.policy.version,
              policySnapshotSummary:
                output.timetable.policySnapshotSummary ?? `v${request.policy.version}`,
              hardViolationsCount: output.validationReport.hardViolationsCount,
              softWarningsCount: output.validationReport.softWarningsCount,
              scheduledCount: output.timetable.entries.length,
              totalCoursesCount: request.datasetMetadata.courseCount,
              roomsAllocatedCount: new Set(output.roomAllocations.map((r) => r.roomId)).size,
              facultyAssignmentsCount: output.facultyAssignments.length,
              taAssignmentsCount: output.taAssignments.length,
              sessionsUsedCount: new Set(output.timetable.entries.map((e) => e.slotId)).size,
            };

            set((state) => ({
              timetable: output.timetable,
              scheduleVersionId: output.scheduleVersionId ?? null,
              scheduleVersionStatus: output.scheduleVersionStatus ?? null,
              roomAllocations: output.roomAllocations,
              seatAllocations: output.seatAllocations,
              facultyAssignments: output.facultyAssignments,
              taAssignments: output.taAssignments,
              validationReport: output.validationReport,
              pastRuns: [runRecord, ...state.pastRuns],
              lastError: null,
              solverStatus: snapshot,
              generationJob: {
                id: snapshot.jobId,
                status: 'completed',
                startedAt: snapshot.startedAt,
                completedAt: new Date().toISOString(),
                progressPercent: snapshot.progressPercent ?? 100,
                stageLabel: snapshot.stageLabel,
                scheduledCount: output.timetable.entries.length,
                totalCoursesCount: request.datasetMetadata.courseCount,
                errorMessage: null,
              },
            }));
            onTerminal?.(snapshot);
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'Failed to fetch solver result';
            const errSnap: SolverStatusSnapshot = {
              ...snapshot,
              state: 'FAILED',
              stageLabel: 'Failed retrieving optimization result payload',
              errorMessage: msg,
            };
            set({
              solverStatus: errSnap,
              lastError: msg,
              generationJob: {
                ...get().generationJob,
                status: 'failed',
                completedAt: new Date().toISOString(),
                stageLabel: errSnap.stageLabel,
                errorMessage: msg,
              },
            });
            onTerminal?.(errSnap);
          }
          return;
        }

        if (snapshot.state === 'INFEASIBLE') {
          set({
            lastError:
              snapshot.infeasibility?.explanation ??
              'Constraints are infeasible; existing valid schedule preserved.',
            generationJob: {
              ...get().generationJob,
              status: 'failed',
              completedAt: new Date().toISOString(),
              stageLabel: snapshot.stageLabel,
              errorMessage:
                snapshot.infeasibility?.affectedConstraint ?? 'Infeasible constraints',
            },
          });
          onTerminal?.(snapshot);
          return;
        }

        if (snapshot.state === 'FAILED') {
          const msg = snapshot.errorMessage ?? 'External optimization service failed';
          set({
            lastError: msg,
            generationJob: {
              ...get().generationJob,
              status: 'failed',
              completedAt: new Date().toISOString(),
              stageLabel: snapshot.stageLabel,
              errorMessage: msg,
            },
          });
          onTerminal?.(snapshot);
          return;
        }

        if (snapshot.state === 'CANCELLED') {
          set({
            lastError: null,
            generationJob: {
              ...get().generationJob,
              status: 'idle',
              completedAt: new Date().toISOString(),
              stageLabel: snapshot.stageLabel,
              errorMessage: null,
            },
          });
          onTerminal?.(snapshot);
        }
      };

      const pollIntervalMs = adapter.mode === 'development-seed' ? 140 : 800;
      const pollTimer = setInterval(async () => {
        try {
          const snap = await adapter.getGenerationStatus(jobId);
          await handleSnapshot(snap);
        } catch (err) {
          cleanupActiveHandle();
          const msg = err instanceof Error ? err.message : 'Lost connection while polling solver job';
          const failSnap: SolverStatusSnapshot = {
            jobId,
            state: 'FAILED',
            stageLabel: 'Status polling interrupted by backend error',
            progressPercent: null,
            supportsProgressPercent: false,
            supportsCancellation: false,
            startedAt,
            updatedAt: new Date().toISOString(),
            domains: createIdleDomains(),
            infeasibility: null,
            errorMessage: msg,
          };
          set({
            solverStatus: failSnap,
            lastError: msg,
            generationJob: {
              ...get().generationJob,
              status: 'failed',
              completedAt: new Date().toISOString(),
              stageLabel: failSnap.stageLabel,
              errorMessage: msg,
            },
          });
          onTerminal?.(failSnap);
        }
      }, pollIntervalMs);

      const unsubscribeSse = adapter.subscribeToStatus
        ? adapter.subscribeToStatus(jobId, (snap) => {
            void handleSnapshot(snap);
          })
        : null;

      activeSolverHandle = {
        adapter,
        jobId,
        pollTimer,
        unsubscribeSse,
      };
    } catch (err) {
      cleanupActiveHandle();
      const msg =
        err instanceof Error ? err.message : 'Unable to start optimization job';
      const now = new Date().toISOString();
      const failSnap: SolverStatusSnapshot = {
        jobId: 'start-failed',
        state: 'FAILED',
        stageLabel: 'Optimization service request failed',
        progressPercent: null,
        supportsProgressPercent: false,
        supportsCancellation: false,
        startedAt,
        updatedAt: now,
        domains: createIdleDomains(),
        infeasibility: null,
        errorMessage: msg,
      };
      set({
        solverStatus: failSnap,
        lastError: msg,
        generationJob: {
          id: `job-failed-${Date.now()}`,
          status: 'failed',
          startedAt,
          completedAt: now,
          progressPercent: 0,
          stageLabel: 'Optimization service unreachable or rejected job',
          scheduledCount: 0,
          totalCoursesCount: request.datasetMetadata.courseCount,
          errorMessage: msg,
        },
      });
      onTerminal?.(failSnap);
    }
  },

  cancelSolverGeneration: async () => {
    if (!activeSolverHandle) return;
    const { adapter, jobId } = activeSolverHandle;
    try {
      const cancelledSnap = await adapter.cancelGeneration(jobId);
      cleanupActiveHandle();
      set({
        solverStatus: cancelledSnap,
        lastError: null,
        generationJob: {
          ...get().generationJob,
          status: 'idle',
          completedAt: new Date().toISOString(),
          stageLabel: cancelledSnap.stageLabel,
          errorMessage: null,
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to cancel active job';
      set({ lastError: msg });
    }
  },

  runGeneration: async (input) => {
    const startedAt = new Date().toISOString();
    set({
      lastError: null,
      generationJob: {
        id: `job-${Date.now()}`,
        status: 'running',
        startedAt,
        completedAt: null,
        progressPercent: 35,
        stageLabel: 'Building student-course conflict graph & validating constraints',
        scheduledCount: 0,
        totalCoursesCount: input.courses.length,
        errorMessage: null,
      },
    });

    try {
      const output = await apiClient.runScheduleGeneration(input);
      const runRecord: ScheduleRunRecord = {
        id: `run-${Date.now()}`,
        versionId: output.scheduleVersionId,
        generatedAt: output.timetable.generatedAt,
        mode: output.timetable.mode,
        policyId: output.timetable.policyId ?? input.policy.id,
        policyVersion: output.timetable.policyVersion ?? input.policy.version,
        policySnapshotSummary:
          output.timetable.policySnapshotSummary ?? `v${input.policy.version}`,
        hardViolationsCount: output.validationReport.hardViolationsCount,
        softWarningsCount: output.validationReport.softWarningsCount,
        scheduledCount: output.timetable.entries.length,
        totalCoursesCount: input.courses.length,
        roomsAllocatedCount: new Set(output.roomAllocations.map((r) => r.roomId)).size,
        facultyAssignmentsCount: output.facultyAssignments.length,
        taAssignmentsCount: output.taAssignments.length,
        sessionsUsedCount: new Set(output.timetable.entries.map((e) => e.slotId)).size,
      };
      set((state) => ({
        timetable: output.timetable,
        scheduleVersionId: output.scheduleVersionId ?? null,
        scheduleVersionStatus: output.scheduleVersionStatus ?? null,
        roomAllocations: output.roomAllocations,
        seatAllocations: output.seatAllocations,
        facultyAssignments: output.facultyAssignments,
        taAssignments: output.taAssignments,
        validationReport: output.validationReport,
        pastRuns: [runRecord, ...state.pastRuns],
        lastError: null,
        generationJob: {
          id: `job-${Date.now()}`,
          status: 'completed',
          startedAt,
          completedAt: new Date().toISOString(),
          progressPercent: 100,
          stageLabel: 'Constraint solver & seating matrix completed',
          scheduledCount: output.timetable.entries.length,
          totalCoursesCount: input.courses.length,
          errorMessage: null,
        },
      }));
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Schedule generation failed';
      set({
        lastError: msg,
        generationJob: {
          id: `job-${Date.now()}`,
          status: 'failed',
          startedAt,
          completedAt: new Date().toISOString(),
          progressPercent: 0,
          stageLabel: 'Execution halted due to adapter or solver error',
          scheduledCount: 0,
          totalCoursesCount: input.courses.length,
          errorMessage: msg,
        },
      });
      return false;
    }
  },

  clearSchedule: () => {
    cleanupActiveHandle();
    set({
      timetable: null,
      scheduleVersionId: null,
      scheduleVersionStatus: null,
      roomAllocations: [],
      seatAllocations: [],
      facultyAssignments: [],
      taAssignments: [],
      validationReport: null,
      solverStatus: null,
      lastError: null,
      generationJob: {
        id: 'job-idle',
        status: 'idle',
        startedAt: null,
        completedAt: null,
        progressPercent: 0,
        stageLabel: 'Ready to generate schedule',
        scheduledCount: 0,
        totalCoursesCount: 0,
        errorMessage: null,
      },
    });
  },

  publishScheduleVersion: async () => {
    const versionId = get().scheduleVersionId;
    if (versionId === null) {
      throw new Error('There is no persisted schedule version to publish.');
    }
    const published = await apiClient.publishScheduleVersion(versionId);
    set({ scheduleVersionStatus: published.status });
    return published;
  },
}));

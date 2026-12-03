import type {
  Course,
  DataMode,
  ExaminationSlot,
  Faculty,
  Policy,
  Registration,
  Room,
  Seat,
  Student,
  TeachingAssistant,
} from '../types/domain';
import { runSchedulingPipeline, type SchedulingInput, type SchedulingOutput } from '../utils/schedulerEngine';
import { apiClient } from './apiClient';

export type GenerationJobPhase =
  | 'QUEUED'
  | 'VALIDATING'
  | 'RUNNING'
  | 'VALIDATING_RESULT'
  | 'COMPLETED'
  | 'INFEASIBLE'
  | 'FAILED'
  | 'CANCELLED';

export type SolverDomainKey =
  | 'timetable'
  | 'classrooms'
  | 'faculty'
  | 'teachingAssistants';

export type SolverDomainState = 'idle' | 'active' | 'passed' | 'warning' | 'blocked';

export interface SolverDomainNodeStatus {
  status: SolverDomainState;
  detail: string;
}

export interface InfeasibilitySuggestion {
  label: string;
  route: string;
  detail: string;
}

export interface InfeasibilityReport {
  affectedConstraint: string;
  relevantResources: string[];
  availableCapacity: string;
  requiredCapacity: string;
  explanation: string;
  suggestedActions: InfeasibilitySuggestion[];
}

export interface SolverStatusSnapshot {
  jobId: string;
  state: GenerationJobPhase;
  stageLabel: string;
  /**
   * Numeric percentage ONLY when reported by the backend solver.
   * Remains null when the backend or local deterministic runner does not emit iteration percentages.
   */
  progressPercent: number | null;
  supportsProgressPercent: boolean;
  supportsCancellation: boolean;
  startedAt: string;
  updatedAt: string;
  domains: Record<SolverDomainKey, SolverDomainNodeStatus>;
  infeasibility: InfeasibilityReport | null;
  errorMessage: string | null;
}

export interface SolverStartRequest {
  examinationId: string;
  semesterId?: number;
  selectedDepartmentIds: string[];
  policy: Policy;
  slots: ExaminationSlot[];
  mode: DataMode;
  datasetMetadata: {
    studentCount: number;
    courseCount: number;
    registrationCount: number;
    roomCount: number;
    facultyCount: number;
    taCount: number;
  };
}

export interface SolverStartResponse {
  jobId: string;
  initialStatus: SolverStatusSnapshot;
}

export interface SolverAdapter {
  readonly mode: DataMode;
  startGeneration(request: SolverStartRequest): Promise<SolverStartResponse>;
  getGenerationStatus(jobId: string): Promise<SolverStatusSnapshot>;
  getGenerationResult(jobId: string): Promise<SchedulingOutput>;
  cancelGeneration(jobId: string): Promise<SolverStatusSnapshot>;
  subscribeToStatus?(
    jobId: string,
    onEvent: (snapshot: SolverStatusSnapshot) => void
  ): () => void;
}

export class SolverAdapterError extends Error {
  readonly statusCode: number;
  readonly endpoint: string;

  constructor(message: string, statusCode: number, endpoint: string) {
    super(message);
    this.name = 'SolverAdapterError';
    this.statusCode = statusCode;
    this.endpoint = endpoint;
  }
}

export function createIdleDomains(): Record<SolverDomainKey, SolverDomainNodeStatus> {
  return {
    timetable: { status: 'idle', detail: 'Awaiting conflict graph & slot bounds' },
    classrooms: { status: 'idle', detail: 'Awaiting hall capacities & accessibility filters' },
    faculty: { status: 'idle', detail: 'Awaiting eligibility & quota matrix' },
    teachingAssistants: { status: 'idle', detail: 'Awaiting ratio & fairness thresholds' },
  };
}

export function diagnoseScheduleInfeasibility(params: {
  output: SchedulingOutput;
  courses: Course[];
  registrations: Registration[];
  rooms: Room[];
  faculty: Faculty[];
  teachingAssistants: TeachingAssistant[];
  slots: ExaminationSlot[];
  policy: Policy;
}): InfeasibilityReport | null {
  const { output, courses, registrations, rooms, faculty, teachingAssistants, slots, policy } =
    params;

  const hasUnscheduled = output.timetable.unscheduledCourseIds.length > 0;
  const hasHardViolations = output.validationReport.hardViolationsCount > 0;

  if (!hasUnscheduled && !hasHardViolations) {
    return null;
  }

  const courseById = new Map(courses.map((c) => [c.id, c]));
  const regularRooms = rooms.filter((r) => !r.isSickRoom && (r.available ?? true));
  const totalRegularCapacity = regularRooms.reduce((sum, r) => sum + r.capacity, 0);

  const courseEnrollments = new Map<string, number>();
  for (const reg of registrations) {
    courseEnrollments.set(reg.courseId, (courseEnrollments.get(reg.courseId) ?? 0) + 1);
  }

  if (hasUnscheduled) {
    const unscheduledCourses = output.timetable.unscheduledCourseIds
      .map((id) => courseById.get(id))
      .filter((c): c is Course => Boolean(c));

    const maxRequiredForSingleCourse = Math.max(
      0,
      ...unscheduledCourses.map((c) => courseEnrollments.get(c.id) ?? 0)
    );

    const oversizedCourses = unscheduledCourses.filter(
      (c) => (courseEnrollments.get(c.id) ?? 0) > totalRegularCapacity
    );

    if (oversizedCourses.length > 0 || totalRegularCapacity === 0) {
      return {
        affectedConstraint: 'Room Capacity Ceiling vs. Course Enrollment',
        relevantResources: [
          ...oversizedCourses.slice(0, 6).map((c) => `${c.code} (${courseEnrollments.get(c.id) ?? 0} students)`),
          ...regularRooms.map((r) => `${r.code} (${r.capacity} seats)`),
        ],
        availableCapacity: `${totalRegularCapacity} usable regular seats across ${regularRooms.length} hall(s)`,
        requiredCapacity: `${maxRequiredForSingleCourse} seats required simultaneously`,
        explanation:
          totalRegularCapacity === 0
            ? 'No active non-sick-room examination halls with usable seats are available.'
            : `${oversizedCourses.length} course(s) exceed the total concurrent hall capacity of ${totalRegularCapacity} seats.`,
        suggestedActions: [
          {
            label: 'Inspect Rooms & Seat Layouts',
            route: '/infrastructure',
            detail: 'Enable additional examination halls or restore usable seats.',
          },
          {
            label: 'Verify Course Registrations',
            route: '/registrations',
            detail: 'Check whether oversized cohorts should be split across sections.',
          },
        ],
      };
    }

    if (policy.mandatoryRules.enforceStrictPreparationGap) {
      return {
        affectedConstraint: `Strict Preparation Gap (${policy.minPreparationGapDays} day(s)) & Slot Window`,
        relevantResources: [
          ...unscheduledCourses.slice(0, 6).map((c) => `${c.code}: ${c.title}`),
          `${slots.length} active examination slot(s)`,
        ],
        availableCapacity: `${slots.length} schedulable slots across ${Math.ceil(slots.length / policy.calendar.sessionsPerDay)} day(s)`,
        requiredCapacity: `${courses.length} active courses with ${policy.minPreparationGapDays}-day strict gap`,
        explanation: `With strict preparation-gap enforcement active (${policy.minPreparationGapDays} day minimum), ${unscheduledCourses.length} course(s) cannot be placed without violating a student clash, gap constraint, or concurrent hall ceiling.`,
        suggestedActions: [
          {
            label: 'Extend Examination Calendar Window',
            route: '/policies',
            detail: 'Add active examination days or reduce declared holidays.',
          },
          {
            label: 'Review Strict Preparation Gap Rule',
            route: '/policies',
            detail: 'Adjust minimum preparation gap days or allow soft gap fallback.',
          },
        ],
      };
    }

    return {
      affectedConstraint: 'Examination Slot Capacity & Conflict Graph Saturation',
      relevantResources: [
        ...unscheduledCourses.slice(0, 6).map((c) => `${c.code} (${courseEnrollments.get(c.id) ?? 0} candidates)`),
        `${slots.length} available session slots`,
      ],
      availableCapacity: `${slots.length} slots × ${totalRegularCapacity} regular seats/slot`,
      requiredCapacity: `${unscheduledCourses.length} unplaced course(s) out of ${courses.length}`,
      explanation:
        'Available examination slots and concurrent room capacities could not fit all non-conflicting course groups.',
      suggestedActions: [
        {
          label: 'Expand Calendar Dates or Sessions/Day',
          route: '/policies',
          detail: 'Increase active days or enable 2 sessions per day (FN + AN).',
        },
        {
          label: 'Add Examination Rooms',
          route: '/infrastructure',
          detail: 'Increase concurrent hall capacity per session.',
        },
      ],
    };
  }

  // Hard violations even though courses were placed (e.g., accessibility or capacity)
  const firstError = output.validationReport.issues.find((i) => i.severity === 'error');
  const eligibleFac = faculty.filter((f) => f.available && f.eligibleForInvigilation !== false).length;
  const eligibleTa = teachingAssistants.filter((t) => t.available && t.eligible !== false).length;

  return {
    affectedConstraint: firstError?.title ?? 'Mandatory Constraint Validation Failure',
    relevantResources: firstError?.affectedEntityIds.length
      ? firstError.affectedEntityIds
      : [
          `${regularRooms.length} regular halls`,
          `${eligibleFac} eligible faculty`,
          `${eligibleTa} eligible TAs`,
        ],
    availableCapacity: `${totalRegularCapacity} seats · ${eligibleFac} faculty · ${eligibleTa} TAs`,
    requiredCapacity: `${output.validationReport.hardViolationsCount} unresolved hard constraint violation(s)`,
    explanation:
      firstError?.description ??
      'Generated allocation violated one or more mandatory institutional constraints and cannot be accepted.',
    suggestedActions: [
      {
        label: 'Open Validation Centre',
        route: '/validation',
        detail: 'Inspect exact violated entities and constraint diagnostics.',
      },
      {
        label: 'Adjust Infrastructure & Accessibility Rooms',
        route: '/infrastructure',
        detail: 'Verify ground-floor accessible halls and dedicated sick-room availability.',
      },
    ],
  };
}

/**
 * Real external HTTP + optional SSE solver adapter targeting the Node.js/Express optimization backend.
 */
export class BackendHttpSolverAdapter implements SolverAdapter {
  readonly mode: DataMode = 'live-api';
  private readonly baseUrl: string;
  private readonly timeoutMs: number;

  constructor(baseUrl: string, timeoutMs = 10000) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.timeoutMs = timeoutMs;
  }

  private async requestJson<T>(path: string, init?: RequestInit): Promise<T> {
    try {
      const { signal, ...requestInit } = init ?? {};
      return await apiClient.requestJson<T>(path, {
        ...requestInit,
        ...(signal ? { signal } : {}),
        timeoutMs: this.timeoutMs,
      });
    } catch (err) {
      throw new SolverAdapterError(
        err instanceof Error ? err.message : 'Schedule API request failed.',
        err instanceof Error && 'statusCode' in err && typeof err.statusCode === 'number'
          ? err.statusCode
          : 0,
        `${this.baseUrl}${path}`
      );
    }
  }

  async startGeneration(request: SolverStartRequest): Promise<SolverStartResponse> {
    const semesterId = request.semesterId ?? Number(request.examinationId);
    if (!Number.isSafeInteger(semesterId) || semesterId < 1) {
      throw new SolverAdapterError(
        'Live schedule generation requires a numeric backend semester ID.',
        400,
        `${this.baseUrl}/scheduling/jobs`
      );
    }
    return this.requestJson<SolverStartResponse>('/scheduling/jobs', {
      method: 'POST',
      body: JSON.stringify({ semesterId, randomSeed: 42 }),
    });
  }

  async getGenerationStatus(jobId: string): Promise<SolverStatusSnapshot> {
    return this.requestJson<SolverStatusSnapshot>(`/scheduling/jobs/${encodeURIComponent(jobId)}`);
  }

  async getGenerationResult(jobId: string): Promise<SchedulingOutput> {
    return this.requestJson<SchedulingOutput>(
      `/scheduling/jobs/${encodeURIComponent(jobId)}/result`
    );
  }

  async cancelGeneration(jobId: string): Promise<SolverStatusSnapshot> {
    return this.requestJson<SolverStatusSnapshot>(
      `/scheduling/jobs/${encodeURIComponent(jobId)}/cancel`,
      { method: 'POST' }
    );
  }

  subscribeToStatus(
    jobId: string,
    onEvent: (snapshot: SolverStatusSnapshot) => void
  ): () => void {
    if (typeof EventSource === 'undefined') {
      return () => {};
    }
    let source: EventSource | null = null;
    let cancelled = false;
    void this.requestJson<{ ticket: string }>(
      `/scheduling/jobs/${encodeURIComponent(jobId)}/events-ticket`,
      { method: 'POST' }
    ).then(({ ticket }) => {
      if (cancelled) return;
      const url = new URL(
        `${this.baseUrl}/scheduling/jobs/${encodeURIComponent(jobId)}/events`
      );
      url.searchParams.set('ticket', ticket);
      source = new EventSource(url.toString(), { withCredentials: true });
      source.onmessage = (event) => {
        try {
          onEvent(JSON.parse(event.data) as SolverStatusSnapshot);
        } catch {
          source?.close();
        }
      };
    }).catch(() => {
      source?.close();
    });
    return () => {
      cancelled = true;
      source?.close();
    };
  }
}

export interface LocalSeedDatasetSnapshot {
  students: Student[];
  courses: Course[];
  registrations: Registration[];
  rooms: Room[];
  seats: Seat[];
  slots: ExaminationSlot[];
  faculty: Faculty[];
  teachingAssistants: TeachingAssistant[];
  policy: Policy;
}

interface InternalSeedJob {
  jobId: string;
  request: SolverStartRequest;
  status: SolverStatusSnapshot;
  result: SchedulingOutput | null;
  cancelled: boolean;
  timers: ReturnType<typeof setTimeout>[];
}

/**
 * Explicit Development Seed solver adapter implementing the same asynchronous
 * start -> poll -> result/cancel contract without fabricating progress percentages.
 */
export class DevelopmentSeedSolverAdapter implements SolverAdapter {
  readonly mode: DataMode = 'development-seed';
  private readonly getDataset: () => LocalSeedDatasetSnapshot;
  private readonly stepDelayMs: number;
  private readonly jobs = new Map<string, InternalSeedJob>();

  constructor(getDataset: () => LocalSeedDatasetSnapshot, stepDelayMs = 220) {
    this.getDataset = getDataset;
    this.stepDelayMs = stepDelayMs;
  }

  async startGeneration(request: SolverStartRequest): Promise<SolverStartResponse> {
    const jobId = `job-seed-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const now = new Date().toISOString();

    const initialStatus: SolverStatusSnapshot = {
      jobId,
      state: 'QUEUED',
      stageLabel: 'Queued in Development Seed solver adapter (awaiting validation)',
      progressPercent: null,
      supportsProgressPercent: false,
      supportsCancellation: true,
      startedAt: now,
      updatedAt: now,
      domains: createIdleDomains(),
      infeasibility: null,
      errorMessage: null,
    };

    const job: InternalSeedJob = {
      jobId,
      request,
      status: initialStatus,
      result: null,
      cancelled: false,
      timers: [],
    };
    this.jobs.set(jobId, job);

    const scheduleStep = (delay: number, fn: () => void) => {
      const handle = setTimeout(() => {
        if (!job.cancelled) fn();
      }, delay);
      job.timers.push(handle);
    };

    scheduleStep(this.stepDelayMs, () => {
      job.status = {
        ...job.status,
        state: 'VALIDATING',
        stageLabel: 'Validating student, room, faculty, TA, and mandatory policy prerequisites',
        updatedAt: new Date().toISOString(),
        domains: {
          timetable: { status: 'active', detail: 'Building conflict graph from active registrations' },
          classrooms: { status: 'active', detail: 'Verifying usable room & sick-room seat counts' },
          faculty: { status: 'active', detail: 'Checking designation quotas & leave dates' },
          teachingAssistants: { status: 'active', detail: 'Checking TA eligibility & ratio floor' },
        },
      };
    });

    scheduleStep(this.stepDelayMs * 2, () => {
      job.status = {
        ...job.status,
        state: 'RUNNING',
        stageLabel: 'Executing constraint-graph scheduling, seating interleaving & duty allocation',
        updatedAt: new Date().toISOString(),
        domains: {
          timetable: { status: 'active', detail: 'Coloring conflict graph into non-clashing slots' },
          classrooms: { status: 'active', detail: 'Allocating accessible & interleaved room seats' },
          faculty: { status: 'active', detail: 'Distributing regular & reserve invigilation duties' },
          teachingAssistants: { status: 'active', detail: 'Balancing TA shifts across peak slots' },
        },
      };
    });

    scheduleStep(this.stepDelayMs * 3, () => {
      job.status = {
        ...job.status,
        state: 'VALIDATING_RESULT',
        stageLabel: 'Auditing solved schedule independently against mandatory constraints',
        updatedAt: new Date().toISOString(),
      };
    });

    scheduleStep(this.stepDelayMs * 4, () => {
      try {
        const ds = this.getDataset();
        const selectedDeptSet = new Set(request.selectedDepartmentIds);
        const scopedCourses =
          selectedDeptSet.size > 0
            ? ds.courses.filter((c) => selectedDeptSet.has(c.departmentId))
            : ds.courses;
        const scopedCourseIds = new Set(scopedCourses.map((c) => c.id));
        const scopedRegistrations = ds.registrations.filter((r) =>
          scopedCourseIds.has(r.courseId)
        );

        const pipelineInput: SchedulingInput = {
          examinationId: request.examinationId,
          mode: 'development-seed',
          students: ds.students,
          courses: scopedCourses,
          registrations: scopedRegistrations,
          rooms: ds.rooms,
          seats: ds.seats,
          slots: request.slots.length > 0 ? request.slots : ds.slots,
          faculty: ds.faculty,
          teachingAssistants: ds.teachingAssistants,
          policy: request.policy,
        };

        const output = runSchedulingPipeline(pipelineInput);
        job.result = output;

        const infeasibility = diagnoseScheduleInfeasibility({
          output,
          courses: scopedCourses,
          registrations: scopedRegistrations,
          rooms: ds.rooms,
          faculty: ds.faculty,
          teachingAssistants: ds.teachingAssistants,
          slots: pipelineInput.slots,
          policy: request.policy,
        });

        if (infeasibility) {
          job.status = {
            ...job.status,
            state: 'INFEASIBLE',
            stageLabel: 'Solver terminated: constraints infeasible under current capacity or policy',
            updatedAt: new Date().toISOString(),
            infeasibility,
            domains: {
              timetable: {
                status: output.timetable.unscheduledCourseIds.length > 0 ? 'blocked' : 'passed',
                detail: `${output.timetable.entries.length} placed · ${output.timetable.unscheduledCourseIds.length} unscheduled`,
              },
              classrooms: {
                status:
                  output.validationReport.capacityOverflowCount > 0 ||
                  output.validationReport.accessibilityUnmetCount > 0
                    ? 'blocked'
                    : 'passed',
                detail: `${output.roomAllocations.length} room-slots audited`,
              },
              faculty: {
                status: output.facultyAssignments.length > 0 ? 'passed' : 'warning',
                detail: `${output.facultyAssignments.length} invigilation assignments`,
              },
              teachingAssistants: {
                status: output.taAssignments.length > 0 ? 'passed' : 'warning',
                detail: `${output.taAssignments.length} TA shifts allocated`,
              },
            },
          };
          return;
        }

        const hasWarnings = output.validationReport.softWarningsCount > 0;
        job.status = {
          ...job.status,
          state: 'COMPLETED',
          stageLabel: 'Schedule generated and independently validated with zero hard violations',
          updatedAt: new Date().toISOString(),
          infeasibility: null,
          domains: {
            timetable: {
              status: output.validationReport.gapViolationsCount > 0 ? 'warning' : 'passed',
              detail: `${output.timetable.entries.length} courses · 0 student clashes`,
            },
            classrooms: {
              status: output.validationReport.adjacencyConflictsCount > 0 ? 'warning' : 'passed',
              detail: `${output.roomAllocations.length} room-slots · ${output.validationReport.averageRoomUtilization}% avg util`,
            },
            faculty: {
              status: 'passed',
              detail: `${output.facultyAssignments.length} duties within designation quotas`,
            },
            teachingAssistants: {
              status: 'passed',
              detail: `${output.taAssignments.length} balanced hall & escort shifts`,
            },
          },
        };
        if (hasWarnings) {
          job.status.stageLabel = `Completed with 0 hard violations and ${output.validationReport.softWarningsCount} soft optimization notice(s)`;
        }
      } catch (err) {
        job.status = {
          ...job.status,
          state: 'FAILED',
          stageLabel: 'Execution halted due to internal solver error',
          updatedAt: new Date().toISOString(),
          errorMessage: err instanceof Error ? err.message : 'Unexpected solver failure',
          domains: {
            timetable: { status: 'blocked', detail: 'Solver aborted' },
            classrooms: { status: 'blocked', detail: 'Solver aborted' },
            faculty: { status: 'blocked', detail: 'Solver aborted' },
            teachingAssistants: { status: 'blocked', detail: 'Solver aborted' },
          },
        };
      }
    });

    return { jobId, initialStatus };
  }

  async getGenerationStatus(jobId: string): Promise<SolverStatusSnapshot> {
    const job = this.jobs.get(jobId);
    if (!job) {
      throw new SolverAdapterError(`Unknown generation job ID: ${jobId}`, 404, `/scheduling/jobs/${jobId}`);
    }
    return {
      ...job.status,
      domains: { ...job.status.domains },
    };
  }

  async getGenerationResult(jobId: string): Promise<SchedulingOutput> {
    const job = this.jobs.get(jobId);
    if (!job) {
      throw new SolverAdapterError(`Unknown generation job ID: ${jobId}`, 404, `/scheduling/jobs/${jobId}/result`);
    }
    if (!job.result) {
      throw new SolverAdapterError(
        `Result not available for job ${jobId} in state ${job.status.state}`,
        409,
        `/scheduling/jobs/${jobId}/result`
      );
    }
    return job.result;
  }

  async cancelGeneration(jobId: string): Promise<SolverStatusSnapshot> {
    const job = this.jobs.get(jobId);
    if (!job) {
      throw new SolverAdapterError(`Unknown generation job ID: ${jobId}`, 404, `/scheduling/jobs/${jobId}/cancel`);
    }
    if (
      job.status.state === 'COMPLETED' ||
      job.status.state === 'INFEASIBLE' ||
      job.status.state === 'FAILED'
    ) {
      return this.getGenerationStatus(jobId);
    }
    job.cancelled = true;
    for (const t of job.timers) clearTimeout(t);
    job.timers = [];
    job.status = {
      ...job.status,
      state: 'CANCELLED',
      stageLabel: 'Generation cancelled by authorized coordinator; active schedule untouched',
      updatedAt: new Date().toISOString(),
      domains: {
        timetable: { status: 'idle', detail: 'Cancelled before completion' },
        classrooms: { status: 'idle', detail: 'Cancelled before completion' },
        faculty: { status: 'idle', detail: 'Cancelled before completion' },
        teachingAssistants: { status: 'idle', detail: 'Cancelled before completion' },
      },
    };
    return this.getGenerationStatus(jobId);
  }
}

export function createSolverAdapter(params: {
  mode: DataMode;
  baseUrl: string;
  getLocalDataset: () => LocalSeedDatasetSnapshot;
  stepDelayMs?: number;
}): SolverAdapter {
  if (params.mode === 'live-api') {
    return new BackendHttpSolverAdapter(params.baseUrl);
  }
  return new DevelopmentSeedSolverAdapter(params.getLocalDataset, params.stepDelayMs);
}

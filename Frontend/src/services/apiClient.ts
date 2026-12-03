import type {
  ApiClientConfig,
  CalendarPolicyConfig,
  Course,
  DataMode,
  Department,
  Faculty,
  Institution,
  Policy,
  Registration,
  Room,
  Seat,
  Semester,
  Student,
  TeachingAssistant,
} from '../types/domain';
import type { SchedulingInput, SchedulingOutput } from '../utils/schedulerEngine';
import { runSchedulingPipeline } from '../utils/schedulerEngine';
import type { ImportEntityType } from '../utils/institutionalDataLogic';

export type ApiErrorCode =
  | 'NETWORK_ERROR'
  | 'TIMEOUT'
  | 'ABORTED'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT_DUPLICATE'
  | 'VALIDATION_ERROR'
  | 'SOLVER_INFEASIBLE'
  | 'PARTIAL_IMPORT'
  | 'RATE_LIMITED'
  | 'SERVER_ERROR'
  | 'MODE_MISMATCH';

export interface ApiFieldError {
  field: string;
  message: string;
}

export class ApiAdapterError extends Error {
  readonly statusCode: number;
  readonly endpoint: string;
  readonly mode: DataMode;
  readonly code: ApiErrorCode;
  readonly fieldErrors: ApiFieldError[];
  readonly retryAfterSeconds?: number;

  constructor(
    message: string,
    statusCode: number,
    endpoint: string,
    mode: DataMode,
    options?: {
      code?: ApiErrorCode;
      fieldErrors?: ApiFieldError[];
      retryAfterSeconds?: number;
    }
  ) {
    super(message);
    this.name = 'ApiAdapterError';
    this.statusCode = statusCode;
    this.endpoint = endpoint;
    this.mode = mode;
    this.code = options?.code ?? mapHttpStatusToErrorCode(statusCode);
    this.fieldErrors = options?.fieldErrors ?? [];
    this.retryAfterSeconds = options?.retryAfterSeconds;
  }
}

export function mapHttpStatusToErrorCode(status: number): ApiErrorCode {
  if (status === 0) return 'NETWORK_ERROR';
  if (status === 401) return 'UNAUTHORIZED';
  if (status === 403) return 'FORBIDDEN';
  if (status === 404) return 'NOT_FOUND';
  if (status === 409) return 'CONFLICT_DUPLICATE';
  if (status === 422 || status === 400) return 'VALIDATION_ERROR';
  if (status === 429) return 'RATE_LIMITED';
  if (status >= 500) return 'SERVER_ERROR';
  return 'SERVER_ERROR';
}

function isApiErrorCode(code: string): code is ApiErrorCode {
  return [
    'NETWORK_ERROR',
    'TIMEOUT',
    'ABORTED',
    'UNAUTHORIZED',
    'FORBIDDEN',
    'NOT_FOUND',
    'CONFLICT_DUPLICATE',
    'VALIDATION_ERROR',
    'SOLVER_INFEASIBLE',
    'PARTIAL_IMPORT',
    'RATE_LIMITED',
    'SERVER_ERROR',
    'MODE_MISMATCH',
  ].includes(code);
}

export interface PaginatedQuery {
  page?: number;
  limit?: number;
  search?: string;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
  filters?: Record<string, string | number | boolean | undefined>;
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface DashboardStats {
  generated_at: string;
  semester_id: number | null;
  department_scope: number[] | null;
  counts: {
    departments: number;
    students: number;
    courses: number;
    registrations: number;
    faculty: number;
    teaching_assistants: number;
    rooms: number;
    examination_sessions: number;
    schedule_versions: number;
  };
  schedule: {
    version_id: number | null;
    version_number: number | null;
    status: string | null;
    validation_status: string | null;
    latest_run_id: number | null;
    latest_run_status: string | null;
  };
  validation: {
    status: 'VALID' | 'INVALID' | 'PENDING' | 'NOT_RUN';
    checks_run: number;
    violation_count: number;
  };
  resource_utilization: {
    assigned_seats: number;
    assigned_capacity: number;
    utilization_percent: number | null;
  };
}

interface RoomApiResponse {
  id: number;
  code: string;
  building: string;
  floor: number;
  rows: number;
  cols: number;
  regular_capacity: number;
  is_ground_floor: boolean;
  is_accessible: boolean;
  is_sick_room: boolean;
  is_active: boolean;
  version: number;
}

export interface ScheduleVersionPublishResponse {
  id: number;
  status: string;
  is_locked: boolean;
  published_at: string | null;
}

export interface RoomLayoutResponse {
  roomId: string;
  rows: number;
  columns: number;
  capacity: number;
  configured: boolean;
  seats: Seat[];
}

export interface ImportJobResponse {
  id: number;
  entity_type: string;
  filename: string;
  status: string;
  total_rows: number;
  imported_rows: number;
  errors_json: Array<Record<string, unknown>>;
  created_at: string;
}

function mapRoomResponse(room: RoomApiResponse): Room {
  return {
    id: String(room.id),
    code: room.code,
    name: room.code,
    building: room.building,
    floor: room.floor + 1,
    isGroundFloor: room.is_ground_floor,
    rows: room.rows,
    columns: room.cols,
    capacity: room.regular_capacity,
    accessible: room.is_accessible,
    isSickRoom: room.is_sick_room,
    available: room.is_active,
  };
}

export function buildQueryString(query?: PaginatedQuery): string {
  if (!query) return '';
  const params = new URLSearchParams();
  if (query.page !== undefined) params.set('page', String(query.page));
  if (query.limit !== undefined) params.set('page_size', String(query.limit));
  if (query.search) params.set('search', query.search.trim());
  if (query.sortBy) params.set('sortBy', query.sortBy);
  if (query.sortOrder) params.set('sortOrder', query.sortOrder);
  if (query.filters) {
    for (const [k, v] of Object.entries(query.filters)) {
      if (v !== undefined && v !== '' && v !== 'all') {
        params.set(k, String(v));
      }
    }
  }
  const str = params.toString();
  return str ? `?${str}` : '';
}

function resolveEnvApiBaseUrl(): string {
  try {
    const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    const configured = metaEnv?.VITE_API_BASE_URL?.trim();
    if (configured) return configured.replace(/\/+$/, '');
  } catch {
    // Fallback when evaluated outside Vite ESM environment (e.g., node:test)
  }
  return 'http://localhost:8000/api/v1';
}

export const DEFAULT_API_BASE_URL = resolveEnvApiBaseUrl();

export function sanitizeBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return DEFAULT_API_BASE_URL;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('Invalid protocol');
    }
    return trimmed;
  } catch {
    throw new ApiAdapterError(
      'Backend API URL must be a valid http:// or https:// endpoint.',
      400,
      trimmed,
      'live-api',
      { code: 'VALIDATION_ERROR' }
    );
  }
}

export interface RequestOptions extends Omit<RequestInit, 'signal'> {
  signal?: AbortSignal;
  timeoutMs?: number;
}

export class ExamSyncApiClient {
  private config: ApiClientConfig;
  private onUnauthorizedHook: ((err: ApiAdapterError) => void) | null = null;
  private accessToken: string | null = null;
  private refreshInFlight: Promise<boolean> | null = null;

  constructor(config?: Partial<ApiClientConfig>) {
    this.config = {
      baseUrl: config?.baseUrl ?? DEFAULT_API_BASE_URL,
      mode: config?.mode ?? 'development-seed',
      timeoutMs: config?.timeoutMs ?? 10000,
    };
  }

  getConfig(): ApiClientConfig {
    return { ...this.config };
  }

  setMode(mode: DataMode): void {
    this.config.mode = mode;
  }

  setBaseUrl(baseUrl: string): void {
    this.config.baseUrl = sanitizeBaseUrl(baseUrl);
  }

  setUnauthorizedHandler(handler: ((err: ApiAdapterError) => void) | null): void {
    this.onUnauthorizedHook = handler;
  }

  setAccessToken(token: string | null): void {
    this.accessToken = token;
  }

  getAccessToken(): string | null {
    return this.accessToken;
  }

  private async refreshAccessToken(signal: AbortSignal): Promise<boolean> {
    if (!this.refreshInFlight) {
      this.refreshInFlight = (async () => {
        const response = await fetch(`${this.config.baseUrl}/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
          signal,
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'ExamSync-UI',
          },
        });
        if (!response.ok) {
          this.accessToken = null;
          return false;
        }
        const tokens = (await response.json()) as { access_token?: string };
        if (!tokens.access_token) {
          throw new Error('Backend refresh response did not include an access token.');
        }
        this.accessToken = tokens.access_token;
        return true;
      })().finally(() => {
        this.refreshInFlight = null;
      });
    }
    return this.refreshInFlight;
  }

  async requestJson<T>(path: string, init?: RequestOptions): Promise<T> {
    if (this.config.mode === 'development-seed') {
      throw new ApiAdapterError(
        'Direct HTTP call attempted while development-seed adapter is active.',
        400,
        path,
        this.config.mode,
        { code: 'MODE_MISMATCH' }
      );
    }

    const controller = new AbortController();
    const timeoutMs = init?.timeoutMs ?? this.config.timeoutMs;
    let timedOut = false;

    const externalSignal = init?.signal;
    const onExternalAbort = () => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) {
        controller.abort();
      } else {
        externalSignal.addEventListener('abort', onExternalAbort, { once: true });
      }
    }

    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);

    const url = `${this.config.baseUrl}${path.startsWith('/') ? path : `/${path}`}`;

    try {
      const requestHeaders = () => ({
        ...(typeof FormData !== 'undefined' && init?.body instanceof FormData
          ? {}
          : { 'Content-Type': 'application/json' }),
        'X-Requested-With': 'ExamSync-UI',
        ...(this.accessToken ? { Authorization: `Bearer ${this.accessToken}` } : {}),
        ...(init?.headers ?? {}),
      });
      const sendRequest = () =>
        fetch(url, {
          ...init,
          credentials: 'include',
          signal: controller.signal,
          headers: requestHeaders(),
        });
      let response = await sendRequest();
      if (
        response.status === 401 &&
        this.accessToken &&
        !path.endsWith('/auth/refresh') &&
        (await this.refreshAccessToken(controller.signal))
      ) {
        response = await sendRequest();
      }

      if (!response.ok) {
        const retryHeader = response.headers.get('Retry-After');
        const retryAfterSeconds = retryHeader ? Number(retryHeader) : undefined;
        let payloadMessage = `Backend responded with HTTP ${response.status} (${response.statusText})`;
        let fieldErrors: ApiFieldError[] = [];
        let explicitCode: ApiErrorCode | undefined;

        try {
          const body = (await response.json()) as {
            message?: string;
            error?: string | { code?: string; message?: string; details?: unknown };
            code?: ApiErrorCode;
            errors?: ApiFieldError[];
          };
          const nestedError = typeof body.error === 'object' ? body.error : undefined;
          if (body.message || typeof body.error === 'string' || nestedError?.message) {
            payloadMessage =
              body.message ??
              (typeof body.error === 'string' ? body.error : nestedError?.message) ??
              payloadMessage;
          }
          if (Array.isArray(body.errors)) {
            fieldErrors = body.errors;
          } else if (Array.isArray(nestedError?.details)) {
            fieldErrors = nestedError.details.map((detail) => {
              const issue = detail as { loc?: unknown[]; msg?: string };
              return {
                field: Array.isArray(issue.loc) ? issue.loc.slice(1).join('.') : '',
                message: issue.msg ?? 'Invalid value',
              };
            });
          }
          const code = body.code ?? nestedError?.code;
          if (code && isApiErrorCode(code)) {
            explicitCode = code;
          }
        } catch {
          // Response body was not JSON
        }

        const apiErr = new ApiAdapterError(payloadMessage, response.status, url, 'live-api', {
          code: explicitCode ?? mapHttpStatusToErrorCode(response.status),
          fieldErrors,
          retryAfterSeconds: Number.isFinite(retryAfterSeconds) ? retryAfterSeconds : undefined,
        });

        if (response.status === 401 && this.onUnauthorizedHook) {
          this.accessToken = null;
          this.onUnauthorizedHook(apiErr);
        }
        throw apiErr;
      }

      if (response.status === 204) {
        return undefined as T;
      }
      return (await response.json()) as T;
    } catch (err) {
      if (err instanceof ApiAdapterError) throw err;

      if (err instanceof Error && err.name === 'AbortError') {
        if (timedOut) {
          throw new ApiAdapterError(
            `Request to ${path} timed out after ${timeoutMs}ms.`,
            408,
            url,
            'live-api',
            { code: 'TIMEOUT' }
          );
        }
        throw new ApiAdapterError('Request was cancelled.', 0, url, 'live-api', {
          code: 'ABORTED',
        });
      }

      const msg = err instanceof Error ? err.message : 'Network connection failed';
      throw new ApiAdapterError(
        `Live API unreachable at ${url}: ${msg}. Switch explicitly to Development Seed mode or start the backend server.`,
        0,
        url,
        'live-api',
        { code: 'NETWORK_ERROR' }
      );
    } finally {
      clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    }
  }

  private async requestList<T>(path: string, signal?: AbortSignal): Promise<T[]> {
    const response = await this.requestJson<T[] | { items: T[] }>(path, { signal });
    if (Array.isArray(response)) return response;
    if (response && Array.isArray(response.items)) return response.items;
    throw new ApiAdapterError(
      'Backend returned an invalid list response.',
      502,
      `${this.config.baseUrl}${path}`,
      this.config.mode,
      { code: 'SERVER_ERROR' }
    );
  }

  async checkHealth(signal?: AbortSignal): Promise<{
    status: string;
    timestamp: string;
    baseUrl: string;
    databaseConnected?: boolean;
    optimizerConnected?: boolean;
  }> {
    if (this.config.mode === 'development-seed') {
      return {
        status: 'development-seed-adapter',
        timestamp: new Date().toISOString(),
        baseUrl: this.config.baseUrl,
      };
    }
    return this.requestJson('/health', { signal });
  }

  async fetchDashboardStats(signal?: AbortSignal): Promise<DashboardStats> {
    return this.requestJson<DashboardStats>('/dashboard/stats', { signal });
  }

  async fetchInstitution(signal?: AbortSignal): Promise<Institution> {
    return this.requestJson<Institution>('/institution', { signal });
  }

  async updatePolicy(policy: Policy): Promise<Policy> {
    if (this.config.mode === 'development-seed') return policy;
    return this.requestJson<Policy>('/policies/active', {
      method: 'PUT',
      body: JSON.stringify(policy),
    });
  }

  async fetchPolicyVersions(signal?: AbortSignal): Promise<Policy[]> {
    return this.requestJson<Policy[]>('/policies/versions', { signal });
  }

  async savePolicyDraft(policy: Policy): Promise<Policy> {
    if (this.config.mode === 'development-seed') return policy;
    return this.requestJson<Policy>('/policies/draft', {
      method: 'PUT',
      body: JSON.stringify(policy),
    });
  }

  async publishPolicy(policy: Policy): Promise<Policy> {
    if (this.config.mode === 'development-seed') return policy;
    return this.requestJson<Policy>('/policies/publish', {
      method: 'POST',
      body: JSON.stringify(policy),
    });
  }

  async updateExaminationCalendar(
    examinationId: string,
    calendar: CalendarPolicyConfig
  ): Promise<CalendarPolicyConfig> {
    if (this.config.mode === 'development-seed') return calendar;
    return this.requestJson<CalendarPolicyConfig>(
      `/examinations/${encodeURIComponent(examinationId)}/calendar`,
      {
        method: 'PUT',
        body: JSON.stringify(calendar),
      }
    );
  }

  // Departments
  async fetchDepartments(query?: PaginatedQuery, signal?: AbortSignal): Promise<Department[]> {
    return this.requestList<Department>(`/departments${buildQueryString(query)}`, signal);
  }
  async createDepartment(dept: Department): Promise<Department> {
    if (this.config.mode === 'development-seed') return dept;
    return this.requestJson<Department>('/departments', {
      method: 'POST',
      body: JSON.stringify(dept),
    });
  }
  async updateDepartment(id: string, patch: Partial<Department>): Promise<Department> {
    if (this.config.mode === 'development-seed') return { id, ...patch } as Department;
    return this.requestJson<Department>(`/departments/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  }
  async deleteDepartment(id: string): Promise<{ deleted: boolean; id: string }> {
    if (this.config.mode === 'development-seed') return { deleted: true, id };
    return this.requestJson<{ deleted: boolean; id: string }>(
      `/departments/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    );
  }

  // Semesters
  async fetchSemesters(query?: PaginatedQuery, signal?: AbortSignal): Promise<Semester[]> {
    return this.requestList<Semester>(`/semesters${buildQueryString(query)}`, signal);
  }
  async createSemester(semester: Semester): Promise<Semester> {
    if (this.config.mode === 'development-seed') return semester;
    return this.requestJson<Semester>('/semesters', {
      method: 'POST',
      body: JSON.stringify(semester),
    });
  }

  // Students
  async fetchStudents(query?: PaginatedQuery, signal?: AbortSignal): Promise<Student[]> {
    return this.requestList<Student>(`/students${buildQueryString(query)}`, signal);
  }
  async createStudent(student: Student): Promise<Student> {
    if (this.config.mode === 'development-seed') return student;
    return this.requestJson<Student>('/students', {
      method: 'POST',
      body: JSON.stringify(student),
    });
  }
  async updateStudent(id: string, patch: Partial<Student>): Promise<Student> {
    if (this.config.mode === 'development-seed') return { id, ...patch } as Student;
    return this.requestJson<Student>(`/students/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  }
  async deleteStudent(id: string): Promise<{ deleted: boolean; id: string }> {
    if (this.config.mode === 'development-seed') return { deleted: true, id };
    return this.requestJson<{ deleted: boolean; id: string }>(
      `/students/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    );
  }

  // Courses
  async fetchCourses(query?: PaginatedQuery, signal?: AbortSignal): Promise<Course[]> {
    return this.requestList<Course>(`/courses${buildQueryString(query)}`, signal);
  }
  async createCourse(course: Course): Promise<Course> {
    if (this.config.mode === 'development-seed') return course;
    return this.requestJson<Course>('/courses', {
      method: 'POST',
      body: JSON.stringify(course),
    });
  }
  async deleteCourse(id: string): Promise<{ deleted: boolean; id: string }> {
    if (this.config.mode === 'development-seed') return { deleted: true, id };
    return this.requestJson<{ deleted: boolean; id: string }>(
      `/courses/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    );
  }

  // Registrations
  async fetchRegistrations(query?: PaginatedQuery, signal?: AbortSignal): Promise<Registration[]> {
    return this.requestList<Registration>(`/registrations${buildQueryString(query)}`, signal);
  }
  async createRegistration(reg: Registration): Promise<Registration> {
    if (this.config.mode === 'development-seed') return reg;
    return this.requestJson<Registration>('/registrations', {
      method: 'POST',
      body: JSON.stringify(reg),
    });
  }
  async verifyRegistration(id: string, verified: boolean): Promise<Registration> {
    if (this.config.mode === 'development-seed') return { id, verified } as Registration;
    return this.requestJson<Registration>(`/registrations/${encodeURIComponent(id)}/verify`, {
      method: 'PATCH',
      body: JSON.stringify({ verified }),
    });
  }
  async deleteRegistration(id: string): Promise<{ deleted: boolean; id: string }> {
    if (this.config.mode === 'development-seed') return { deleted: true, id };
    return this.requestJson<{ deleted: boolean; id: string }>(
      `/registrations/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    );
  }

  // Faculty & Teaching Assistants
  async fetchFaculty(query?: PaginatedQuery, signal?: AbortSignal): Promise<Faculty[]> {
    return this.requestList<Faculty>(`/faculty${buildQueryString(query)}`, signal);
  }
  async updateFaculty(id: string, patch: Partial<Faculty>): Promise<Faculty> {
    if (this.config.mode === 'development-seed') return { id, ...patch } as Faculty;
    return this.requestJson<Faculty>(`/faculty/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  }
  async fetchTeachingAssistants(
    query?: PaginatedQuery,
    signal?: AbortSignal
  ): Promise<TeachingAssistant[]> {
    return this.requestList<TeachingAssistant>(`/tas${buildQueryString(query)}`, signal);
  }
  async updateTeachingAssistant(
    id: string,
    patch: Partial<TeachingAssistant>
  ): Promise<TeachingAssistant> {
    if (this.config.mode === 'development-seed') return { id, ...patch } as TeachingAssistant;
    return this.requestJson<TeachingAssistant>(
      `/teaching-assistants/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }
    );
  }

  // Rooms & Seat Layout
  async fetchRooms(query?: PaginatedQuery, signal?: AbortSignal): Promise<Room[]> {
    if (this.config.mode === 'development-seed') {
      return [];
    }
    const rooms = await this.requestList<RoomApiResponse>(
      `/rooms${buildQueryString(query)}`,
      signal
    );
    return rooms.map(mapRoomResponse);
  }
  async createRoom(input: {
    code: string;
    building: string;
    floor: number;
    rows: number;
    cols: number;
    regular_capacity: number;
    is_ground_floor: boolean;
    is_accessible: boolean;
    is_sick_room: boolean;
  }): Promise<Room> {
    const room = await this.requestJson<RoomApiResponse>('/rooms', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    return mapRoomResponse(room);
  }
  async fetchRoomLayout(roomId: string, signal?: AbortSignal): Promise<RoomLayoutResponse> {
    return this.requestJson<RoomLayoutResponse>(
      `/rooms/${encodeURIComponent(roomId)}/layout`,
      { signal }
    );
  }
  async publishScheduleVersion(versionId: number): Promise<ScheduleVersionPublishResponse> {
    return this.requestJson<ScheduleVersionPublishResponse>(
      `/schedule-versions/${versionId}/publish`,
      { method: 'POST' }
    );
  }
  async updateRoomLayout(
    roomId: string,
    rows: number,
    columns: number,
    seats: Seat[]
  ): Promise<RoomLayoutResponse> {
    if (this.config.mode === 'development-seed') {
      return {
        roomId,
        rows,
        columns,
        capacity: seats.filter((s) => s.usable).length,
        configured: true,
        seats,
      };
    }
    return this.requestJson<RoomLayoutResponse>(
      `/rooms/${encodeURIComponent(roomId)}/layout`,
      {
        method: 'PUT',
        body: JSON.stringify({ rows, columns, seats }),
      }
    );
  }

  // Bulk Import
  async bulkImportEntity<T>(
    entity: ImportEntityType,
    records: T[]
  ): Promise<{ imported: number; failedCount?: number; entity: ImportEntityType }> {
    if (this.config.mode === 'development-seed') {
      return { imported: records.length, failedCount: 0, entity };
    }
    return this.requestJson<{ imported: number; failedCount?: number; entity: ImportEntityType }>(
      `/imports/${encodeURIComponent(entity)}`,
      {
        method: 'POST',
        body: JSON.stringify({ records }),
      }
    );
  }

  async uploadImportFile(entity: string, file: File): Promise<ImportJobResponse> {
    if (this.config.mode === 'development-seed') {
      throw new ApiAdapterError(
        'File uploads use the backend import service and are unavailable in Development Seed mode.',
        400,
        `/imports/${entity}`,
        this.config.mode,
        { code: 'MODE_MISMATCH' }
      );
    }
    const formData = new FormData();
    formData.append('file', file, file.name);
    return this.requestJson<ImportJobResponse>(`/imports/${encodeURIComponent(entity)}`, {
      method: 'POST',
      body: formData,
    });
  }

  async runScheduleGeneration(input: SchedulingInput): Promise<SchedulingOutput> {
    if (this.config.mode === 'development-seed') {
      return runSchedulingPipeline(input);
    }
    return this.requestJson<SchedulingOutput>('/scheduling/generate', {
      method: 'POST',
      body: JSON.stringify({
        examinationId: input.examinationId,
        policy: input.policy,
      }),
    });
  }
}

export const apiClient = new ExamSyncApiClient();

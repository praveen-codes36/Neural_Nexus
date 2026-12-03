import type { AuthUser, DataMode, Examination } from '../types/domain';
import { apiClient, ApiAdapterError } from './apiClient';
import type {
  IndependentValidationResult,
  ValidationCategoryCode,
  ValidationCheckStatus,
  ValidationDatasetContext,
} from '../utils/validationAnalysisLogic';
import {
  deriveCategoryStatus,
  runIndependentValidationAudit,
} from '../utils/validationAnalysisLogic';
import type {
  ScenarioDisruptionConfig,
  ScenarioRepairResponse,
} from '../utils/whatIfResilienceLogic';
import { executeLocalScenarioRepair } from '../utils/whatIfResilienceLogic';
import type {
  PublicPortalContext,
  PublicSeatLookupResponse,
} from '../utils/studentPortalLogic';
import { performLocalPublicSeatLookup } from '../utils/studentPortalLogic';

export interface LoginRequest {
  email: string;
  password: string;
}

interface BackendValidationReport {
  is_valid: boolean;
  status: string;
  checks_run: string[];
  violation_count: number;
  violations: Array<{
    rule: string;
    message: string;
    details: Record<string, unknown>;
  }>;
}

interface BackendValidationAttempt {
  id: number;
  report: BackendValidationReport;
  created_at: string;
}

const VALIDATION_GROUPS: Array<{
  code: ValidationCategoryCode;
  title: string;
  subtitle: string;
  check: string;
  route: string;
}> = [
  {
    code: 'A',
    title: 'Schedule Completeness & Window',
    subtitle: 'Exam assignments and active calendar bounds',
    check: 'EXAM_COMPLETENESS_AND_WINDOW',
    route: '/scheduling',
  },
  {
    code: 'B',
    title: 'Student Conflicts & Preparation Gaps',
    subtitle: 'Direct clashes and required preparation intervals',
    check: 'STUDENT_CONFLICTS_AND_GAPS',
    route: '/timetable',
  },
  {
    code: 'C',
    title: 'Seating, Capacity & Accessibility',
    subtitle: 'Seat capacity, accessibility and adjacency constraints',
    check: 'SEATING_CAPACITY_ACCESSIBILITY_ADJACENCY',
    route: '/seating',
  },
  {
    code: 'D',
    title: 'Faculty Duties & Quotas',
    subtitle: 'Faculty eligibility, availability and duty limits',
    check: 'FACULTY_DUTIES_QUOTAS_AVAILABILITY',
    route: '/duties',
  },
  {
    code: 'E',
    title: 'TA Staffing & Workload',
    subtitle: 'TA ratios, availability and workload balance',
    check: 'TA_RATIO_AVAILABILITY_BALANCE',
    route: '/duties',
  },
];

const OTHER_VALIDATION_CATEGORIES: Array<{
  code: ValidationCategoryCode;
  title: string;
  subtitle: string;
}> = [
  { code: 'F', title: 'Department Mixing', subtitle: 'Not reported by the backend validator' },
  { code: 'G', title: 'Standalone Availability', subtitle: 'Covered within staffing checks where applicable' },
  { code: 'H', title: 'Standalone Sick-Room Coverage', subtitle: 'Not reported as a separate backend check' },
];

function validationGroupForRule(rule: string): ValidationCategoryCode {
  if (rule.startsWith('EXAM') || rule.startsWith('COURSE')) return 'A';
  if (rule.startsWith('STUDENT') || rule.startsWith('GAP')) return 'B';
  if (
    rule.startsWith('SEAT')
    || rule.startsWith('CAPACITY')
    || rule.startsWith('ACCESS')
  ) return 'C';
  if (rule.startsWith('FACULTY')) return 'D';
  if (rule.startsWith('TA')) return 'E';
  return 'A';
}

function mapBackendValidation(
  report: BackendValidationReport,
  id: string,
  validatedAt: string
): IndependentValidationResult {
  const checks = VALIDATION_GROUPS
    .filter((group) => report.checks_run.includes(group.check))
    .map((group) => {
      const violations = report.violations.filter(
        (violation) => validationGroupForRule(violation.rule) === group.code
      );
      const status: ValidationCheckStatus = violations.length > 0 ? 'FAIL' : 'PASS';
      return {
        id: `${id}-${group.code}`,
        categoryCode: group.code,
        categoryTitle: group.title,
        constraintName: group.check.replaceAll('_', ' '),
        description: group.subtitle,
        status,
        affectedCount: violations.length,
        severity: 'mandatory' as const,
        lastValidatedAt: validatedAt,
        evidence: violations.map((violation) => `${violation.rule}: ${violation.message}`).join('\n')
          || 'Backend validation check completed with no reported violations.',
        affectedEntityLabels: violations.map(
          (violation) => `${violation.rule}: ${violation.message}`
        ),
        targetRoute: group.route,
      };
    });

  const allCategories = [...VALIDATION_GROUPS, ...OTHER_VALIDATION_CATEGORIES];
  const categories = allCategories.map((group) => {
    const categoryChecks = checks.filter((check) => check.categoryCode === group.code);
    const status = deriveCategoryStatus(categoryChecks.map((check) => check.status));
    return {
      code: group.code,
      title: group.title,
      subtitle: group.subtitle,
      status,
      totalChecks: categoryChecks.length,
      passedCount: categoryChecks.filter((check) => check.status === 'PASS').length,
      failedCount: categoryChecks.filter((check) => check.status === 'FAIL').length,
      warningCount: 0,
      notCheckedCount: categoryChecks.length === 0 ? 1 : 0,
      affectedRecordsCount: categoryChecks.reduce((sum, check) => sum + check.affectedCount, 0),
    };
  });
  const failed = checks.filter((check) => check.status === 'FAIL').length;
  const passed = checks.filter((check) => check.status === 'PASS').length;
  const notChecked = categories.filter((category) => category.status === 'NOT_CHECKED').length;

  return {
    id,
    validatedAt,
    sourceMode: 'live-api',
    overallStatus: report.is_valid ? 'PASS' : 'FAIL',
    categories,
    checks,
    diagnostics: [],
    graph: { nodes: [], edges: [], activeConflictCount: report.violation_count },
    counts: { passed, failed, warnings: 0, notChecked },
  };
}

export interface AuthSessionResponse {
  user: AuthUser;
  expiresAt?: string;
}

interface BackendTokenResponse {
  access_token: string;
}

interface BackendUserSummary {
  id: number;
  email: string;
  full_name: string;
  role: string;
  is_active: boolean;
}

function toAuthUser(user: BackendUserSummary): AuthUser {
  const role: AuthUser['role'] =
    user.role === 'SUPER_ADMIN' || user.role === 'COORDINATOR'
      ? 'admin'
      : user.role === 'DEPT_COORDINATOR'
        ? 'coordinator'
        : user.role === 'FACULTY'
          ? 'faculty'
          : 'viewer';
  return {
    id: String(user.id),
    name: user.full_name,
    email: user.email,
    role,
    designation: user.role.replaceAll('_', ' ').toLowerCase(),
  };
}

export const authService = {
  async login(
    credentials: LoginRequest,
    mode: DataMode,
    signal?: AbortSignal
  ): Promise<AuthSessionResponse> {
    if (mode === 'development-seed') {
      throw new ApiAdapterError(
        'Credential sign-in endpoint is only invoked in Live API mode.',
        400,
        '/auth/login',
        mode,
        { code: 'MODE_MISMATCH' }
      );
    }
    const tokens = await apiClient.requestJson<BackendTokenResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(credentials),
      signal,
    });
    apiClient.setAccessToken(tokens.access_token);
    try {
      const user = await apiClient.requestJson<BackendUserSummary>('/auth/me', { signal });
      return { user: toAuthUser(user) };
    } catch (error) {
      apiClient.setAccessToken(null);
      throw error;
    }
  },

  async restoreSession(mode: DataMode, signal?: AbortSignal): Promise<AuthSessionResponse | null> {
    if (mode === 'development-seed') {
      return null;
    }
    try {
      const tokens = await apiClient.requestJson<BackendTokenResponse>('/auth/refresh', {
        method: 'POST',
        signal,
      });
      apiClient.setAccessToken(tokens.access_token);
      const user = await apiClient.requestJson<BackendUserSummary>('/auth/me', { signal });
      return { user: toAuthUser(user) };
    } catch (err) {
      apiClient.setAccessToken(null);
      if (err instanceof ApiAdapterError && err.statusCode === 401) {
        return null;
      }
      throw err;
    }
  },

  async logout(mode: DataMode): Promise<void> {
    if (mode === 'development-seed') {
      apiClient.setAccessToken(null);
      return;
    }
    try {
      await apiClient.requestJson<void>('/auth/logout', { method: 'POST' });
    } finally {
      apiClient.setAccessToken(null);
    }
  },
};

export const validationService = {
  async runValidation(
    params: {
      scheduleVersionId: number | null;
      examinationId: string;
      mode: DataMode;
      localContext: ValidationDatasetContext;
    },
    signal?: AbortSignal
  ): Promise<IndependentValidationResult> {
    if (params.mode === 'live-api') {
      if (params.scheduleVersionId === null) {
        throw new ApiAdapterError(
          'Generate or select a persisted schedule version before running backend validation.',
          409,
          '/schedule-versions',
          params.mode,
          { code: 'CONFLICT_DUPLICATE' }
        );
      }
      const report = await apiClient.requestJson<BackendValidationReport>(
        `/schedule-versions/${params.scheduleVersionId}/validate`,
        { method: 'POST', signal }
      );
      return mapBackendValidation(report, `version-${params.scheduleVersionId}`, new Date().toISOString());
    }
    return runIndependentValidationAudit(params.localContext);
  },

  async fetchValidationHistory(
    scheduleVersionId: number,
    mode: DataMode,
    signal?: AbortSignal
  ): Promise<IndependentValidationResult[]> {
    if (mode === 'live-api') {
      const history = await apiClient.requestJson<{
        items: BackendValidationAttempt[];
      }>(
        `/schedule-versions/${scheduleVersionId}/validations?page=1&page_size=12`,
        { signal }
      );
      return history.items.map((attempt) =>
        mapBackendValidation(attempt.report, `attempt-${attempt.id}`, attempt.created_at)
      );
    }
    return [];
  },
};

export const scenarioService = {
  async repairScenario(
    params: {
      examinationId: string;
      disruption: ScenarioDisruptionConfig;
      mode: DataMode;
      localContext?: Parameters<typeof executeLocalScenarioRepair>[0]['context'];
    },
    signal?: AbortSignal
  ): Promise<ScenarioRepairResponse> {
    if (params.mode === 'live-api') {
      // Strictly call backend repair service — never fabricate local repair in live-api mode
      return apiClient.requestJson<ScenarioRepairResponse>('/scenarios/repair', {
        method: 'POST',
        body: JSON.stringify({
          examinationId: params.examinationId,
          disruption: params.disruption,
        }),
        signal,
        timeoutMs: 25000,
      });
    }
    if (!params.localContext) {
      throw new ApiAdapterError(
        'Local scenario context missing for Development Seed repair.',
        400,
        '/scenarios/repair',
        'development-seed',
        { code: 'VALIDATION_ERROR' }
      );
    }
    return executeLocalScenarioRepair({
      disruption: params.disruption,
      context: params.localContext,
    });
  },
};

export const publicPortalService = {
  async lookupSeat(
    params: {
      rollNumber: string;
      institutionCode?: string;
      dateOfBirth?: string;
      verificationCode?: string;
      mode: DataMode;
      localContext?: PublicPortalContext;
    },
    signal?: AbortSignal
  ): Promise<PublicSeatLookupResponse> {
    const cleanRoll = params.rollNumber.trim().toUpperCase();
    if (params.mode === 'live-api') {
      return apiClient.requestJson<PublicSeatLookupResponse>(
        '/public/seat-lookup',
        {
          method: 'POST',
          body: JSON.stringify({
            rollNumber: cleanRoll,
            institutionCode: params.institutionCode,
            dateOfBirth: params.dateOfBirth,
            verificationCode: params.verificationCode,
          }),
          signal,
        }
      );
    }
    if (!params.localContext) {
      throw new ApiAdapterError(
        'Development seed context missing for seat lookup.',
        500,
        '/public/seat-lookup',
        'development-seed'
      );
    }
    return performLocalPublicSeatLookup({
      rollNumber: cleanRoll,
      institutionCode: params.institutionCode,
      context: params.localContext,
    });
  },
};

export const examinationService = {
  async updatePublicationStatus(
    examinationId: string,
    status: Examination['status'],
    mode: DataMode
  ): Promise<{ examinationId: string; status: Examination['status'] }> {
    if (mode === 'development-seed') {
      return { examinationId, status };
    }
    return apiClient.requestJson<{ examinationId: string; status: Examination['status'] }>(
      `/examinations/${encodeURIComponent(examinationId)}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }
    );
  },
};

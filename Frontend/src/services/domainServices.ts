import type { AuthUser, DataMode, Examination } from '../types/domain';
import { apiClient, ApiAdapterError } from './apiClient';
import type {
  IndependentValidationResult,
  ValidationDatasetContext,
} from '../utils/validationAnalysisLogic';
import { runIndependentValidationAudit } from '../utils/validationAnalysisLogic';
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
      examinationId: string;
      mode: DataMode;
      localContext: ValidationDatasetContext;
    },
    signal?: AbortSignal
  ): Promise<IndependentValidationResult> {
    if (params.mode === 'live-api') {
      // Strictly rely on backend validation API in live-api mode — never spoof local PASS
      return apiClient.requestJson<IndependentValidationResult>(
        `/examinations/${encodeURIComponent(params.examinationId)}/validate`,
        { method: 'POST', signal }
      );
    }
    return runIndependentValidationAudit(params.localContext);
  },

  async fetchValidationHistory(
    examinationId: string,
    mode: DataMode,
    signal?: AbortSignal
  ): Promise<IndependentValidationResult[]> {
    if (mode === 'live-api') {
      return apiClient.requestJson<IndependentValidationResult[]>(
        `/examinations/${encodeURIComponent(examinationId)}/validations`,
        { signal }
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

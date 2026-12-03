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
    return apiClient.requestJson<AuthSessionResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(credentials),
      signal,
    });
  },

  async restoreSession(mode: DataMode, signal?: AbortSignal): Promise<AuthSessionResponse | null> {
    if (mode === 'development-seed') {
      return null;
    }
    try {
      return await apiClient.requestJson<AuthSessionResponse>('/auth/me', {
        method: 'GET',
        signal,
      });
    } catch (err) {
      if (err instanceof ApiAdapterError && err.statusCode === 401) {
        return null;
      }
      throw err;
    }
  },

  async logout(mode: DataMode): Promise<void> {
    if (mode === 'development-seed') return;
    await apiClient.requestJson<void>('/auth/logout', { method: 'POST' });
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
      mode: DataMode;
      localContext?: PublicPortalContext;
    },
    signal?: AbortSignal
  ): Promise<PublicSeatLookupResponse> {
    const cleanRoll = params.rollNumber.trim().toUpperCase();
    if (params.mode === 'live-api') {
      const qs = new URLSearchParams({ rollNumber: cleanRoll });
      if (params.institutionCode) qs.set('institutionCode', params.institutionCode);
      return apiClient.requestJson<PublicSeatLookupResponse>(
        `/public/seat-lookup?${qs.toString()}`,
        { method: 'GET', signal }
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

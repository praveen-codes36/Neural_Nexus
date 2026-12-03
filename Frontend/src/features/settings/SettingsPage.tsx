import { useState } from 'react';
import { RotateCcw, Server } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Panel } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { useTranslation } from '../../hooks/useTranslation';
import { apiClient } from '../../services/apiClient';
import { useActivityStore } from '../../store/useActivityStore';
import { useAuthStore } from '../../store/useAuthStore';
import { useExaminationStore } from '../../store/useExaminationStore';
import { useInstitutionalStore } from '../../store/useInstitutionalStore';
import { useResourceStore } from '../../store/useResourceStore';
import { useUiStore } from '../../store/useUiStore';

export function SettingsPage() {
  const { language, setLanguage } = useTranslation();
  const { dataMode, setDataMode, apiBaseUrl, setApiBaseUrl } = useAuthStore();
  const { highContrast, toggleHighContrast, fontSize, setFontSize, reduceMotion, toggleReduceMotion, pushToast, openConfirmDialog } =
    useUiStore();
  const resetResourcesToSeed = useResourceStore((s) => s.resetResourcesToSeed);
  const resetInstitutionalSeed = useInstitutionalStore((s) => s.resetInstitutionalSeed);
  const resetPolicy = useExaminationStore((s) => s.resetPolicy);
  const { recordActivity, setProbeResult, markSynced } = useActivityStore();

  const [urlInput, setUrlInput] = useState(apiBaseUrl);
  const [healthStatus, setHealthStatus] = useState<string | null>(null);
  const [checkingHealth, setCheckingHealth] = useState(false);

  const handleSaveApi = async () => {
    setCheckingHealth(true);
    setHealthStatus(null);
    try {
      setApiBaseUrl(urlInput);
      const res = await apiClient.checkHealth();
      setHealthStatus(`Adapter reachable: ${res.status} (${res.baseUrl})`);
      if (dataMode === 'live-api') {
        setProbeResult({
          checkedAt: new Date().toISOString(),
          reachable: true,
          databaseConnected: typeof res.databaseConnected === 'boolean' ? res.databaseConnected : null,
          optimizerConnected: typeof res.optimizerConnected === 'boolean' ? res.optimizerConnected : null,
          detail: `Connected (${res.status})`,
        });
        markSynced(res.timestamp);
      }
      pushToast({ title: 'API configuration updated', variant: 'success' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Health check failed';
      setHealthStatus(msg);
      setProbeResult({
        checkedAt: new Date().toISOString(),
        reachable: false,
        databaseConnected: false,
        optimizerConnected: false,
        detail: msg,
      });
      pushToast({ title: 'Live API unreachable', description: msg, variant: 'error' });
    } finally {
      setCheckingHealth(false);
    }
  };

  const handleResetAll = () => {
    openConfirmDialog({
      title: 'Reset to Development Seed Dataset?',
      description: 'Restores the 8 departments, 4 semesters, 600 students, 161 courses, 40 faculty, 23 TAs, and 7 rooms to initial deterministic values.',
      confirmLabel: 'Reset Dataset',
      cancelLabel: 'Cancel',
      destructive: true,
      onConfirm: () => {
        resetInstitutionalSeed();
        resetResourcesToSeed();
        resetPolicy();
        recordActivity({
          category: 'dataset-import',
          title: 'Restored development seed dataset',
          detail: 'Institutional, resource, and policy stores reset to baseline seed',
          targetRoute: '/dashboard',
        });
        pushToast({ title: 'Development seed dataset restored', variant: 'info' });
      },
    });
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-display font-bold text-[#0B2545]">
          Platform Settings & Data Adapter
        </h1>
        <p className="text-xs text-[#64748B] mt-1">
          Configure backend API endpoint, development seed adapter, language, and accessibility preferences.
        </p>
      </div>

      <Panel
        title="Backend API & Adapter Mode"
        subtitle="Explicitly toggle between local synthetic seed and live Node.js/Express/MongoDB backend"
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setDataMode('development-seed')}
              className={`px-4 py-2 text-xs font-semibold rounded-md border cursor-pointer ${
                dataMode === 'development-seed'
                  ? 'bg-[#0B2545] text-white border-[#0B2545]'
                  : 'bg-white text-[#0B2545] border-[#E2E8F0]'
              }`}
            >
              Development Seed Adapter (Synthetic Data)
            </button>
            <button
              type="button"
              onClick={() => setDataMode('live-api')}
              className={`px-4 py-2 text-xs font-semibold rounded-md border cursor-pointer ${
                dataMode === 'live-api'
                  ? 'bg-[#2E8B57] text-white border-[#2E8B57]'
                  : 'bg-white text-[#0B2545] border-[#E2E8F0]'
              }`}
            >
              Live Backend API Mode
            </button>
          </div>

          <div className="flex flex-wrap items-end gap-3 max-w-xl">
            <div className="flex-1 min-w-[260px]">
              <Input
                label="Backend Base URL"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                helperText="Default: http://localhost:5000/api/v1"
              />
            </div>
            <Button type="button" variant="outline" loading={checkingHealth} onClick={handleSaveApi}>
              <Server className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Test & Save Endpoint</span>
            </Button>
          </div>

          {healthStatus && (
            <p className="text-xs font-mono bg-[#F4F6F9] border border-[#E2E8F0] rounded p-3 text-[#0B2545]">
              {healthStatus}
            </p>
          )}
        </div>
      </Panel>

      <Panel title="Display, Language & Accessibility">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-sm">
          <div className="space-y-3">
            <p className="text-xs font-semibold text-[#0B2545]">Interface Language</p>
            <div className="flex gap-2">
              <Button type="button" variant={language === 'en' ? 'primary' : 'outline'} size="sm" onClick={() => setLanguage('en')}>
                English
              </Button>
              <Button type="button" variant={language === 'hi' ? 'primary' : 'outline'} size="sm" onClick={() => setLanguage('hi')}>
                हिन्दी (Devanagari)
              </Button>
            </div>
          </div>

          <div className="space-y-3">
            <p className="text-xs font-semibold text-[#0B2545]">Typography Scale</p>
            <div className="flex gap-2">
              {(['sm', 'md', 'lg'] as const).map((sz) => (
                <Button
                  key={sz}
                  type="button"
                  variant={fontSize === sz ? 'primary' : 'outline'}
                  size="sm"
                  onClick={() => setFontSize(sz)}
                >
                  {sz === 'sm' ? 'Compact (14px)' : sz === 'md' ? 'Default (16px)' : 'Large (18px)'}
                </Button>
              ))}
            </div>
          </div>

          <label className="flex items-center justify-between border border-[#E2E8F0] rounded-md p-3 cursor-pointer">
            <div>
              <p className="text-xs font-semibold text-[#0B2545]">High-Contrast Mode</p>
              <p className="text-xs text-[#64748B]">Strengthens borders and text contrast across tables and forms.</p>
            </div>
            <input type="checkbox" checked={highContrast} onChange={toggleHighContrast} className="accent-[#0B2545]" />
          </label>

          <label className="flex items-center justify-between border border-[#E2E8F0] rounded-md p-3 cursor-pointer">
            <div>
              <p className="text-xs font-semibold text-[#0B2545]">Reduce Motion</p>
              <p className="text-xs text-[#64748B]">Switches 3D scene to static architectural cutaway and disables animations.</p>
            </div>
            <input type="checkbox" checked={reduceMotion} onChange={toggleReduceMotion} className="accent-[#0B2545]" />
          </label>
        </div>
      </Panel>

      <Panel title="Dataset Maintenance">
        <Button type="button" variant="outline" size="sm" onClick={handleResetAll}>
          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Reset Development Seed Dataset</span>
        </Button>
      </Panel>
    </div>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  Download,
  FileJson,
  HelpCircle,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Panel } from '../../components/ui/Card';
import { validationService } from '../../services/domainServices';
import { useAuthStore } from '../../store/useAuthStore';
import { useExaminationStore } from '../../store/useExaminationStore';
import { useInstitutionalStore } from '../../store/useInstitutionalStore';
import { useResourceStore } from '../../store/useResourceStore';
import { useSchedulingStore } from '../../store/useSchedulingStore';
import { useUiStore } from '../../store/useUiStore';
import { serializeToCsv } from '../../utils/csvJsonIO';
import { downloadTextFile } from '../../utils/downloadFile';
import {
  runIndependentValidationAudit,
  type IndependentValidationResult,
  type ValidationCategoryCode,
  type ValidationCheckStatus,
} from '../../utils/validationAnalysisLogic';
import { ConstraintGraphSvg } from './ConstraintGraphSvg';
import { InfeasibilityExplainerPanel } from './InfeasibilityExplainerPanel';

const STATUS_STYLE: Record<ValidationCheckStatus, { color: string; bg: string; label: string }> = {
  PASS: { color: '#166534', bg: '#F0FDF4', label: 'PASS' },
  FAIL: { color: '#991B1B', bg: '#FEF2F2', label: 'FAIL' },
  WARNING: { color: '#9A3412', bg: '#FFF7ED', label: 'WARNING' },
  NOT_CHECKED: { color: '#475569', bg: '#F8FAFC', label: 'NOT_CHECKED' },
};

export function ValidationPage() {
  const dataMode = useAuthStore((s) => s.dataMode);
  const departments = useInstitutionalStore((s) => s.departments);
  const { examination, slots, policy } = useExaminationStore();
  const { students, courses, registrations, rooms, seats, faculty, teachingAssistants } =
    useResourceStore();
  const {
    timetable,
    scheduleVersionId,
    roomAllocations,
    seatAllocations,
    facultyAssignments,
    taAssignments,
  } = useSchedulingStore();
  const pushToast = useUiStore((s) => s.pushToast);

  const [selectedCategory, setSelectedCategory] = useState<'ALL' | ValidationCategoryCode>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | ValidationCheckStatus>('ALL');
  const [liveAuditResult, setLiveAuditResult] = useState<IndependentValidationResult | null>(null);
  const [history, setHistory] = useState<IndependentValidationResult[]>([]);
  const [runningValidation, setRunningValidation] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const computedLocalAudit = useMemo(
    () =>
      runIndependentValidationAudit({
        mode: dataMode,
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
      }),
    [
      dataMode,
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
    ]
  );

  const activeAudit = dataMode === 'live-api' ? liveAuditResult : computedLocalAudit;

  useEffect(() => {
    if (dataMode === 'development-seed' && history.length === 0) {
      setHistory([computedLocalAudit]);
    }
  }, [dataMode, computedLocalAudit, history.length]);

  useEffect(() => {
    if (dataMode !== 'live-api') return;
    if (scheduleVersionId === null) {
      setLiveAuditResult(null);
      setHistory([]);
      setHistoryError(null);
      return;
    }
    const controller = new AbortController();
    setHistoryError(null);
    void validationService.fetchValidationHistory(
      scheduleVersionId,
      'live-api',
      controller.signal
    ).then((records) => {
      setHistory(records);
      setLiveAuditResult(records[0] ?? null);
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) {
        setHistoryError(error instanceof Error ? error.message : 'Unable to load persisted validation history.');
      }
    });
    return () => controller.abort();
  }, [dataMode, scheduleVersionId]);

  const handleRunIndependentValidation = async () => {
    setRunningValidation(true);
    setValidationError(null);
    const controller = new AbortController();
    try {
      const result = await validationService.runValidation(
        {
          scheduleVersionId,
          examinationId: examination.id,
          mode: dataMode,
          localContext: {
            mode: dataMode,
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
          },
        },
        controller.signal
      );
      if (dataMode === 'live-api') {
        setLiveAuditResult(result);
        if (scheduleVersionId !== null) {
          try {
            const persistedHistory = await validationService.fetchValidationHistory(
              scheduleVersionId,
              'live-api'
            );
            setHistory(persistedHistory);
            setHistoryError(null);
          } catch (error) {
            setHistoryError(
              error instanceof Error ? error.message : 'Validation completed, but history could not be refreshed.'
            );
          }
        }
      } else {
        setHistory((prev) => [result, ...prev].slice(0, 12));
      }
      pushToast({
        title: `Independent validation completed (${result.overallStatus})`,
        description: `${result.counts.passed} passed · ${result.counts.failed} failed · ${result.counts.warnings} warning(s)`,
        variant: result.counts.failed > 0 ? 'error' : result.counts.warnings > 0 ? 'warning' : 'success',
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Backend validation service failed or unreachable.';
      setValidationError(msg);
      pushToast({
        title: 'Validation request failed',
        description: msg,
        variant: 'error',
      });
    } finally {
      setRunningValidation(false);
    }
  };

  const filteredChecks = useMemo(() => {
    if (!activeAudit) return [];
    return activeAudit.checks.filter((chk) => {
      if (selectedCategory !== 'ALL' && chk.categoryCode !== selectedCategory) return false;
      if (statusFilter !== 'ALL' && chk.status !== statusFilter) return false;
      return true;
    });
  }, [activeAudit, selectedCategory, statusFilter]);

  const handleExportCsv = () => {
    if (!activeAudit) return;
    const csv = serializeToCsv(
      activeAudit.checks.map((c) => ({
        category: `${c.categoryCode}. ${c.categoryTitle}`,
        constraintName: c.constraintName,
        status: c.status,
        severity: c.severity,
        affectedCount: c.affectedCount,
        evidence: c.evidence,
        lastValidatedAt: c.lastValidatedAt,
      })),
      ['category', 'constraintName', 'status', 'severity', 'affectedCount', 'evidence', 'lastValidatedAt']
    );
    downloadTextFile('examsync-validation-audit.csv', csv, 'text/csv');
  };

  const handleExportJson = () => {
    if (!activeAudit) return;
    downloadTextFile(
      'examsync-validation-audit.json',
      JSON.stringify(activeAudit, null, 2),
      'application/json'
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-[#0B2545]">
            Examination Validation &amp; Infeasibility Centre
          </h1>
          <p className="text-xs text-[#64748B] mt-1 tabular-nums">
            {activeAudit
              ? `Source: ${dataMode === 'live-api' ? 'Live Backend Validation API' : 'Independent Seed Validator'} · Verified ${new Date(activeAudit.validatedAt).toLocaleString()} · ${activeAudit.counts.passed} PASS / ${activeAudit.counts.failed} FAIL / ${activeAudit.counts.warnings} WARNING / ${activeAudit.counts.notChecked} NOT_CHECKED`
              : 'Live API mode active — run backend validation to inspect authoritative constraint results.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleExportCsv}
            disabled={!activeAudit}
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Export CSV</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleExportJson}
            disabled={!activeAudit}
          >
            <FileJson className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Export JSON</span>
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            loading={runningValidation}
            disabled={dataMode === 'live-api' && scheduleVersionId === null}
            onClick={handleRunIndependentValidation}
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Run Independent Validation</span>
          </Button>
        </div>
      </div>

      {validationError && (
        <div
          role="alert"
          className="p-4 rounded-lg border border-[#C0392B]/30 bg-[#FEF2F2] text-xs text-[#991B1B] flex items-start gap-2.5"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <p className="font-semibold">Backend Validation Unavailable</p>
            <p className="mt-0.5">{validationError}</p>
          </div>
        </div>
      )}
      {historyError && (
        <div role="alert" className="p-3 rounded border border-[#F28C28]/40 bg-[#F28C28]/5 text-xs text-[#92400E]">
          Persisted validation history could not be loaded: {historyError}
        </div>
      )}

      {!activeAudit ? (
        <Panel
          title="Backend Validation Pending (NOT_CHECKED)"
          subtitle="Live Backend API mode does not spoof local validation results."
        >
          <p className="text-xs text-[#64748B] py-3">
            {scheduleVersionId === null
              ? 'Generate a schedule in Live API mode to create a persisted version that can be validated.'
              : <>Click <strong>Run Independent Validation</strong> to validate persisted schedule version {scheduleVersionId}.</>}
          </p>
        </Panel>
      ) : (
        <>
          {/* 8-Category Validation Dashboard */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {activeAudit.categories.map((cat) => {
              const st = STATUS_STYLE[cat.status];
              const isSelected = selectedCategory === cat.code;
              return (
                <button
                  key={cat.code}
                  type="button"
                  onClick={() =>
                    setSelectedCategory((prev) => (prev === cat.code ? 'ALL' : cat.code))
                  }
                  className={`text-left p-4 rounded-lg border transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-[#0B2545] bg-[#F8FAFC]'
                      : 'border-[#E2E8F0] bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-mono font-bold text-[#13315C]">
                      Category {cat.code}
                    </span>
                    <span
                      className="text-[11px] font-mono font-bold tabular-nums"
                      style={{ color: st.color }}
                    >
                      {st.label}
                    </span>
                  </div>
                  <p className="text-sm font-semibold text-[#0B2545] mt-1">{cat.title}</p>
                  <p className="text-[11px] text-[#64748B] mt-0.5">{cat.subtitle}</p>
                  <div className="mt-3 pt-2.5 border-t border-[#E2E8F0] flex items-center justify-between text-[11px] font-mono tabular-nums text-[#64748B]">
                    <span>
                      {cat.passedCount}/{cat.totalChecks} checks ok
                    </span>
                    <span>{cat.affectedRecordsCount} affected</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Detailed Constraint Verification Matrix */}
          <Panel
            title="Validation Results Matrix"
            subtitle="Mandatory constraints never downgrade silently; incomplete prerequisites remain NOT_CHECKED."
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Filter by category"
                  value={selectedCategory}
                  onChange={(e) =>
                    setSelectedCategory(e.target.value as 'ALL' | ValidationCategoryCode)
                  }
                  className="px-2.5 py-1.5 text-xs bg-white border border-[#E2E8F0] rounded-md text-[#0B2545]"
                >
                  <option value="ALL">All 8 Categories</option>
                  {activeAudit.categories.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code}. {c.title}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filter by validation status"
                  value={statusFilter}
                  onChange={(e) =>
                    setStatusFilter(e.target.value as 'ALL' | ValidationCheckStatus)
                  }
                  className="px-2.5 py-1.5 text-xs bg-white border border-[#E2E8F0] rounded-md text-[#0B2545]"
                >
                  <option value="ALL">All Statuses</option>
                  <option value="FAIL">FAIL</option>
                  <option value="WARNING">WARNING</option>
                  <option value="NOT_CHECKED">NOT_CHECKED</option>
                  <option value="PASS">PASS</option>
                </select>
              </div>
            }
            noPadding
          >
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B]">
                    <th className="py-2.5 px-4 font-semibold">Constraint</th>
                    <th className="py-2.5 px-3 font-semibold">Severity</th>
                    <th className="py-2.5 px-3 font-semibold">Status</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Affected</th>
                    <th className="py-2.5 px-4 font-semibold">Evidence &amp; Timestamp</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {filteredChecks.map((chk) => {
                    const st = STATUS_STYLE[chk.status];
                    return (
                      <tr key={chk.id} className="hover:bg-[#F8FAFC]">
                        <td className="py-3 px-4 align-top">
                          <p className="font-semibold text-[#0B2545]">
                            <span className="font-mono text-[#13315C] mr-1.5">
                              {chk.categoryCode}.
                            </span>
                            {chk.constraintName}
                          </p>
                          <p className="text-[11px] text-[#64748B] mt-0.5">{chk.description}</p>
                        </td>
                        <td className="py-3 px-3 align-top font-mono text-[11px] capitalize text-[#0B2545]">
                          {chk.severity}
                        </td>
                        <td className="py-3 px-3 align-top">
                          <span
                            className="inline-flex items-center gap-1 font-mono font-bold text-[11px]"
                            style={{ color: st.color }}
                          >
                            {chk.status === 'PASS' && <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />}
                            {chk.status === 'FAIL' && <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />}
                            {chk.status === 'WARNING' && <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />}
                            {chk.status === 'NOT_CHECKED' && <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />}
                            {st.label}
                          </span>
                        </td>
                        <td className="py-3 px-3 align-top text-right font-mono font-semibold tabular-nums text-[#0B2545]">
                          {chk.affectedCount}
                        </td>
                        <td className="py-3 px-4 align-top max-w-md">
                          <p className="text-[#0B2545]">{chk.evidence}</p>
                          {chk.affectedEntityLabels.length > 0 && (
                            <p className="text-[11px] font-mono text-[#64748B] mt-1 truncate">
                              {chk.affectedEntityLabels.join(' · ')}
                            </p>
                          )}
                          <p className="text-[10px] font-mono text-[#64748B] mt-1 tabular-nums">
                            Checked {new Date(chk.lastValidatedAt).toLocaleTimeString()}
                          </p>
                        </td>
                        <td className="py-3 px-4 align-top text-right whitespace-nowrap">
                          <Link
                            to={chk.targetRoute}
                            className="inline-flex items-center gap-1 font-semibold text-[#13315C] hover:underline"
                          >
                            <span>Inspect</span>
                            <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Panel>

          {/* Infeasibility Explainer & Fix Suggestions */}
          <Panel
            title="Infeasibility Explainer & Rule-Aware Remediation"
            subtitle="Deterministic shortage calculations and source dataset references without modifying mandatory rules"
          >
            <InfeasibilityExplainerPanel diagnostics={activeAudit.diagnostics} />
          </Panel>

          {/* Interactive SVG Constraint Graph */}
          <Panel
            title="Interactive Constraint Relationship Graph"
            subtitle={dataMode === 'live-api'
              ? 'The backend validation report does not include relationship edges; no graph is fabricated.'
              : 'Explore real links between policies (A–H), exams, student conflict edges, rooms, faculty, and TAs'}
          >
            <ConstraintGraphSvg graph={activeAudit.graph} />
          </Panel>

          {/* Validation Run History */}
          <Panel
            title="Validation Audit History"
            subtitle="Chronological record of validation audits executed in this workspace session"
          >
            {history.length === 0 ? (
              <p className="text-xs text-[#64748B]">No historical audits recorded yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse tabular-nums">
                  <thead>
                    <tr className="border-b border-[#E2E8F0] text-[#64748B]">
                      <th className="py-2 pr-4 font-semibold">Timestamp</th>
                      <th className="py-2 pr-4 font-semibold">Source</th>
                      <th className="py-2 pr-4 font-semibold">Overall</th>
                      <th className="py-2 pr-4 font-semibold text-right">Pass</th>
                      <th className="py-2 pr-4 font-semibold text-right">Fail</th>
                      <th className="py-2 pr-4 font-semibold text-right">Warn</th>
                      <th className="py-2 font-semibold text-right">Not Checked</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {history.map((item) => (
                      <tr key={item.id}>
                        <td className="py-2 pr-4 font-mono text-[#0B2545]">
                          {new Date(item.validatedAt).toLocaleString()}
                        </td>
                        <td className="py-2 pr-4 text-[#64748B]">
                          {item.sourceMode === 'live-api' ? 'Live API' : 'Development Seed'}
                        </td>
                        <td
                          className="py-2 pr-4 font-mono font-bold"
                          style={{ color: STATUS_STYLE[item.overallStatus].color }}
                        >
                          {item.overallStatus}
                        </td>
                        <td className="py-2 pr-4 text-right font-mono text-[#166534]">
                          {item.counts.passed}
                        </td>
                        <td className="py-2 pr-4 text-right font-mono text-[#991B1B]">
                          {item.counts.failed}
                        </td>
                        <td className="py-2 pr-4 text-right font-mono text-[#9A3412]">
                          {item.counts.warnings}
                        </td>
                        <td className="py-2 text-right font-mono text-[#475569]">
                          {item.counts.notChecked}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </>
      )}
    </div>
  );
}

import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowRight, CheckCircle2, Lock } from 'lucide-react';
import type { InfeasibilityDiagnosticItem } from '../../utils/validationAnalysisLogic';

interface InfeasibilityExplainerPanelProps {
  diagnostics: InfeasibilityDiagnosticItem[];
}

export function InfeasibilityExplainerPanel({ diagnostics }: InfeasibilityExplainerPanelProps) {
  if (diagnostics.length === 0) {
    return (
      <div className="flex items-start gap-3 p-4 rounded-lg border border-[#E2E8F0] bg-[#F0FDF4]/60 text-xs text-[#166534]">
        <CheckCircle2 className="w-5 h-5 text-[#2E8B57] shrink-0 mt-0.5" aria-hidden="true" />
        <div>
          <p className="font-semibold text-sm text-[#0B2545]">
            Zero Capacity Shortages or Unresolvable Infeasibilities
          </p>
          <p className="text-xs text-[#64748B] mt-0.5">
            Required room seats, slot windows, faculty invigilation quotas, and TA staffing ratios are satisfied under current active resources.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {diagnostics.map((diag) => (
        <div
          key={diag.id}
          className="border border-[#E2E8F0] rounded-lg bg-white p-5 space-y-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[#E2E8F0]">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-5 h-5 text-[#C0392B] shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <p className="text-xs font-mono text-[#C0392B] font-semibold">
                  Category {diag.categoryCode} · Infeasibility / Shortage Diagnostic
                </p>
                <h3 className="text-base font-semibold text-[#0B2545] mt-0.5">
                  {diag.affectedConstraint}
                </h3>
              </div>
            </div>
            {diag.isMandatoryPolicy && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0B2545]">
                <Lock className="w-3.5 h-3.5 text-[#13315C]" aria-hidden="true" />
                <span>Mandatory Policy (Protected from Auto-Relaxation)</span>
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 bg-[#F8FAFC] border border-[#E2E8F0] rounded-md p-3.5 text-xs tabular-nums">
            <div>
              <span className="text-[#64748B] block">Required</span>
              <span className="font-mono text-base font-bold text-[#0B2545]">
                {diag.requiredCount} {diag.unitLabel}
              </span>
            </div>
            <div>
              <span className="text-[#64748B] block">Available / Assigned</span>
              <span className="font-mono text-base font-bold text-[#13315C]">
                {diag.availableCount} {diag.unitLabel}
              </span>
            </div>
            <div>
              <span className="text-[#64748B] block">Exact Shortage</span>
              <span className="font-mono text-base font-bold text-[#C0392B]">
                -{diag.shortageCount} {diag.unitLabel}
              </span>
            </div>
          </div>

          <p className="text-sm text-[#0B2545] font-medium bg-[#FEF2F2]/60 border border-[#C0392B]/20 rounded px-3.5 py-2.5">
            {diag.calculationExplanation}
          </p>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div>
              <p className="font-semibold text-[#0B2545] mb-1">Related Exams &amp; Sessions</p>
              <ul className="space-y-1 text-[#64748B] font-mono">
                {diag.relatedExamsAndSessions.map((item) => (
                  <li key={item} className="truncate">• {item}</li>
                ))}
              </ul>
            </div>
            <div>
              <p className="font-semibold text-[#0B2545] mb-1">Relevant Departments</p>
              <p className="text-[#64748B] font-mono">
                {diag.relevantDepartments.join(', ') || 'Campus-wide'}
              </p>
            </div>
            <div>
              <p className="font-semibold text-[#0B2545] mb-1">Source Records Audited</p>
              <ul className="space-y-1 text-[#64748B]">
                {diag.sourceRecords.map((src) => (
                  <li key={src}>• {src}</li>
                ))}
              </ul>
            </div>
          </div>

          <div className="pt-3 border-t border-[#E2E8F0]">
            <p className="text-xs font-semibold text-[#0B2545] mb-2">
              Rule-Aware Remediation Options (Manual Coordinator Action Required)
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {diag.fixSuggestions.map((fix) => (
                <Link
                  key={fix.title}
                  to={fix.route}
                  className="flex items-start justify-between gap-3 p-3 border border-[#E2E8F0] rounded-md hover:border-[#13315C] hover:bg-[#F8FAFC] transition-colors"
                >
                  <div>
                    <p className="text-xs font-semibold text-[#0B2545]">{fix.title}</p>
                    <p className="text-[11px] text-[#64748B] mt-0.5">{fix.detail}</p>
                  </div>
                  <ArrowRight className="w-4 h-4 text-[#13315C] shrink-0 mt-0.5" aria-hidden="true" />
                </Link>
              ))}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

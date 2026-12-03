import { Link } from 'react-router-dom';
import { AlertOctagon, ArrowRight } from 'lucide-react';
import { Panel } from '../../components/ui/Card';
import type { InfeasibilityReport } from '../../services/solverAdapter';

interface InfeasibilityPanelProps {
  report: InfeasibilityReport;
}

export function InfeasibilityPanel({ report }: InfeasibilityPanelProps) {
  return (
    <Panel
      title="Schedule Infeasibility Diagnostics"
      subtitle="Solver could not produce a valid conflict-free schedule; no invalid timetable was published"
      actions={
        <span className="inline-flex items-center gap-1.5 text-xs font-mono font-semibold text-[#C0392B]">
          <AlertOctagon className="w-4 h-4" aria-hidden="true" />
          <span>INFEASIBLE</span>
        </span>
      }
      className="border-[#C0392B]/50"
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div className="border border-[#C0392B]/30 bg-red-50/50 rounded-md p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#C0392B]">
              Affected Constraint
            </p>
            <p className="font-semibold text-[#0B2545] mt-1">{report.affectedConstraint}</p>
          </div>
          <div className="border border-[#E2E8F0] bg-[#F8FAFC] rounded-md p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
              Available Capacity
            </p>
            <p className="font-mono font-semibold text-[#0B2545] mt-1 tabular-nums">
              {report.availableCapacity}
            </p>
          </div>
          <div className="border border-[#E2E8F0] bg-[#F8FAFC] rounded-md p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
              Required Capacity
            </p>
            <p className="font-mono font-semibold text-[#C0392B] mt-1 tabular-nums">
              {report.requiredCapacity}
            </p>
          </div>
        </div>

        <div className="text-xs space-y-1.5">
          <p className="font-semibold text-[#0B2545]">Diagnostic Explanation</p>
          <p className="text-[#64748B] leading-relaxed">{report.explanation}</p>
        </div>

        {report.relevantResources.length > 0 && (
          <div className="text-xs space-y-1.5">
            <p className="font-semibold text-[#0B2545]">Affected Resources & Entities</p>
            <ul className="list-disc pl-5 text-[#64748B] space-y-0.5 font-mono text-[11px]">
              {report.relevantResources.map((res, idx) => (
                <li key={`${res}-${idx}`}>{res}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="border-t border-[#E2E8F0] pt-4 space-y-2">
          <p className="text-xs font-semibold text-[#0B2545]">Suggested Administrative Actions</p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {report.suggestedActions.map((act) => (
              <Link
                key={act.label}
                to={act.route}
                className="border border-[#E2E8F0] hover:border-[#13315C] rounded-md p-3 flex items-center justify-between gap-3 transition-colors"
              >
                <div className="text-xs">
                  <p className="font-semibold text-[#0B2545]">{act.label}</p>
                  <p className="text-[#64748B] mt-0.5">{act.detail}</p>
                </div>
                <ArrowRight className="w-4 h-4 text-[#13315C] shrink-0" aria-hidden="true" />
              </Link>
            ))}
          </div>
        </div>
      </div>
    </Panel>
  );
}

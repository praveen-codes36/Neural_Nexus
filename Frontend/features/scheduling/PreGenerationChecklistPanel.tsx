import { Link } from 'react-router-dom';
import { AlertCircle, AlertTriangle, ArrowRight, CheckCircle2 } from 'lucide-react';
import { Panel } from '../../components/ui/Card';
import type { PreGenerationChecklistResult } from '../../utils/schedulingWorkspaceLogic';

interface PreGenerationChecklistPanelProps {
  checklist: PreGenerationChecklistResult;
}

export function PreGenerationChecklistPanel({
  checklist,
}: PreGenerationChecklistPanelProps) {
  return (
    <Panel
      title="Pre-Generation Readiness Checklist"
      subtitle="Mandatory prerequisites are verified before dispatching the solver; blockers prevent generation"
      actions={
        <div className="text-xs font-mono tabular-nums flex items-center gap-3">
          <span
            className={
              checklist.blockers.length > 0
                ? 'font-semibold text-[#C0392B]'
                : 'font-semibold text-[#2E8B57]'
            }
          >
            {checklist.blockers.length} Blocker(s)
          </span>
          <span className="text-[#64748B]">·</span>
          <span className="text-[#B45309] font-semibold">
            {checklist.warnings.length} Warning(s)
          </span>
          <span className="text-[#64748B]">·</span>
          <span className="text-[#2E8B57] font-semibold">
            {checklist.passed.length} Passed
          </span>
        </div>
      }
    >
      <div className="space-y-4">
        {checklist.blockers.length > 0 && (
          <div
            role="alert"
            className="border border-[#C0392B]/40 bg-red-50/70 rounded-md p-3.5 space-y-2.5"
          >
            <div className="flex items-center gap-2 text-xs font-semibold text-[#C0392B]">
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>
                Mandatory Blockers ({checklist.blockers.length}) — Generation Disabled Until Resolved
              </span>
            </div>
            <div className="divide-y divide-[#C0392B]/15">
              {checklist.blockers.map((item) => (
                <div
                  key={item.id}
                  className="py-2 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <p className="font-semibold text-[#0B2545]">
                      {item.title}: {item.summary}
                    </p>
                    <p className="text-[#64748B]">{item.detail}</p>
                  </div>
                  <Link
                    to={item.remediationRoute}
                    className="inline-flex items-center gap-1 font-semibold text-[#C0392B] hover:underline whitespace-nowrap shrink-0"
                  >
                    <span>{item.remediationLabel}</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </Link>
                </div>
              ))}
            </div>
          </div>
        )}

        {checklist.warnings.length > 0 && (
          <div className="border border-[#F28C28]/50 bg-amber-50/60 rounded-md p-3.5 space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#B45309]">
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Non-Blocking Advisories ({checklist.warnings.length})</span>
            </div>
            <div className="divide-y divide-[#F28C28]/20">
              {checklist.warnings.map((item) => (
                <div
                  key={item.id}
                  className="py-2 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <p className="font-semibold text-[#0B2545]">
                      {item.title}: {item.summary}
                    </p>
                    <p className="text-[#64748B]">{item.detail}</p>
                  </div>
                  <Link
                    to={item.remediationRoute}
                    className="inline-flex items-center gap-1 font-semibold text-[#13315C] hover:underline whitespace-nowrap shrink-0"
                  >
                    <span>{item.remediationLabel}</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </Link>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {checklist.passed.map((item) => (
            <div
              key={item.id}
              className="border border-[#E2E8F0] bg-[#F8FAFC] rounded-md px-3.5 py-2.5 text-xs space-y-1"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#0B2545]">
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#2E8B57] shrink-0" aria-hidden="true" />
                  <span>{item.title}</span>
                </span>
                <Link
                  to={item.remediationRoute}
                  className="text-[11px] font-medium text-[#13315C] hover:underline shrink-0"
                >
                  Open
                </Link>
              </div>
              <p className="text-[#0B2545] font-medium">{item.summary}</p>
              <p className="text-[11px] text-[#64748B]">{item.detail}</p>
            </div>
          ))}
        </div>
      </div>
    </Panel>
  );
}

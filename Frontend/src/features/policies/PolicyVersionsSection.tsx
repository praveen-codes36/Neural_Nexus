import { useMemo, useState } from 'react';
import { GitCompare, History, Lock } from 'lucide-react';
import { Panel } from '../../components/ui/Card';
import type { Policy } from '../../types/domain';
import { computePolicyDiff } from '../../utils/policyEngine';

interface PolicyVersionsSectionProps {
  activePolicy: Policy;
  workingPolicy: Policy;
  versions: Policy[];
  hasUnsavedChanges: boolean;
}

export function PolicyVersionsSection({
  activePolicy,
  workingPolicy,
  versions,
  hasUnsavedChanges,
}: PolicyVersionsSectionProps) {
  const comparableItems = useMemo(() => {
    const items: Array<{ key: string; label: string; policy: Policy }> = versions.map((v) => ({
      key: `v-${v.version}`,
      label: `v${v.version} (${v.status})`,
      policy: v,
    }));
    if (hasUnsavedChanges) {
      items.push({
        key: 'working-unsaved',
        label: 'Unsaved Working Configuration',
        policy: workingPolicy,
      });
    }
    return items;
  }, [versions, workingPolicy, hasUnsavedChanges]);

  const [leftKey, setLeftKey] = useState<string>(comparableItems[0]?.key ?? 'v-1.0.0');
  const [rightKey, setRightKey] = useState<string>(
    comparableItems[comparableItems.length - 1]?.key ?? 'v-1.0.0'
  );

  const leftPolicy =
    comparableItems.find((i) => i.key === leftKey)?.policy ?? activePolicy;
  const rightPolicy =
    comparableItems.find((i) => i.key === rightKey)?.policy ?? workingPolicy;

  const versionDiffs = useMemo(
    () => computePolicyDiff(leftPolicy, rightPolicy),
    [leftPolicy, rightPolicy]
  );

  return (
    <div className="space-y-6">
      <div className="border border-[#13315C]/25 bg-[#F4F6F9] rounded-lg p-4 flex items-start gap-3">
        <Lock className="w-4 h-4 text-[#0B2545] mt-0.5 shrink-0" aria-hidden="true" />
        <div className="text-xs text-[#0B2545] leading-relaxed">
          <p className="font-semibold">
            Immutable Run Snapshots — Historical Examination Runs Preserved
          </p>
          <p className="text-[#64748B] mt-0.5">
            Publishing a new policy version archives the prior version and applies only to subsequent schedule runs. Existing timetables, seating plans, and duty rosters retain their frozen policy version snapshot.
          </p>
        </div>
      </div>

      <Panel
        title="Policy Version Registry"
        subtitle="Audit metadata for published and archived institutional examination policies"
        noPadding
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#F4F6F9] text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                <th className="py-3 px-4">Policy ID</th>
                <th className="py-3 px-4">Version</th>
                <th className="py-3 px-4">Created By</th>
                <th className="py-3 px-4">Creation Date</th>
                <th className="py-3 px-4">Last Modified</th>
                <th className="py-3 px-4">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0] text-xs">
              {versions
                .slice()
                .reverse()
                .map((ver) => (
                  <tr key={`${ver.id}-${ver.version}`} className="bg-white hover:bg-[#F8FAFC]">
                    <td className="py-3 px-4 font-mono font-semibold text-[#0B2545]">
                      {ver.id}
                    </td>
                    <td className="py-3 px-4 font-mono font-semibold text-[#13315C]">
                      v{ver.version}
                    </td>
                    <td className="py-3 px-4 text-[#0B2545]">{ver.createdBy}</td>
                    <td className="py-3 px-4 font-mono text-[#64748B] tabular-nums">
                      {ver.createdAt.slice(0, 10)}
                    </td>
                    <td className="py-3 px-4 font-mono text-[#64748B] tabular-nums">
                      {ver.updatedAt.slice(0, 19).replace('T', ' ')}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-block px-2 py-0.5 text-[11px] font-semibold uppercase border rounded ${
                          ver.status === 'published'
                            ? 'bg-emerald-50 text-[#2E8B57] border-[#2E8B57]/30'
                            : ver.status === 'draft'
                            ? 'bg-amber-50 text-[#B45309] border-[#F28C28]/40'
                            : 'bg-slate-100 text-[#64748B] border-[#E2E8F0]'
                        }`}
                      >
                        {ver.status}
                      </span>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel
        title="Policy Change Comparison"
        subtitle="Compare any two policy versions or inspect pending unsaved modifications side-by-side"
        actions={<GitCompare className="w-4 h-4 text-[#13315C]" aria-hidden="true" />}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="compare-left-version"
                className="block text-xs font-semibold text-[#0B2545] mb-1.5"
              >
                Baseline Policy Version
              </label>
              <select
                id="compare-left-version"
                value={leftKey}
                onChange={(e) => setLeftKey(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white border border-[#E2E8F0] rounded-md text-[#0B2545]"
              >
                {comparableItems.map((item) => (
                  <option key={item.key} value={item.key}>
                    {item.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="compare-right-version"
                className="block text-xs font-semibold text-[#0B2545] mb-1.5"
              >
                Target Policy Version / Working State
              </label>
              <select
                id="compare-right-version"
                value={rightKey}
                onChange={(e) => setRightKey(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-white border border-[#E2E8F0] rounded-md text-[#0B2545]"
              >
                {comparableItems.map((item) => (
                  <option key={item.key} value={item.key}>
                    {item.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {versionDiffs.length === 0 ? (
            <p className="text-xs text-[#64748B] border border-[#E2E8F0] rounded-md p-4 bg-[#F8FAFC]">
              No configuration differences between the selected policy states.
            </p>
          ) : (
            <div className="overflow-x-auto border border-[#E2E8F0] rounded-md">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#E2E8F0] bg-[#F4F6F9] text-[11px] font-semibold uppercase text-[#64748B]">
                    <th className="py-2.5 px-3">Section</th>
                    <th className="py-2.5 px-3">Parameter</th>
                    <th className="py-2.5 px-3">Before</th>
                    <th className="py-2.5 px-3">After</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {versionDiffs.map((d) => (
                    <tr key={d.fieldPath} className="bg-white">
                      <td className="py-2.5 px-3 font-medium text-[#64748B]">{d.section}</td>
                      <td className="py-2.5 px-3 font-semibold text-[#0B2545]">{d.label}</td>
                      <td className="py-2.5 px-3 font-mono text-[#C0392B]">{d.before}</td>
                      <td className="py-2.5 px-3 font-mono text-[#2E8B57] font-semibold">
                        {d.after}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Panel>

      <Panel
        title="Policy Change History Log"
        subtitle="Chronological record of published versions and draft checkpoints"
        actions={<History className="w-4 h-4 text-[#13315C]" aria-hidden="true" />}
      >
        <div className="divide-y divide-[#E2E8F0] border border-[#E2E8F0] rounded-md">
          {activePolicy.changeHistory
            .slice()
            .reverse()
            .map((entry, idx) => (
              <div key={`${entry.version}-${idx}`} className="px-4 py-3 bg-white text-xs space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-semibold text-[#0B2545]">
                      v{entry.version}
                    </span>
                    <span className="uppercase text-[10px] font-semibold px-1.5 py-0.5 border border-[#E2E8F0] rounded text-[#13315C] bg-[#F4F6F9]">
                      {entry.action}
                    </span>
                    <span className="font-medium text-[#0B2545]">{entry.summary}</span>
                  </div>
                  <span className="font-mono text-[11px] text-[#64748B] tabular-nums">
                    {entry.author} · {entry.timestamp.slice(0, 19).replace('T', ' ')}
                  </span>
                </div>
                {entry.diffs.length > 0 && (
                  <p className="text-[11px] text-[#64748B]">
                    Modified fields: {entry.diffs.map((d) => d.label).join(', ')}
                  </p>
                )}
              </div>
            ))}
        </div>
      </Panel>
    </div>
  );
}

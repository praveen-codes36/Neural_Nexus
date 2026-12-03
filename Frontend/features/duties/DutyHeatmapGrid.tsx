import { useMemo, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Panel } from '../../components/ui/Card';
import type { Department, ExaminationSlot } from '../../types/domain';
import {
  buildDutyHeatmapMatrix,
  type FacultyWorkloadSummary,
  type TaWorkloadSummary,
} from '../../utils/dutyRosterLogic';

interface DutyHeatmapGridProps {
  slots: ExaminationSlot[];
  departments: Department[];
  facultySummaries: FacultyWorkloadSummary[];
  taSummaries: TaWorkloadSummary[];
}

export function DutyHeatmapGrid({
  slots,
  departments,
  facultySummaries,
  taSummaries,
}: DutyHeatmapGridProps) {
  const [cadreFilter, setCadreFilter] = useState<'all' | 'Faculty' | 'TA'>('all');
  const [deptFilter, setDeptFilter] = useState<string>('all');
  const [query, setQuery] = useState('');

  const { dates, rows } = useMemo(
    () =>
      buildDutyHeatmapMatrix({
        slots,
        facultySummaries,
        taSummaries,
      }),
    [slots, facultySummaries, taSummaries]
  );

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (cadreFilter !== 'all' && r.cadre !== cadreFilter) return false;
      if (deptFilter !== 'all' && r.deptCode !== deptFilter) return false;
      if (
        q &&
        !r.personName.toLowerCase().includes(q) &&
        !r.personCode.toLowerCase().includes(q) &&
        !r.deptCode.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [rows, cadreFilter, deptFilter, query]);

  return (
    <Panel
      title="Invigilation & TA Calendar Duty Heatmap"
      subtitle="Daily FN/AN session breakdown, reserve duties, and consecutive same-day shift warnings"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            aria-label="Filter heatmap personnel"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search person..."
            className="px-2.5 py-1 text-xs bg-white border border-[#E2E8F0] rounded text-[#0B2545] w-40"
          />
          <select
            aria-label="Filter heatmap cadre"
            value={cadreFilter}
            onChange={(e) => setCadreFilter(e.target.value as 'all' | 'Faculty' | 'TA')}
            className="px-2.5 py-1 text-xs bg-white border border-[#E2E8F0] rounded text-[#0B2545]"
          >
            <option value="all">All Cadres</option>
            <option value="Faculty">Faculty</option>
            <option value="TA">Teaching Assistants</option>
          </select>
          <select
            aria-label="Filter heatmap department"
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            className="px-2.5 py-1 text-xs bg-white border border-[#E2E8F0] rounded text-[#0B2545]"
          >
            <option value="all">All Departments</option>
            {departments.map((d) => (
              <option key={d.id} value={d.code}>
                {d.code} — {d.name}
              </option>
            ))}
          </select>
        </div>
      }
    >
      <div className="mb-3 flex flex-wrap items-center gap-4 text-[11px] text-[#64748B]">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-sm bg-[#DBEAFE] border border-[#2563EB] inline-block" />
          <span>1 Shift (FN or AN)</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-sm bg-[#FEF3C7] border border-[#D97706] inline-block" />
          <span>Reserve Duty (R)</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-sm bg-[#FEE2E2] border border-[#C0392B] inline-block" />
          <span>Consecutive FN+AN Warning</span>
        </span>
      </div>

      <div className="overflow-x-auto border border-[#E2E8F0] rounded-lg">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-[#F4F6F9] border-b border-[#E2E8F0]">
              <th className="px-3 py-2 font-semibold text-[#0B2545] sticky left-0 bg-[#F4F6F9] min-w-[200px]">
                Personnel ({filteredRows.length})
              </th>
              <th className="px-2.5 py-2 font-semibold text-[#0B2545] text-right">
                Total
              </th>
              {dates.map((d) => (
                <th
                  key={d.date}
                  className="px-2 py-2 font-mono text-[11px] text-[#0B2545] text-center min-w-[68px]"
                >
                  <div>D{d.dayIndex}</div>
                  <div className="text-[10px] text-[#64748B] font-normal">
                    {d.date.slice(5)}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E2E8F0]">
            {filteredRows.slice(0, 40).map((row) => (
              <tr key={row.personId} className="hover:bg-[#F8FAFC]">
                <td className="px-3 py-2 sticky left-0 bg-white border-r border-[#E2E8F0]">
                  <div className="font-medium text-[#0B2545] truncate max-w-[200px]">
                    {row.personName}
                  </div>
                  <div className="font-mono text-[10px] text-[#64748B]">
                    {row.personCode} · {row.cadre} · {row.deptCode}
                  </div>
                </td>
                <td className="px-2.5 py-2 text-right font-mono font-semibold text-[#0B2545] tabular-nums">
                  {row.totalDuties}
                </td>
                {dates.map((d) => {
                  const cell = row.cellsByDate.get(d.date);
                  const total = (cell?.fnCount ?? 0) + (cell?.anCount ?? 0);
                  let cellClass = 'bg-white text-slate-300';
                  if (cell?.hasConsecutiveWarning) {
                    cellClass = 'bg-[#FEE2E2] text-[#C0392B] border border-[#C0392B]/40 font-semibold';
                  } else if ((cell?.reserveCount ?? 0) > 0) {
                    cellClass = 'bg-[#FEF3C7] text-[#92400E] font-semibold';
                  } else if (total > 0) {
                    cellClass = 'bg-[#DBEAFE] text-[#1E3A8A] font-semibold';
                  }

                  const labelParts: string[] = [];
                  if (cell?.fnCount) labelParts.push(`FN:${cell.fnCount}`);
                  if (cell?.anCount) labelParts.push(`AN:${cell.anCount}`);
                  if (cell?.reserveCount) labelParts.push('R');

                  return (
                    <td key={d.date} className="p-1 text-center">
                      <div
                        title={`${row.personName} on ${d.date}: ${
                          labelParts.length > 0 ? labelParts.join(' · ') : 'No duty'
                        }`}
                        className={`rounded px-1 py-1 font-mono text-[10px] tabular-nums flex items-center justify-center gap-0.5 ${cellClass}`}
                      >
                        {total === 0 ? (
                          '—'
                        ) : (
                          <>
                            <span>{labelParts.join(' ')}</span>
                            {cell?.hasConsecutiveWarning && (
                              <AlertTriangle className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                            )}
                          </>
                        )}
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Panel } from '../../components/ui/Card';
import type {
  DepartmentGapSummary,
  SlotCongestionPoint,
} from '../../utils/preparationGapLogic';

interface DepartmentGapAnalysisProps {
  departmentSummaries: DepartmentGapSummary[];
  gapDistribution: Array<{ calendarDays: number; label: string; transitions: number }>;
  congestionPoints: SlotCongestionPoint[];
  hasExplicitPolicyScoringFormula: boolean;
}

export function DepartmentGapAnalysis({
  departmentSummaries,
  gapDistribution,
  congestionPoints,
  hasExplicitPolicyScoringFormula,
}: DepartmentGapAnalysisProps) {
  const deptChartData = departmentSummaries.map((d) => ({
    dept: d.deptCode,
    meanCalendarGap: d.meanCalendarGap ?? 0,
    tightStudents: d.tightGapStudentCount,
  }));

  return (
    <div className="space-y-4">
      {!hasExplicitPolicyScoringFormula && (
        <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg px-4 py-2.5 text-xs text-[#13315C]">
          Measurements display raw observed calendar-day gaps, full free days, and elapsed hours alongside institutional minimum-gap policy checks (no synthetic quality score is invented).
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Panel
          title="Inter-Exam Calendar Gap Histogram"
          subtitle="Distribution of consecutive student exam transitions by calendar-day spacing"
        >
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={gapDistribution}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#0B2545' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748B' }} />
                <Tooltip />
                <Bar
                  dataKey="transitions"
                  name="Exam Transitions"
                  fill="#13315C"
                  radius={[3, 3, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel
          title="Department Mean Calendar Gap & Tight Transitions"
          subtitle="Mean inter-exam spacing (days) and students below minimum gap threshold by department"
        >
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={deptChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="dept" tick={{ fontSize: 11, fill: '#0B2545' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748B' }} />
                <Tooltip />
                <Bar
                  dataKey="meanCalendarGap"
                  name="Mean Calendar Gap (Days)"
                  fill="#0F766E"
                  radius={[3, 3, 0, 0]}
                />
                <Bar
                  dataKey="tightStudents"
                  name="Tight-Transition Students"
                  fill="#F28C28"
                  radius={[3, 3, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>
      </div>

      {/* Examination Slot Congestion Chart */}
      <Panel
        title="Examination Slot Congestion"
        subtitle="Candidate volume and concurrent courses scheduled per examination slot"
      >
        <div className="h-60 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={congestionPoints}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
              <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#0B2545' }} />
              <YAxis tick={{ fontSize: 11, fill: '#64748B' }} />
              <Tooltip />
              <Bar
                dataKey="candidateCount"
                name="Candidates Scheduled"
                fill="#0B2545"
                radius={[3, 3, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Panel>

      {/* Department Summary Breakdown Table */}
      <Panel
        title="Department Preparation Gap Summary"
        subtitle="Observed minimum and mean spacing per department"
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-[#F4F6F9] border-b border-[#E2E8F0]">
                <th className="px-3 py-2 font-semibold text-[#0B2545]">Department</th>
                <th className="px-3 py-2 font-semibold text-[#0B2545] text-right">Students</th>
                <th className="px-3 py-2 font-semibold text-[#0B2545] text-right">
                  Scheduled Exams
                </th>
                <th className="px-3 py-2 font-semibold text-[#0B2545] text-right">
                  Min Calendar Gap
                </th>
                <th className="px-3 py-2 font-semibold text-[#0B2545] text-right">
                  Mean Calendar Gap
                </th>
                <th className="px-3 py-2 font-semibold text-[#0B2545] text-right">
                  Mean Hours Gap
                </th>
                <th className="px-3 py-2 font-semibold text-[#0B2545] text-right">
                  Tight-Gap Students
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0] tabular-nums font-mono">
              {departmentSummaries.map((d) => (
                <tr key={d.departmentId} className="hover:bg-[#F8FAFC]">
                  <td className="px-3 py-2 font-sans font-medium text-[#0B2545]">
                    {d.deptCode} — {d.deptName}
                  </td>
                  <td className="px-3 py-2 text-right">{d.studentCount}</td>
                  <td className="px-3 py-2 text-right">{d.scheduledExamCount}</td>
                  <td className="px-3 py-2 text-right">
                    {d.minCalendarGapObserved !== null ? `${d.minCalendarGapObserved}d` : '—'}
                  </td>
                  <td className="px-3 py-2 text-right">
                    {d.meanCalendarGap !== null ? `${d.meanCalendarGap}d` : '—'}
                  </td>
                  <td className="px-3 py-2 text-right">
                    {d.meanHoursBetweenExams !== null ? `${d.meanHoursBetweenExams}h` : '—'}
                  </td>
                  <td
                    className={`px-3 py-2 text-right font-semibold ${
                      d.tightGapStudentCount > 0 ? 'text-[#F28C28]' : 'text-[#2E8B57]'
                    }`}
                  >
                    {d.tightGapStudentCount}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}

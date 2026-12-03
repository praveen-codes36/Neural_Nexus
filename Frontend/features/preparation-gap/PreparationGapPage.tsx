import { useMemo, useState } from 'react';
import { DataTable, type ColumnDef } from '../../components/data-display/DataTable';
import { useExaminationStore } from '../../store/useExaminationStore';
import { useInstitutionalStore } from '../../store/useInstitutionalStore';
import { useResourceStore } from '../../store/useResourceStore';
import { useSchedulingStore } from '../../store/useSchedulingStore';
import {
  analyzeStudentPreparationGaps,
  type StudentPreparationAnalysis,
} from '../../utils/preparationGapLogic';
import { DepartmentGapAnalysis } from './DepartmentGapAnalysis';
import { StudentGapTimeline } from './StudentGapTimeline';

export function PreparationGapPage() {
  const students = useResourceStore((s) => s.students);
  const courses = useResourceStore((s) => s.courses);
  const registrations = useResourceStore((s) => s.registrations);
  const departments = useInstitutionalStore((s) => s.departments);
  const semesters = useInstitutionalStore((s) => s.semesters);
  const slots = useExaminationStore((s) => s.slots);
  const policy = useExaminationStore((s) => s.policy);
  const timetable = useSchedulingStore((s) => s.timetable);

  const analysis = useMemo(
    () =>
      analyzeStudentPreparationGaps({
        students,
        courses,
        departments,
        semesters,
        registrations,
        timetable,
        slots,
        policy,
      }),
    [students, courses, departments, semesters, registrations, timetable, slots, policy]
  );

  const [selectedStudentId, setSelectedStudentId] = useState<string>(
    analysis.studentAnalyses[0]?.student.id ?? ''
  );
  const [deptFilter, setDeptFilter] = useState<string>('all');
  const [onlyTight, setOnlyTight] = useState(false);

  const tightCount = useMemo(
    () => analysis.studentAnalyses.filter((a) => !a.meetsPolicyMinGap).length,
    [analysis.studentAnalyses]
  );

  const minObservedCalendarGap = useMemo(() => {
    const vals = analysis.studentAnalyses
      .map((a) => a.minCalendarDayGap)
      .filter((v): v is number => v !== null);
    return vals.length > 0 ? Math.min(...vals) : null;
  }, [analysis.studentAnalyses]);

  const filteredRows = useMemo(() => {
    return analysis.studentAnalyses
      .filter((a) => {
        if (deptFilter !== 'all' && a.deptCode !== deptFilter) return false;
        if (onlyTight && a.meetsPolicyMinGap) return false;
        return true;
      })
      .sort(
        (a, b) =>
          (a.minHoursBetweenExams ?? 9999) - (b.minHoursBetweenExams ?? 9999)
      );
  }, [analysis.studentAnalyses, deptFilter, onlyTight]);

  const columns: ColumnDef<StudentPreparationAnalysis>[] = [
    {
      key: 'roll',
      header: 'Roll Number',
      sortable: true,
      sortValue: (r) => r.student.rollNumber,
      render: (r) => (
        <span className="font-mono text-xs font-semibold text-[#13315C]">
          {r.student.rollNumber}
        </span>
      ),
    },
    {
      key: 'name',
      header: 'Student',
      render: (r) => (
        <div>
          <p className="font-medium text-xs text-[#0B2545]">{r.student.name}</p>
          <p className="text-[11px] text-[#64748B]">
            {r.deptCode} · {r.semesterName}
          </p>
        </div>
      ),
    },
    {
      key: 'exams',
      header: 'Exams',
      align: 'right',
      render: (r) => <span className="font-mono text-xs">{r.exams.length}</span>,
    },
    {
      key: 'calGap',
      header: 'Min Calendar Gap',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.minCalendarDayGap ?? 999,
      render: (r) => (
        <span className="font-mono text-xs">
          {r.minCalendarDayGap !== null ? `${r.minCalendarDayGap}d` : '—'}
        </span>
      ),
    },
    {
      key: 'freeDays',
      header: 'Min Free Days',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.minFullFreeDays ?? 999,
      render: (r) => (
        <span className="font-mono text-xs">
          {r.minFullFreeDays !== null ? `${r.minFullFreeDays}d` : '—'}
        </span>
      ),
    },
    {
      key: 'hours',
      header: 'Min Elapsed Hours',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.minHoursBetweenExams ?? 9999,
      render: (r) => (
        <span className="font-mono text-xs font-semibold text-[#0B2545]">
          {r.minHoursBetweenExams !== null ? `${r.minHoursBetweenExams}h` : '—'}
        </span>
      ),
    },
    {
      key: 'policy',
      header: 'Policy Check',
      render: (r) => (
        <span
          className={`text-xs font-semibold ${
            r.meetsPolicyMinGap ? 'text-[#2E8B57]' : 'text-[#F28C28]'
          }`}
        >
          {r.meetsPolicyMinGap ? 'Satisfies Policy' : 'Tight Transition'}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-display font-bold text-[#0B2545]">
          Preparation Gap Analyzer
        </h1>
        <p className="text-xs text-[#64748B] mt-1">
          Inspect student timelines, calendar-day spacing, full free days, elapsed hours between exams, and slot congestion across departments.
        </p>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-4 tabular-nums">
          <p className="text-[11px] font-medium text-[#64748B]">Students Analyzed</p>
          <p className="text-2xl font-bold font-mono text-[#0B2545] mt-1">
            {analysis.studentAnalyses.length}
          </p>
        </div>
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-4 tabular-nums">
          <p className="text-[11px] font-medium text-[#64748B]">
            Tight Transition Candidates
          </p>
          <p
            className={`text-2xl font-bold font-mono mt-1 ${
              tightCount > 0 ? 'text-[#F28C28]' : 'text-[#2E8B57]'
            }`}
          >
            {tightCount}
          </p>
        </div>
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-4 tabular-nums">
          <p className="text-[11px] font-medium text-[#64748B]">
            Shortest Calendar Gap Observed
          </p>
          <p className="text-2xl font-bold font-mono text-[#0B2545] mt-1">
            {minObservedCalendarGap !== null ? `${minObservedCalendarGap} day(s)` : 'N/A'}
          </p>
        </div>
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-4 tabular-nums">
          <p className="text-[11px] font-medium text-[#64748B]">Policy Minimum Target</p>
          <p className="text-2xl font-bold font-mono text-[#13315C] mt-1">
            &gt; {policy.minPreparationGapDays} cal day(s)
          </p>
        </div>
      </div>

      {/* Student Timeline */}
      <StudentGapTimeline
        analyses={analysis.studentAnalyses}
        selectedStudentId={selectedStudentId}
        onSelectStudent={setSelectedStudentId}
        minGapPolicyDays={policy.minPreparationGapDays}
      />

      {/* Department Analysis & Visualizations */}
      <DepartmentGapAnalysis
        departmentSummaries={analysis.departmentSummaries}
        gapDistribution={analysis.gapDistribution}
        congestionPoints={analysis.congestionPoints}
        hasExplicitPolicyScoringFormula={analysis.hasExplicitPolicyScoringFormula}
      />

      {/* Shortest-Gap Student Spotlight Table */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-[#0B2545]">
              Shortest-Gap Student Spotlight
            </h2>
            <p className="text-xs text-[#64748B]">
              Click any student row to load their complete exam sequence on the horizontal timeline above.
            </p>
          </div>
        </div>

        <DataTable
          data={filteredRows}
          columns={columns}
          getRowId={(r) => r.student.id}
          onRowClick={(r) => setSelectedStudentId(r.student.id)}
          searchPlaceholder="Search student roll number or name..."
          searchPredicate={(r, q) =>
            r.student.rollNumber.toLowerCase().includes(q) ||
            r.student.name.toLowerCase().includes(q) ||
            r.deptCode.toLowerCase().includes(q)
          }
          toolbarExtra={
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filter spotlight by department"
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs bg-white border border-[#E2E8F0] rounded text-[#0B2545]"
              >
                <option value="all">All Departments</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.code}>
                    {d.code} — {d.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                aria-pressed={onlyTight}
                onClick={() => setOnlyTight((v) => !v)}
                className={`px-2.5 py-1.5 text-xs font-medium border rounded cursor-pointer ${
                  onlyTight
                    ? 'bg-[#F28C28] text-white border-[#F28C28]'
                    : 'bg-white text-[#0B2545] border-[#E2E8F0] hover:bg-slate-100'
                }`}
              >
                Only Tight Transitions ({tightCount})
              </button>
            </div>
          }
        />
      </div>
    </div>
  );
}

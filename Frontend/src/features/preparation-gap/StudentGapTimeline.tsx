import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Clock,
  Search,
} from 'lucide-react';
import { Panel } from '../../components/ui/Card';
import type { StudentPreparationAnalysis } from '../../utils/preparationGapLogic';

interface StudentGapTimelineProps {
  analyses: StudentPreparationAnalysis[];
  selectedStudentId: string;
  onSelectStudent: (studentId: string) => void;
  minGapPolicyDays: number;
}

export function StudentGapTimeline({
  analyses,
  selectedStudentId,
  onSelectStudent,
  minGapPolicyDays,
}: StudentGapTimelineProps) {
  const [query, setQuery] = useState('');

  const matchingStudents = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? analyses.filter(
          (a) =>
            a.student.rollNumber.toLowerCase().includes(q) ||
            a.student.name.toLowerCase().includes(q) ||
            a.deptCode.toLowerCase().includes(q)
        )
      : analyses;
    return list.slice(0, 60);
  }, [analyses, query]);

  const active = useMemo(
    () =>
      analyses.find((a) => a.student.id === selectedStudentId) ?? analyses[0] ?? null,
    [analyses, selectedStudentId]
  );

  return (
    <Panel
      title="Student Preparation Timeline & Inter-Exam Measurements"
      subtitle={`Distinguishes Calendar-Day Gap, Full Free Days, and Exact Elapsed Hours (policy threshold: > ${minGapPolicyDays} calendar days)`}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search
              className="w-3.5 h-3.5 text-[#64748B] absolute left-2.5 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="text"
              aria-label="Search student for preparation timeline"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search roll or name..."
              className="pl-7 pr-2.5 py-1.5 text-xs bg-white border border-[#E2E8F0] rounded text-[#0B2545] w-44"
            />
          </div>
          <select
            aria-label="Select student for horizontal timeline"
            value={active?.student.id ?? ''}
            onChange={(e) => onSelectStudent(e.target.value)}
            className="px-2.5 py-1.5 text-xs bg-white border border-[#E2E8F0] rounded text-[#0B2545] max-w-[260px]"
          >
            {matchingStudents.map((a) => (
              <option key={a.student.id} value={a.student.id}>
                {a.student.rollNumber} · {a.student.name} ({a.deptCode})
              </option>
            ))}
          </select>
        </div>
      }
    >
      {!active ? (
        <p className="text-xs text-[#64748B]">No student records available.</p>
      ) : (
        <div className="space-y-4">
          {/* Student Metadata Header */}
          <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-4 text-xs">
            <div className="space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono font-bold text-sm text-[#13315C]">
                  {active.student.rollNumber}
                </span>
                <span className="font-semibold text-sm text-[#0B2545]">
                  {active.student.name}
                </span>
              </div>
              <p className="text-[#64748B]">
                {active.deptName} ({active.deptCode}) · {active.semesterName} ·{' '}
                {active.exams.length} Scheduled Exam(s)
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-4 font-mono text-[11px] tabular-nums">
              <div>
                <p className="text-[#64748B]">Min Calendar Gap</p>
                <p className="font-bold text-[#0B2545]">
                  {active.minCalendarDayGap !== null ? `${active.minCalendarDayGap} day(s)` : 'N/A'}
                </p>
              </div>
              <div>
                <p className="text-[#64748B]">Min Full Free Days</p>
                <p className="font-bold text-[#0B2545]">
                  {active.minFullFreeDays !== null ? `${active.minFullFreeDays} free day(s)` : 'N/A'}
                </p>
              </div>
              <div>
                <p className="text-[#64748B]">Min Elapsed Hours</p>
                <p className="font-bold text-[#0B2545]">
                  {active.minHoursBetweenExams !== null ? `${active.minHoursBetweenExams} hrs` : 'N/A'}
                </p>
              </div>
              <div>
                <p className="text-[#64748B]">Policy Check</p>
                <p
                  className={`font-semibold inline-flex items-center gap-1 ${
                    active.meetsPolicyMinGap ? 'text-[#2E8B57]' : 'text-[#F28C28]'
                  }`}
                >
                  {active.meetsPolicyMinGap ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Satisfies Target</span>
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Tight Transition</span>
                    </>
                  )}
                </p>
              </div>
            </div>
          </div>

          {/* Horizontal Timeline of Exams & Distinguished Gap Connectors */}
          {active.exams.length === 0 ? (
            <p className="text-xs text-[#64748B]">
              This student has no scheduled examinations in the current timetable.
            </p>
          ) : (
            <div className="overflow-x-auto pb-2" data-testid="student-gap-timeline">
              <div className="inline-flex items-stretch gap-2 min-w-full">
                {active.exams.map((ex, idx) => {
                  const transition = idx > 0 ? active.transitions[idx - 1] : null;
                  return (
                    <div key={`${ex.courseId}-${ex.slotId}`} className="inline-flex items-stretch gap-2">
                      {transition && (
                        <div
                          className={`w-48 shrink-0 rounded-lg border p-2.5 flex flex-col justify-center space-y-1.5 text-[11px] font-mono tabular-nums ${
                            transition.meetsMinGapPolicy
                              ? 'bg-[#F8FAFC] border-[#E2E8F0]'
                              : 'bg-amber-50/70 border-amber-300'
                          }`}
                        >
                          <div className="flex items-center justify-between text-[#0B2545] font-semibold">
                            <span>Transition</span>
                            <ArrowRight className="w-3.5 h-3.5 text-[#13315C]" aria-hidden="true" />
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-[#64748B]">Calendar Gap:</span>
                            <span className="font-bold text-[#0B2545]">
                              {transition.calendarDayGap}d
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-[#64748B]">Full Free Days:</span>
                            <span className="font-bold text-[#13315C]">
                              {transition.fullFreeDays}d
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-[#64748B]">Elapsed Hours:</span>
                            <span className="font-bold text-[#0B2545]">
                              {transition.hoursBetweenExams}h
                            </span>
                          </div>
                        </div>
                      )}

                      <div className="w-52 shrink-0 bg-white border border-[#0B2545]/25 rounded-lg p-3 flex flex-col justify-between space-y-2">
                        <div className="flex items-center justify-between text-[11px] font-mono">
                          <span className="font-bold text-[#13315C]">
                            Day {ex.dayIndex} · {ex.session}
                          </span>
                          <span className="text-[#64748B] inline-flex items-center gap-1">
                            <Calendar className="w-3 h-3" aria-hidden="true" />
                            <span>{ex.date}</span>
                          </span>
                        </div>
                        <div>
                          <p className="font-mono text-xs font-bold text-[#0B2545]">
                            {ex.courseCode}
                          </p>
                          <p className="text-xs text-[#0B2545] font-medium line-clamp-2 mt-0.5">
                            {ex.courseTitle}
                          </p>
                        </div>
                        <div className="pt-1 border-t border-[#E2E8F0] flex items-center gap-1 text-[11px] font-mono text-[#64748B]">
                          <Clock className="w-3 h-3" aria-hidden="true" />
                          <span>
                            {ex.startTime} – {ex.endTime}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </Panel>
  );
}

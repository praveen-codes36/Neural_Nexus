import { Link } from 'react-router-dom';
import { CalendarDays, CheckCircle2, ShieldCheck } from 'lucide-react';
import { Panel } from '../../components/ui/Card';
import type {
  FacultyAssignment,
  RoomAllocation,
  TAAssignment,
  Timetable,
  ValidationReport,
} from '../../types/domain';

interface SchedulingResultPanelProps {
  timetable: Timetable;
  roomAllocations: RoomAllocation[];
  facultyAssignments: FacultyAssignment[];
  taAssignments: TAAssignment[];
  validationReport: ValidationReport;
  totalCoursesInScope: number;
}

export function SchedulingResultPanel({
  timetable,
  roomAllocations,
  facultyAssignments,
  taAssignments,
  validationReport,
  totalCoursesInScope,
}: SchedulingResultPanelProps) {
  const sessionsUsed = new Set(timetable.entries.map((e) => e.slotId)).size;
  const roomsAllocated = new Set(roomAllocations.map((r) => r.roomId)).size;
  const warningIssues = validationReport.issues.filter((i) => i.severity === 'warning');

  return (
    <Panel
      title="Validated Schedule Result Summary"
      subtitle={`Generated ${timetable.generatedAt.slice(0, 19).replace('T', ' ')} · Policy ${timetable.policyId ?? 'default'} v${timetable.policyVersion ?? '1.0.0'}`}
      actions={
        <div className="flex items-center gap-3">
          <Link
            to="/timetable"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#13315C] hover:underline"
          >
            <CalendarDays className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Open Timetable →</span>
          </Link>
          <Link
            to="/validation"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#13315C] hover:underline"
          >
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Full Validation Audit →</span>
          </Link>
        </div>
      }
    >
      <div className="space-y-5">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 tabular-nums">
          <div className="border border-[#E2E8F0] rounded-md p-3 bg-[#F8FAFC]">
            <p className="text-[11px] text-[#64748B]">Scheduled Courses</p>
            <p className="text-lg font-mono font-bold text-[#0B2545] mt-1">
              {timetable.entries.length} / {totalCoursesInScope}
            </p>
          </div>
          <div className="border border-[#E2E8F0] rounded-md p-3 bg-[#F8FAFC]">
            <p className="text-[11px] text-[#64748B]">Sessions Used</p>
            <p className="text-lg font-mono font-bold text-[#0B2545] mt-1">{sessionsUsed}</p>
          </div>
          <div className="border border-[#E2E8F0] rounded-md p-3 bg-[#F8FAFC]">
            <p className="text-[11px] text-[#64748B]">Rooms Allocated</p>
            <p className="text-lg font-mono font-bold text-[#0B2545] mt-1">
              {roomsAllocated} ({roomAllocations.length} slots)
            </p>
          </div>
          <div className="border border-[#E2E8F0] rounded-md p-3 bg-[#F8FAFC]">
            <p className="text-[11px] text-[#64748B]">Faculty Assignments</p>
            <p className="text-lg font-mono font-bold text-[#0B2545] mt-1">
              {facultyAssignments.length}
            </p>
          </div>
          <div className="border border-[#E2E8F0] rounded-md p-3 bg-[#F8FAFC]">
            <p className="text-[11px] text-[#64748B]">TA Assignments</p>
            <p className="text-lg font-mono font-bold text-[#0B2545] mt-1">
              {taAssignments.length}
            </p>
          </div>
          <div className="border border-[#E2E8F0] rounded-md p-3 bg-[#F8FAFC]">
            <p className="text-[11px] text-[#64748B]">Avg Room Utilization</p>
            <p className="text-lg font-mono font-bold text-[#0B2545] mt-1">
              {validationReport.averageRoomUtilization}%
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="border border-[#E2E8F0] rounded-md p-4 space-y-2">
            <div className="flex items-center gap-2 font-semibold text-[#0B2545]">
              <CheckCircle2 className="w-4 h-4 text-[#2E8B57]" aria-hidden="true" />
              <span>Mandatory Constraint Validation ({validationReport.totalChecksRun} Checks)</span>
            </div>
            <dl className="grid grid-cols-2 gap-2 pt-1 tabular-nums">
              <div className="flex justify-between border-b border-[#E2E8F0] pb-1">
                <dt className="text-[#64748B]">Student Clashes</dt>
                <dd className="font-mono font-semibold text-[#2E8B57]">
                  {validationReport.studentClashesCount}
                </dd>
              </div>
              <div className="flex justify-between border-b border-[#E2E8F0] pb-1">
                <dt className="text-[#64748B]">Capacity Overflow</dt>
                <dd className="font-mono font-semibold text-[#2E8B57]">
                  {validationReport.capacityOverflowCount}
                </dd>
              </div>
              <div className="flex justify-between border-b border-[#E2E8F0] pb-1">
                <dt className="text-[#64748B]">Accessibility Unmet</dt>
                <dd className="font-mono font-semibold text-[#2E8B57]">
                  {validationReport.accessibilityUnmetCount}
                </dd>
              </div>
              <div className="flex justify-between border-b border-[#E2E8F0] pb-1">
                <dt className="text-[#64748B]">Hard Violations</dt>
                <dd className="font-mono font-semibold text-[#2E8B57]">
                  {validationReport.hardViolationsCount}
                </dd>
              </div>
            </dl>
          </div>

          <div className="border border-[#E2E8F0] rounded-md p-4 space-y-2">
            <p className="font-semibold text-[#0B2545]">
              Optimization Metrics & Advisories ({validationReport.softWarningsCount} warnings)
            </p>
            {warningIssues.length === 0 ? (
              <p className="text-[#2E8B57]">
                Zero soft optimization advisories reported for this run.
              </p>
            ) : (
              <ul className="space-y-1.5 text-[#64748B]">
                {warningIssues.map((w) => (
                  <li key={w.id} className="flex items-start justify-between gap-2">
                    <span>{w.title}</span>
                    <span className="font-mono text-[11px] text-[#B45309] shrink-0">
                      WARNING
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </Panel>
  );
}

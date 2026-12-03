import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ShieldAlert,
} from 'lucide-react';
import type { UserRole } from '../../types/domain';
import type { TimetableConflictSummary } from '../../utils/timetableLogic';

interface ConflictVisualizationPanelProps {
  summary: TimetableConflictSummary;
  userRole: UserRole;
  onSelectCourseCode?: (courseCode: string) => void;
}

export function ConflictVisualizationPanel({
  summary,
  userRole,
  onSelectCourseCode,
}: ConflictVisualizationPanelProps) {
  const [showAdvisories, setShowAdvisories] = useState(false);

  const canViewStudentRefs =
    userRole === 'admin' || userRole === 'coordinator' || userRole === 'faculty';

  const { hardConflicts, softAdvisories } = summary;

  if (hardConflicts.length === 0) {
    return (
      <div className="space-y-2 no-print">
        <div
          role="status"
          className="bg-white border border-[#E2E8F0] rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-[#2E8B57] shrink-0" aria-hidden="true" />
            <span className="font-semibold text-[#0B2545]">
              Zero Hard Student-Course Conflicts Detected
            </span>
            <span className="text-[#64748B]">
              · Verified across active registrations and assigned examination slots.
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-4 shrink-0">
            {softAdvisories.length > 0 && (
              <button
                type="button"
                onClick={() => setShowAdvisories((v) => !v)}
                className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-[#B45309] hover:underline cursor-pointer"
              >
                <span>{softAdvisories.length} gap advisory pair(s)</span>
                {showAdvisories ? (
                  <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                )}
              </button>
            )}
            <Link
              to="/validation"
              className="inline-flex items-center gap-1 font-semibold text-[#13315C] hover:underline"
            >
              <span>Validation Centre</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>

        {showAdvisories && softAdvisories.length > 0 && (
          <div className="bg-amber-50/50 border border-[#F28C28]/50 rounded-lg p-4 space-y-2.5">
            <p className="text-xs text-[#0B2545]">
              <span className="font-semibold">Soft Preparation-Gap Advisories:</span>{' '}
              Some elective or cross-department pairs fall within the target preparation gap window without violating hard clash or same-day rules. Exams are never silently moved.
            </p>
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-2.5 text-xs">
              {softAdvisories.slice(0, 6).map((c) => (
                <div
                  key={c.id}
                  className="bg-white border border-amber-200 rounded-md p-2.5 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-[#0B2545]">
                      {c.courseCode} ↔ {c.conflictingCourseCode}
                    </span>
                    <span className="font-mono text-[11px] text-[#B45309]">
                      {c.affectedStudents.length} std
                    </span>
                  </div>
                  <p className="text-[11px] text-[#64748B]">{c.description}</p>
                  {onSelectCourseCode && (
                    <button
                      type="button"
                      onClick={() => onSelectCourseCode(c.courseCode)}
                      className="text-[11px] font-semibold text-[#13315C] hover:underline cursor-pointer"
                    >
                      Inspect {c.courseCode}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <section
      aria-label="Timetable Conflict Diagnostics"
      className="bg-white border border-[#C0392B] rounded-lg p-4 space-y-3"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <ShieldAlert className="w-5 h-5 text-[#C0392B] shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <h2 className="text-sm font-semibold text-[#C0392B]">
              Hard Timetable Conflicts Detected ({hardConflicts.length} pair(s) ·{' '}
              {summary.affectedCourseIds.size} affected courses)
            </h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              Affected examination cards are highlighted below. ExamSync never silently moves exams; inspect conflicting registrations and resolve through the Validation Centre or Schedule Generator.
            </p>
          </div>
        </div>
        <Link
          to="/validation"
          className="inline-flex items-center gap-1 text-xs font-semibold text-[#0B2545] hover:underline shrink-0"
        >
          <span>Resolve in Validation Centre</span>
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </Link>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs">
        {hardConflicts.slice(0, 6).map((c) => (
          <div
            key={c.id}
            className="border border-red-200 bg-red-50/30 rounded-md p-3 space-y-1.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-mono font-semibold text-[#0B2545]">
                <AlertTriangle className="w-3.5 h-3.5 text-[#C0392B]" aria-hidden="true" />
                <span>
                  {c.courseCode} ↔ {c.conflictingCourseCode}
                </span>
              </span>
              <span className="font-mono text-[11px] text-[#C0392B]">
                Hard Conflict · {c.affectedStudents.length} student(s)
              </span>
            </div>

            <p className="text-[#64748B]">{c.description}</p>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] font-mono">
              <span className="text-[#13315C]">
                {canViewStudentRefs
                  ? `Refs: ${c.affectedStudents
                      .slice(0, 3)
                      .map((s) => s.rollNumber)
                      .join(', ')}${c.affectedStudents.length > 3 ? ` +${c.affectedStudents.length - 3}` : ''}`
                  : `${c.affectedStudents.length} student registration(s) masked`}
              </span>
              {onSelectCourseCode && (
                <button
                  type="button"
                  onClick={() => onSelectCourseCode(c.courseCode)}
                  className="text-[#0B2545] font-sans font-semibold hover:underline cursor-pointer"
                >
                  Inspect {c.courseCode}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

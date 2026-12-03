import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  GraduationCap,
  ShieldAlert,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { Button } from '../../components/ui/Button';
import type { UserRole } from '../../../types/domain';
import type { EnrichedTimetableEvent } from '../../../utils/timetableLogic';

interface ExamDetailModalProps {
  event: EnrichedTimetableEvent | null;
  userRole: UserRole;
  onClose: () => void;
}

export function ExamDetailModal({ event, userRole, onClose }: ExamDetailModalProps) {
  const [showAdvisories, setShowAdvisories] = useState(false);

  useEffect(() => {
    setShowAdvisories(false);
  }, [event?.id]);

  useEffect(() => {
    if (!event) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [event, onClose]);

  if (!event) return null;

  const canViewStudentRefs =
    userRole === 'admin' || userRole === 'coordinator' || userRole === 'faculty';
  const totalCourseSeated = event.allocatedRooms.reduce(
    (sum, r) => sum + r.courseStudentCount,
    0
  );
  const totalHallCapacity = event.allocatedRooms.reduce(
    (sum, r) => sum + r.roomCapacity,
    0
  );
  const hardConflicts = event.conflicts.filter((c) => c.severity === 'error');
  const softAdvisories = event.conflicts.filter((c) => c.severity === 'warning');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="exam-detail-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl max-h-[88vh] overflow-y-auto bg-white border border-[#E2E8F0] rounded-lg shadow-xl"
      >
        {/* Header */}
        <div className="sticky top-0 z-10 bg-white border-b border-[#E2E8F0] px-6 py-4 flex items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-[#64748B]">
              <span className="font-bold text-[#0B2545]">{event.courseCode}</span>
              <span>·</span>
              <span>{event.deptName} ({event.deptCode})</span>
              <span>·</span>
              <span>{event.semesterName}</span>
            </div>
            <h2
              id="exam-detail-title"
              className="text-lg font-display font-bold text-[#0B2545] mt-1"
            >
              {event.courseTitle}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close examination details"
            className="p-1.5 rounded-md text-[#64748B] hover:text-[#0B2545] hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="p-6 space-y-6">
          {/* Core Schedule & Validation Snapshot */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs tabular-nums">
            <div className="border border-[#E2E8F0] rounded-md p-3 bg-[#F8FAFC]">
              <p className="text-[#64748B] inline-flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Date & Session</span>
              </p>
              <p className="font-mono font-semibold text-[#0B2545] mt-1">
                Day {event.dayIndex} · {event.date}
              </p>
              <p className="font-mono text-[#64748B] mt-0.5">
                {event.session} ({event.timeRange}) · {event.durationMinutes} min
              </p>
            </div>

            <div className="border border-[#E2E8F0] rounded-md p-3 bg-[#F8FAFC]">
              <p className="text-[#64748B] inline-flex items-center gap-1">
                <Users className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Registered Candidates</span>
              </p>
              <p className="font-mono text-base font-bold text-[#0B2545] mt-1">
                {event.enrolledCount}
              </p>
              <p className="font-mono text-[#64748B] mt-0.5">
                {totalCourseSeated} seated · {totalHallCapacity} hall cap
              </p>
            </div>

            <div className="border border-[#E2E8F0] rounded-md p-3 bg-[#F8FAFC]">
              <p className="text-[#64748B] inline-flex items-center gap-1">
                <Building2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Allocated Halls</span>
              </p>
              <p className="font-mono text-base font-bold text-[#0B2545] mt-1">
                {event.allocatedRooms.length}
              </p>
              <p className="font-mono text-[#64748B] mt-0.5 truncate">
                {event.roomsSummary}
              </p>
            </div>

            <div className="border border-[#E2E8F0] rounded-md p-3 bg-[#F8FAFC]">
              <p className="text-[#64748B]">Validation Status</p>
              <div className="mt-1 inline-flex items-center gap-1.5 font-semibold text-sm">
                {event.schedulingStatus === 'Scheduled' ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-[#2E8B57]" aria-hidden="true" />
                    <span className="text-[#2E8B57]">Verified Valid</span>
                  </>
                ) : event.schedulingStatus === 'Conflict' ? (
                  <>
                    <AlertTriangle className="w-4 h-4 text-[#C0392B]" aria-hidden="true" />
                    <span className="text-[#C0392B]">Hard Conflict</span>
                  </>
                ) : (
                  <>
                    <AlertTriangle className="w-4 h-4 text-[#B45309]" aria-hidden="true" />
                    <span className="text-[#B45309]">Under-Allocated</span>
                  </>
                )}
              </div>
              <p className="text-[11px] font-mono text-[#64748B] mt-0.5">
                {hardConflicts.length} hard · {softAdvisories.length} gap advisories
              </p>
            </div>
          </div>

          {/* Hard Conflict Inspection (Never silently moves exams) */}
          {hardConflicts.length > 0 && (
            <div className="border border-[#C0392B] bg-red-50/40 rounded-lg p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#C0392B]">
                  <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>
                    Hard Timetable Conflicts ({hardConflicts.length}) — Exams are never silently moved
                  </span>
                </div>
                <Link
                  to="/validation"
                  onClick={onClose}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0B2545] hover:underline"
                >
                  <span>Open Validation Centre</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
              </div>

              <div className="space-y-2.5">
                {hardConflicts.map((conflict) => (
                  <div
                    key={conflict.id}
                    className="bg-white border border-red-200 rounded-md p-3 text-xs space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-[#0B2545]">
                        {conflict.courseCode} vs {conflict.conflictingCourseCode}
                      </span>
                      <span className="font-mono text-[11px] text-[#C0392B]">
                        {conflict.type} · {conflict.slotLabel} / {conflict.conflictingSlotLabel}
                      </span>
                    </div>
                    <p className="text-[#64748B]">{conflict.description}</p>

                    {canViewStudentRefs ? (
                      <div className="pt-1.5 border-t border-slate-100">
                        <p className="text-[11px] font-semibold text-[#0B2545] mb-1">
                          Affected Student Registrations ({conflict.affectedStudents.length}):
                        </p>
                        <div className="flex flex-wrap gap-2 font-mono text-[11px] text-[#13315C]">
                          {conflict.affectedStudents.slice(0, 8).map((st) => (
                            <span
                              key={st.studentId}
                              className="px-2 py-0.5 bg-[#F4F6F9] border border-[#E2E8F0] rounded"
                            >
                              {st.rollNumber} ({st.registrationId})
                            </span>
                          ))}
                          {conflict.affectedStudents.length > 8 && (
                            <span className="text-[#64748B]">
                              +{conflict.affectedStudents.length - 8} more
                            </span>
                          )}
                        </div>
                      </div>
                    ) : (
                      <p className="text-[11px] font-mono text-[#64748B]">
                        {conflict.affectedStudents.length} student registration(s) affected (individual IDs restricted for viewer role).
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Soft Preparation-Gap Advisories (Collapsible) */}
          {softAdvisories.length > 0 && (
            <div className="border border-[#E2E8F0] bg-[#F8FAFC] rounded-lg px-4 py-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#0B2545]">
                  Preparation-Gap Advisories ({softAdvisories.length} pair(s) within target gap window)
                </span>
                <button
                  type="button"
                  onClick={() => setShowAdvisories((v) => !v)}
                  className="inline-flex items-center gap-1 font-semibold text-[#13315C] hover:underline cursor-pointer"
                >
                  <span>{showAdvisories ? 'Hide Details' : 'Inspect Affected Pairs'}</span>
                  {showAdvisories ? (
                    <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                </button>
              </div>

              {showAdvisories && (
                <div className="space-y-2 pt-1">
                  {softAdvisories.map((adv) => (
                    <div
                      key={adv.id}
                      className="bg-white border border-[#E2E8F0] rounded-md p-2.5 text-xs space-y-1"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-[#0B2545]">
                          {adv.courseCode} vs {adv.conflictingCourseCode}
                        </span>
                        <span className="font-mono text-[11px] text-[#B45309]">
                          {adv.affectedStudents.length} student(s)
                        </span>
                      </div>
                      <p className="text-[#64748B]">{adv.description}</p>
                      {canViewStudentRefs && (
                        <p className="font-mono text-[11px] text-[#13315C]">
                          Refs:{' '}
                          {adv.affectedStudents
                            .slice(0, 6)
                            .map((s) => `${s.rollNumber} (${s.registrationId})`)
                            .join(', ')}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Allocated Rooms & Utilization */}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
              Room & Capacity Allocation
            </h3>
            {event.allocatedRooms.length === 0 ? (
              <p className="text-xs text-[#64748B] border border-[#E2E8F0] rounded-md p-3">
                No examination rooms currently allocated to this course.
              </p>
            ) : (
              <div className="overflow-x-auto border border-[#E2E8F0] rounded-md">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#F4F6F9] border-b border-[#E2E8F0] text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                      <th className="py-2.5 px-3">Room Code</th>
                      <th className="py-2.5 px-3">Hall Name</th>
                      <th className="py-2.5 px-3">Location</th>
                      <th className="py-2.5 px-3 text-right">Course Seats</th>
                      <th className="py-2.5 px-3 text-right">Hall Total / Cap</th>
                      <th className="py-2.5 px-3 text-right">Hall Util</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0] tabular-nums">
                    {event.allocatedRooms.map((room) => (
                      <tr key={room.roomId} className="bg-white">
                        <td className="py-2.5 px-3 font-mono font-semibold text-[#0B2545]">
                          {room.roomCode}
                        </td>
                        <td className="py-2.5 px-3 text-[#0B2545]">{room.roomName}</td>
                        <td className="py-2.5 px-3 text-[#64748B]">
                          {room.building} · Floor {room.floor}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-semibold text-[#0B2545]">
                          {room.courseStudentCount}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-[#64748B]">
                          {room.assignedStudentCount} / {room.roomCapacity}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-[#13315C]">
                          {room.utilizationPercent}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Invigilators & Teaching Assistants */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="border border-[#E2E8F0] rounded-md p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#0B2545] inline-flex items-center gap-1.5">
                  <UserCheck className="w-3.5 h-3.5 text-[#13315C]" aria-hidden="true" />
                  <span>Assigned Faculty Invigilators</span>
                </span>
                <span className="font-mono text-[#64748B]">
                  {event.assignedFaculty.length}
                </span>
              </div>
              {event.assignedFaculty.length === 0 ? (
                <p className="text-xs text-[#64748B]">No faculty duties bound to these halls.</p>
              ) : (
                <ul className="divide-y divide-[#E2E8F0] text-xs">
                  {event.assignedFaculty.map((fac, idx) => (
                    <li
                      key={`${fac.facultyId}-${fac.roomCode}-${idx}`}
                      className="py-1.5 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-[#0B2545] truncate">{fac.name}</p>
                        <p className="text-[11px] text-[#64748B]">
                          {fac.designation} · {fac.role}
                        </p>
                      </div>
                      <span className="font-mono text-[11px] text-[#13315C] shrink-0">
                        {fac.roomCode}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="border border-[#E2E8F0] rounded-md p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#0B2545] inline-flex items-center gap-1.5">
                  <GraduationCap className="w-3.5 h-3.5 text-[#13315C]" aria-hidden="true" />
                  <span>Assigned Teaching Assistants</span>
                </span>
                <span className="font-mono text-[#64748B]">
                  {event.assignedTAs.length}
                </span>
              </div>
              {event.assignedTAs.length === 0 ? (
                <p className="text-xs text-[#64748B]">No TA shifts bound to these halls.</p>
              ) : (
                <ul className="divide-y divide-[#E2E8F0] text-xs">
                  {event.assignedTAs.map((ta, idx) => (
                    <li
                      key={`${ta.taId}-${ta.roomCode}-${idx}`}
                      className="py-1.5 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-[#0B2545] truncate">{ta.name}</p>
                        <p className="text-[11px] text-[#64748B]">
                          {ta.program} · {ta.role}
                        </p>
                      </div>
                      <span className="font-mono text-[11px] text-[#13315C] shrink-0">
                        {ta.roomCode}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="border-t border-[#E2E8F0] bg-[#F8FAFC] px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <Link
              to="/seating"
              onClick={onClose}
              className="font-semibold text-[#13315C] hover:underline"
            >
              Inspect Room Seating Matrix
            </Link>
            <Link
              to="/validation"
              onClick={onClose}
              className="font-semibold text-[#13315C] hover:underline"
            >
              Open Validation Centre
            </Link>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </div>
  );
}

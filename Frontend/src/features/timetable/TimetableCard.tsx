import { AlertTriangle, Building2, CheckCircle2, Clock, Users } from 'lucide-react';
import type { EnrichedTimetableEvent } from '../../../utils/timetableLogic';

interface TimetableCardProps {
  event: EnrichedTimetableEvent;
  onSelect: (event: EnrichedTimetableEvent) => void;
  compact?: boolean;
}

function shortSemesterLabel(semesterName: string): string {
  const parenIdx = semesterName.indexOf('(');
  return (parenIdx > 0 ? semesterName.slice(0, parenIdx) : semesterName).trim();
}

export function TimetableCard({ event, onSelect, compact = false }: TimetableCardProps) {
  const isConflict = event.schedulingStatus === 'Conflict';
  const isUnderAllocated = event.schedulingStatus === 'Under-Allocated';

  const containerClasses = isConflict
    ? 'border-[#C0392B] bg-red-50/40 hover:bg-red-50/70'
    : isUnderAllocated
      ? 'border-[#F28C28] bg-amber-50/40 hover:bg-amber-50/70'
      : 'border-[#E2E8F0] bg-white hover:border-[#13315C] hover:bg-[#F8FAFC]';

  const statusColor = isConflict
    ? 'text-[#C0392B]'
    : isUnderAllocated
      ? 'text-[#B45309]'
      : 'text-[#2E8B57]';

  const semShort = shortSemesterLabel(event.semesterName);

  if (compact) {
    return (
      <button
        type="button"
        onClick={() => onSelect(event)}
        data-testid={`timetable-card-${event.courseCode}`}
        className={`w-full text-left border rounded-md p-2.5 space-y-1.5 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B2545] ${containerClasses}`}
      >
        <div className="flex items-center justify-between gap-1.5">
          <span className="font-mono text-xs font-bold text-[#0B2545] truncate">
            {event.courseCode}
          </span>
          <span
            title={event.schedulingStatus}
            aria-label={event.schedulingStatus}
            className={`inline-flex items-center shrink-0 ${statusColor}`}
          >
            {isConflict || isUnderAllocated ? (
              <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
            )}
          </span>
        </div>

        <p className="text-[11px] font-medium text-[#0B2545] leading-snug line-clamp-2">
          {event.courseTitle}
        </p>

        <p className="text-[10px] font-mono text-[#64748B] truncate tabular-nums">
          {event.deptCode} · {semShort} · {event.durationMinutes}m
        </p>

        <div className="pt-1 border-t border-[#E2E8F0]/80 flex items-center justify-between gap-1.5 text-[10px] text-[#0B2545] tabular-nums">
          <span className="font-mono truncate">{event.roomsSummary}</span>
          <span className="font-mono font-semibold shrink-0">{event.enrolledCount}</span>
        </div>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => onSelect(event)}
      data-testid={`timetable-card-${event.courseCode}`}
      className={`w-full text-left border rounded-lg p-3.5 space-y-2 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B2545] ${containerClasses}`}
    >
      {/* Top row: Course code, Dept · Sem, Status */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-xs font-bold text-[#0B2545]">
              {event.courseCode}
            </span>
            <span className="text-[11px] font-mono text-[#64748B]">
              · {event.deptCode} · {semShort}
            </span>
          </div>
          <p className="text-xs font-semibold text-[#0B2545] leading-snug mt-0.5 line-clamp-2">
            {event.courseTitle}
          </p>
        </div>

        <span
          className={`inline-flex items-center gap-1 text-[11px] font-semibold shrink-0 ${statusColor}`}
        >
          {isConflict || isUnderAllocated ? (
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          )}
          <span>{event.schedulingStatus}</span>
        </span>
      </div>

      {/* Metadata strip */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono text-[#64748B] tabular-nums">
        <span className="inline-flex items-center gap-1">
          <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
          <span>
            {event.date} · {event.session} ({event.timeRange}) · {event.durationMinutes}m
          </span>
        </span>
      </div>

      {/* Resource & Candidate footer */}
      <div className="pt-1.5 border-t border-[#E2E8F0]/80 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#0B2545] tabular-nums">
        <span className="inline-flex items-center gap-1 min-w-0 truncate">
          <Building2 className="w-3 h-3 text-[#13315C] shrink-0" aria-hidden="true" />
          <span className="font-mono truncate">{event.roomsSummary}</span>
        </span>
        <span className="inline-flex items-center gap-1 font-mono font-semibold shrink-0">
          <Users className="w-3 h-3 text-[#13315C] shrink-0" aria-hidden="true" />
          <span>{event.enrolledCount} reg</span>
        </span>
      </div>
    </button>
  );
}

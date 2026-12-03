import { Accessibility, Building2, CheckCircle2, HeartPulse, XCircle } from 'lucide-react';
import type { RoomOverviewSummary } from '../../utils/seatingAnalysisLogic';

interface RoomOverviewGridProps {
  summaries: RoomOverviewSummary[];
  selectedRoomId: string;
  onSelectRoom: (roomId: string) => void;
}

export function RoomOverviewGrid({
  summaries,
  selectedRoomId,
  onSelectRoom,
}: RoomOverviewGridProps) {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5">
      {summaries.map((item) => {
        const { room } = item;
        const isSelected = room.id === selectedRoomId;
        const isAvailable = room.available ?? true;
        const barColor =
          item.utilizationPercent >= 95
            ? 'bg-[#F28C28]'
            : item.utilizationPercent > 0
            ? 'bg-[#13315C]'
            : 'bg-slate-300';

        return (
          <button
            key={room.id}
            type="button"
            onClick={() => onSelectRoom(room.id)}
            data-testid={`room-overview-card-${room.code}`}
            aria-pressed={isSelected}
            className={`text-left border rounded-lg p-4 transition-colors cursor-pointer space-y-2.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B2545] ${
              isSelected
                ? 'border-[#0B2545] bg-[#F8FAFC] ring-1 ring-[#0B2545]'
                : 'border-[#E2E8F0] bg-white hover:border-[#13315C]'
            }`}
          >
            {/* Header: Room Code & Availability */}
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-[#13315C] shrink-0" aria-hidden="true" />
                  <span className="font-mono text-sm font-bold text-[#0B2545]">
                    {room.code}
                  </span>
                  <span className="text-[11px] font-mono text-[#64748B]">
                    · F{room.floor} · {room.wing}
                  </span>
                </div>
                <p className="text-xs font-medium text-[#0B2545] truncate mt-0.5">
                  {room.name}
                </p>
                <p className="text-[11px] text-[#64748B] truncate">{room.building}</p>
              </div>

              <span
                className={`inline-flex items-center gap-1 text-[11px] font-semibold shrink-0 ${
                  isAvailable ? 'text-[#2E8B57]' : 'text-[#C0392B]'
                }`}
              >
                {isAvailable ? (
                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>{isAvailable ? 'Available' : 'Offline'}</span>
              </span>
            </div>

            {/* Occupancy Utilization Bar */}
            <div className="space-y-1 tabular-nums">
              <div className="flex items-center justify-between text-[11px] font-mono">
                <span className="text-[#64748B]">
                  {item.allocatedStudents} / {item.totalCapacity} seated
                </span>
                <span className="font-semibold text-[#0B2545]">
                  {item.utilizationPercent}% ({item.availableSeats} free)
                </span>
              </div>
              <div
                className="w-full h-2 bg-slate-200 rounded-full overflow-hidden"
                role="progressbar"
                aria-valuenow={item.utilizationPercent}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={`${room.code} occupancy ${item.utilizationPercent}%`}
              >
                <div
                  className={`h-full transition-all duration-200 ${barColor}`}
                  style={{ width: `${Math.min(100, item.utilizationPercent)}%` }}
                />
              </div>
            </div>

            {/* Accessibility & Current Examination Assignment */}
            <div className="pt-2 border-t border-[#E2E8F0] space-y-1 text-[11px]">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[#13315C]">
                {room.isSickRoom && (
                  <span className="inline-flex items-center gap-1 font-semibold text-[#B45309]">
                    <HeartPulse className="w-3 h-3" aria-hidden="true" />
                    <span>Sick Room</span>
                  </span>
                )}
                {room.accessible && (
                  <span className="inline-flex items-center gap-1 font-semibold text-teal-700">
                    <Accessibility className="w-3 h-3" aria-hidden="true" />
                    <span>Accessible (F{room.floor})</span>
                  </span>
                )}
                {!room.accessible && !room.isSickRoom && (
                  <span className="text-[#64748B]">Standard Hall (Stair/Lift)</span>
                )}
              </div>
              <p className="font-mono text-[#64748B] truncate">
                Exams:{' '}
                {item.assignedCourseCodes.length > 0
                  ? item.assignedCourseCodes.join(', ')
                  : 'Unassigned in slot'}
              </p>
            </div>
          </button>
        );
      })}
    </div>
  );
}

import type { Room } from '../../types/domain';

interface ArchitecturalFallback2DProps {
  rooms: Room[];
  selectedRoomId: string | null;
  onSelectRoom: (room: Room) => void;
  reason?: 'webgl-unavailable' | 'reduced-motion';
}

export function ArchitecturalFallback2D({
  rooms,
  selectedRoomId,
  onSelectRoom,
  reason = 'reduced-motion',
}: ArchitecturalFallback2DProps) {
  const floors = [3, 2, 1];

  return (
    <div
      className="w-full h-full min-h-[420px] bg-white border border-[#E2E8F0] rounded-lg p-5 flex flex-col justify-between bg-arch-grid"
      data-testid="architectural-fallback-2d"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E2E8F0]">
        <div>
          <p className="text-xs font-semibold text-[#0B2545]">
            Central Examination Complex — Architectural Section Elevation
          </p>
          <p className="text-[11px] text-[#64748B]">
            {reason === 'webgl-unavailable'
              ? 'Static 2D architectural cutaway active (WebGL unavailable).'
              : 'Static 2D architectural cutaway active (Reduce Motion enabled).'}
          </p>
        </div>
        <div className="flex items-center gap-4 text-[11px] text-[#64748B]">
          <span>Blue: Active Hall</span>
          <span>Teal: Ground Accessible</span>
          <span>Saffron: Medical Room</span>
        </div>
      </div>

      <div className="my-4 space-y-3">
        {floors.map((floorNum) => {
          const floorRooms = rooms.filter((r) => r.floor === floorNum);
          return (
            <div key={floorNum} className="border border-[#E2E8F0] bg-[#F4F6F9]/80 rounded-md p-3">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-[#0B2545] tabular-nums">
                  Floor {floorNum} {floorNum === 1 ? '· Ground Level (Step-Free Access)' : ''}
                </span>
                <span className="text-[11px] text-[#64748B] tabular-nums">
                  {floorRooms.length} room(s)
                </span>
              </div>
              <div
                className={`grid grid-cols-1 gap-2.5 ${
                  floorRooms.length === 2 ? 'sm:grid-cols-2' : 'sm:grid-cols-3'
                }`}
              >
                {floorRooms.map((room) => {
                  const isSelected = selectedRoomId === room.id;
                  const accentClass = room.isSickRoom
                    ? 'border-[#F28C28] bg-[#F28C28]/10'
                    : room.accessible
                      ? 'border-teal-600 bg-teal-50/70'
                      : 'border-[#13315C]/40 bg-blue-50/60';
                  return (
                    <button
                      key={room.id}
                      type="button"
                      onClick={() => onSelectRoom(room)}
                      className={`text-left p-3 rounded border transition-colors cursor-pointer ${accentClass} ${
                        isSelected ? 'ring-2 ring-[#0B2545]' : 'hover:border-[#0B2545]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#0B2545] font-mono">
                          {room.code}
                        </span>
                        <span className="text-[11px] text-[#64748B] tabular-nums">
                          Cap {room.capacity}
                        </span>
                      </div>
                      <p className="text-xs text-[#0B2545] mt-1 truncate">{room.name}</p>
                      <p className="text-[11px] text-[#64748B] mt-0.5">
                        {room.isSickRoom
                          ? 'Designated Sick Room'
                          : room.accessible
                            ? 'Accessible · Ground Floor'
                            : `${room.wing} Wing`}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      <div className="pt-2 border-t border-[#E2E8F0] flex items-center justify-between text-[11px] text-[#64748B]">
        <span>Select any room module above to inspect spatial capacity and seating layout.</span>
        <span className="font-mono tabular-nums">7 Total Rooms</span>
      </div>
    </div>
  );
}

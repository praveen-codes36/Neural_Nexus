import { useMemo } from 'react';
import { Accessibility, Compass, MapPin } from 'lucide-react';
import { useUiStore } from '../../store/useUiStore';
import type { Room } from '../../types/domain';
import { buildAccessibleRoomRoute } from '../../utils/accessibilityLogic';

interface CampusWayfindingMapSvgProps {
  room: Room | null;
  seatLabel?: string;
}

export function CampusWayfindingMapSvg({ room, seatLabel }: CampusWayfindingMapSvgProps) {
  const reduceMotion = useUiStore((s) => s.reduceMotion);

  const route = useMemo(() => {
    if (!room) return null;
    return buildAccessibleRoomRoute(room);
  }, [room]);

  if (!room || !route) {
    return (
      <div className="border border-[#E2E8F0] rounded-lg bg-[#F8FAFC] p-4 text-xs text-[#64748B]">
        Select a scheduled examination entry to view the campus building and floor wayfinding guide.
      </div>
    );
  }

  const polylinePoints = route.waypoints.map((w) => `${w.x},${w.y}`).join(' ');
  const dest = route.waypoints[route.waypoints.length - 1];

  return (
    <div className="border border-[#E2E8F0] rounded-lg bg-white overflow-hidden">
      <div className="px-4 py-3 border-b border-[#E2E8F0] bg-[#F8FAFC] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Compass className="w-4 h-4 text-[#13315C]" aria-hidden="true" />
          <h3 className="text-xs font-semibold text-[#0B2545]">
            2D Campus Wayfinding · {room.building}
          </h3>
        </div>
        <div className="flex items-center gap-3 text-[11px] font-mono text-[#64748B] tabular-nums">
          <span>Floor {room.floor}</span>
          <span>{room.wing} Wing</span>
          {room.accessible && (
            <span className="inline-flex items-center gap-1 text-[#2E8B57] font-semibold">
              <Accessibility className="w-3.5 h-3.5" aria-hidden="true" />
              Step-Free
            </span>
          )}
        </div>
      </div>

      <div className="p-4 grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-7 border border-[#E2E8F0] rounded-md bg-[#F8FAFC] p-2">
          <svg
            viewBox="0 0 640 290"
            className="w-full h-auto block"
            role="img"
            aria-label={`2D campus wayfinding map from entrance to ${room.code} in ${room.building}, Floor ${room.floor}, ${room.wing} Wing`}
          >
            {/* Outer Campus Footprint */}
            <rect
              x="24"
              y="22"
              width="592"
              height="244"
              rx="10"
              fill="#FFFFFF"
              stroke="#CBD5E1"
              strokeWidth="1.5"
            />

            {/* Wings */}
            <rect
              x="54"
              y="44"
              width="172"
              height="92"
              rx="6"
              fill={room.wing === 'West' ? '#EFF6FF' : '#F8FAFC'}
              stroke={room.wing === 'West' ? '#13315C' : '#E2E8F0'}
              strokeWidth={room.wing === 'West' ? 2 : 1}
            />
            <text x="140" y="64" textAnchor="middle" className="text-[10px] font-mono fill-[#64748B]">
              WEST WING (F{room.floor})
            </text>

            <rect
              x="234"
              y="44"
              width="172"
              height="92"
              rx="6"
              fill={room.wing === 'Center' ? '#EFF6FF' : '#F8FAFC'}
              stroke={room.wing === 'Center' ? '#13315C' : '#E2E8F0'}
              strokeWidth={room.wing === 'Center' ? 2 : 1}
            />
            <text x="320" y="64" textAnchor="middle" className="text-[10px] font-mono fill-[#64748B]">
              CENTER HALL (F{room.floor})
            </text>

            <rect
              x="414"
              y="44"
              width="172"
              height="92"
              rx="6"
              fill={room.wing === 'East' ? '#EFF6FF' : '#F8FAFC'}
              stroke={room.wing === 'East' ? '#13315C' : '#E2E8F0'}
              strokeWidth={room.wing === 'East' ? 2 : 1}
            />
            <text x="500" y="64" textAnchor="middle" className="text-[10px] font-mono fill-[#64748B]">
              EAST WING (F{room.floor})
            </text>

            {/* Concourse & Lift Core */}
            <rect
              x="210"
              y="175"
              width="220"
              height="62"
              rx="6"
              fill="#F8FAFC"
              stroke="#E2E8F0"
            />
            <text x="320" y="227" textAnchor="middle" className="text-[10px] font-semibold fill-[#64748B]">
              MAIN EXAMINATION CONCOURSE
            </text>

            {/* Entrance Gate Marker */}
            <rect x="260" y="250" width="120" height="24" rx="4" fill="#0B2545" />
            <text x="320" y="266" textAnchor="middle" className="text-[10px] font-semibold fill-white">
              SOUTH ENTRANCE
            </text>

            {/* Route Polyline */}
            <polyline
              points={polylinePoints}
              fill="none"
              stroke="#F28C28"
              strokeWidth="3.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray={reduceMotion ? undefined : '7 5'}
            >
              {!reduceMotion && (
                <animate
                  attributeName="stroke-dashoffset"
                  from="24"
                  to="0"
                  dur="1.4s"
                  repeatCount="indefinite"
                />
              )}
            </polyline>

            {/* Intermediate Waypoints */}
            {route.waypoints.slice(0, -1).map((wp, idx) => (
              <circle
                key={`${wp.label}-${idx}`}
                cx={wp.x}
                cy={wp.y}
                r="5"
                fill="#0B2545"
                stroke="#FFFFFF"
                strokeWidth="1.5"
              />
            ))}

            {/* Destination Room Node */}
            {dest && (
              <g transform={`translate(${dest.x}, ${dest.y})`}>
                <circle r="11" fill="#2E8B57" stroke="#FFFFFF" strokeWidth="2" />
                <rect
                  x="-54"
                  y="14"
                  width="108"
                  height="22"
                  rx="4"
                  fill="#0B2545"
                />
                <text
                  x="0"
                  y="28"
                  textAnchor="middle"
                  className="text-[10px] font-mono font-bold fill-white"
                >
                  {room.code} {seatLabel ? `· ${seatLabel}` : ''}
                </text>
              </g>
            )}
          </svg>
        </div>

        <div className="lg:col-span-5 space-y-3 text-xs">
          <div className="flex items-start gap-2">
            <MapPin className="w-4 h-4 text-[#F28C28] shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p className="font-semibold text-[#0B2545]">
                {room.code} — {room.name}
              </p>
              <p className="text-[#64748B]">
                {room.building} · Floor {room.floor} · {room.wing} Wing
              </p>
            </div>
          </div>

          <ol className="space-y-2 pt-1 border-t border-[#E2E8F0]">
            {route.textDirections.map((step, i) => (
              <li key={step} className="flex items-start gap-2 text-[#0B2545]">
                <span className="font-mono font-bold text-[#13315C] shrink-0">{i + 1}.</span>
                <span>{step}</span>
              </li>
            ))}
          </ol>

          <p className="text-[11px] text-[#64748B] pt-1">
            {route.requiresElevator
              ? 'Elevator / staircase transition required above Ground Floor.'
              : 'Direct step-free ground-floor corridor route.'}
          </p>
        </div>
      </div>
    </div>
  );
}

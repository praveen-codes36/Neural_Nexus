import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Navigation, Play } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import type { Policy } from '../../types/domain';
import type { BuildingNavigationRoute } from '../../utils/accessibilityLogic';

interface AccessibleBuildingRouteSvgProps {
  route: BuildingNavigationRoute;
  policy: Policy;
  reduceMotion: boolean;
}

export function AccessibleBuildingRouteSvg({
  route,
  policy,
  reduceMotion,
}: AccessibleBuildingRouteSvgProps) {
  const [stepIdx, setStepIdx] = useState(route.waypoints.length - 1);
  const [animating, setAnimating] = useState(false);

  useEffect(() => {
    setStepIdx(route.waypoints.length - 1);
    setAnimating(false);
  }, [route.room.id, route.waypoints.length]);

  useEffect(() => {
    if (!animating || reduceMotion) return;
    if (stepIdx >= route.waypoints.length - 1) {
      setAnimating(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setStepIdx((prev) => Math.min(route.waypoints.length - 1, prev + 1));
    }, 550);
    return () => window.clearTimeout(timer);
  }, [animating, stepIdx, route.waypoints.length, reduceMotion]);

  const replayRoute = () => {
    if (reduceMotion) {
      setStepIdx(route.waypoints.length - 1);
      return;
    }
    setStepIdx(0);
    setAnimating(true);
  };

  const pointsAttr = route.waypoints.map((w) => `${w.x},${w.y}`).join(' ');
  const activePoint =
    route.waypoints[Math.min(stepIdx, route.waypoints.length - 1)] ?? route.waypoints[0];
  const policyFlaggedUpperFloor =
    route.requiresElevator && policy.prioritizeGroundFloorForAccessibility;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          {route.stepFreeVerified ? (
            <span className="inline-flex items-center gap-1.5 font-semibold text-teal-700">
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              <span>Step-Free Ground-Floor Access Verified ({route.room.code})</span>
            </span>
          ) : policyFlaggedUpperFloor ? (
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#C0392B]">
              <AlertTriangle className="w-4 h-4" aria-hidden="true" />
              <span>
                Floor {route.room.floor} requires Elevator (Ground-Floor Priority Policy Active)
              </span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#13315C]">
              <Navigation className="w-4 h-4" aria-hidden="true" />
              <span>Elevator Route · Floor {route.room.floor}</span>
            </span>
          )}
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={reduceMotion}
          onClick={replayRoute}
        >
          <Play className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Replay Accessible Route</span>
        </Button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4 items-start">
        <div className="lg:col-span-3 border border-[#E2E8F0] rounded-lg bg-[#F8FAFC] p-3">
          <svg
            role="img"
            aria-label={`Accessible building pathway schematic for ${route.room.code} on Floor ${route.room.floor}, ${route.room.wing} Wing`}
            viewBox="0 0 640 310"
            className="w-full h-auto"
          >
            {/* Outer Complex Footprint */}
            <rect
              x={36}
              y={26}
              width={568}
              height={224}
              rx={8}
              fill="#FFFFFF"
              stroke="#CBD5E1"
              strokeWidth={2}
            />

            {/* Wings & Hall Blocks */}
            <rect
              x={60}
              y={44}
              width={160}
              height={68}
              rx={6}
              fill={route.room.wing === 'West' ? '#CCFBF1' : '#F1F5F9'}
              stroke={route.room.wing === 'West' ? '#0F766E' : '#94A3B8'}
              strokeWidth={route.room.wing === 'West' ? 2.2 : 1.2}
            />
            <text
              x={140}
              y={62}
              textAnchor="middle"
              fontSize="10"
              fontFamily="JetBrains Mono, monospace"
              fontWeight="700"
              fill="#0B2545"
            >
              WEST WING (F{route.room.floor})
            </text>

            <rect
              x={245}
              y={44}
              width={150}
              height={68}
              rx={6}
              fill={route.room.wing === 'Center' ? '#FEF3C7' : '#F1F5F9'}
              stroke={route.room.wing === 'Center' ? '#B45309' : '#94A3B8'}
              strokeWidth={route.room.wing === 'Center' ? 2.2 : 1.2}
            />
            <text
              x={320}
              y={62}
              textAnchor="middle"
              fontSize="10"
              fontFamily="JetBrains Mono, monospace"
              fontWeight="700"
              fill="#0B2545"
            >
              CENTER / MED BAY
            </text>

            <rect
              x={420}
              y={44}
              width={160}
              height={68}
              rx={6}
              fill={route.room.wing === 'East' ? '#CCFBF1' : '#F1F5F9'}
              stroke={route.room.wing === 'East' ? '#0F766E' : '#94A3B8'}
              strokeWidth={route.room.wing === 'East' ? 2.2 : 1.2}
            />
            <text
              x={500}
              y={62}
              textAnchor="middle"
              fontSize="10"
              fontFamily="JetBrains Mono, monospace"
              fontWeight="700"
              fill="#0B2545"
            >
              EAST WING (F{route.room.floor})
            </text>

            {/* Horizontal Wing Corridor */}
            <rect x={60} y={136} width={520} height={36} rx={4} fill="#E2E8F0" />

            {/* Central Lift Core */}
            <rect
              x={292}
              y={132}
              width={56}
              height={42}
              rx={4}
              fill={route.requiresElevator ? '#FEF3C7' : '#F8FAFC'}
              stroke={route.requiresElevator ? '#D97706' : '#94A3B8'}
              strokeWidth={1.5}
            />
            <text
              x={320}
              y={156}
              textAnchor="middle"
              fontSize="9"
              fontFamily="JetBrains Mono, monospace"
              fontWeight="700"
              fill="#0B2545"
            >
              LIFT CORE
            </text>

            {/* Ground Concourse */}
            <rect x={220} y={190} width={200} height={42} rx={4} fill="#EFF6FF" stroke="#BFDBFE" />
            <text
              x={320}
              y={224}
              textAnchor="middle"
              fontSize="9"
              fontFamily="Public Sans, sans-serif"
              fill="#1E3A8A"
            >
              Ground Floor Main Concourse
            </text>

            {/* Accessible South Porch Ramp Entrance */}
            <rect
              x={250}
              y={260}
              width={140}
              height={32}
              rx={5}
              fill="#0F766E"
            />
            <text
              x={320}
              y={280}
              textAnchor="middle"
              fontSize="10"
              fontFamily="JetBrains Mono, monospace"
              fontWeight="700"
              fill="#FFFFFF"
            >
              ACCESSIBLE RAMP
            </text>

            {/* Full Route Path */}
            <polyline
              points={pointsAttr}
              fill="none"
              stroke={policyFlaggedUpperFloor ? '#C0392B' : '#0F766E'}
              strokeWidth={3.5}
              strokeDasharray="6 4"
            />

            {/* Waypoints */}
            {route.waypoints.map((wp, idx) => {
              const reached = idx <= stepIdx;
              return (
                <g key={wp.label}>
                  <circle
                    cx={wp.x}
                    cy={wp.y}
                    r={6}
                    fill={
                      reached
                        ? policyFlaggedUpperFloor
                          ? '#C0392B'
                          : '#0F766E'
                        : '#CBD5E1'
                    }
                    stroke="#FFFFFF"
                    strokeWidth={2}
                  />
                </g>
              );
            })}

            {/* Active Moving Indicator */}
            {activePoint && (
              <circle
                cx={activePoint.x}
                cy={activePoint.y}
                r={9}
                fill="none"
                stroke="#F28C28"
                strokeWidth={3}
              />
            )}
          </svg>
        </div>

        {/* Accessible Text Step-by-Step Alternative */}
        <div className="lg:col-span-2 bg-white border border-[#E2E8F0] rounded-lg p-4 space-y-3">
          <h3 className="text-xs font-semibold text-[#0B2545] uppercase tracking-wider">
            Step-by-Step Accessible Directions
          </h3>
          <ol className="space-y-2 list-decimal list-inside text-xs text-[#0B2545]">
            {route.textDirections.map((step, i) => (
              <li key={i} className="leading-relaxed">
                {step}
              </li>
            ))}
          </ol>
          <div className="pt-2 border-t border-[#E2E8F0] text-[11px] font-mono text-[#64748B]">
            Target: {route.room.code} · {route.room.name} ({route.room.building})
          </div>
        </div>
      </div>
    </div>
  );
}

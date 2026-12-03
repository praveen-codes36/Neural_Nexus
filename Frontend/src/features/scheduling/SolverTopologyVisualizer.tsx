import { useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  Building2,
  CalendarClock,
  CheckCircle2,
  Clock,
  GraduationCap,
  Loader2,
  PauseCircle,
  UserCheck,
  XCircle,
} from 'lucide-react';
import type {
  GenerationJobPhase,
  SolverDomainKey,
  SolverDomainState,
  SolverStatusSnapshot,
} from '../../services/solverAdapter';
import { useUiStore } from '../../store/useUiStore';

interface SolverTopologyVisualizerProps {
  status: SolverStatusSnapshot | null;
  activeCourseCount: number;
  activeSlotCount: number;
  activeRoomCount: number;
  activeFacultyCount: number;
  activeTaCount: number;
}

const STATE_TREATMENT: Record<
  GenerationJobPhase,
  {
    label: string;
    badgeBg: string;
    badgeText: string;
    accentColor: string;
    description: string;
  }
> = {
  QUEUED: {
    label: 'QUEUED',
    badgeBg: 'bg-slate-700 text-slate-100 border-slate-500',
    badgeText: 'text-slate-200',
    accentColor: '#94A3B8',
    description: 'Job accepted by adapter queue and awaiting pre-solve pipeline start.',
  },
  VALIDATING: {
    label: 'VALIDATING',
    badgeBg: 'bg-sky-900/90 text-sky-100 border-sky-500/60',
    badgeText: 'text-sky-200',
    accentColor: '#38BDF8',
    description: 'Verifying student conflict graph, room capacities, and policy mandates.',
  },
  RUNNING: {
    label: 'RUNNING',
    badgeBg: 'bg-amber-500/20 text-amber-200 border-amber-400/60',
    badgeText: 'text-amber-200',
    accentColor: '#F28C28',
    description: 'Constraint solver executing slot placement, room seating, and duty balance.',
  },
  VALIDATING_RESULT: {
    label: 'VALIDATING RESULT',
    badgeBg: 'bg-indigo-900/90 text-indigo-100 border-indigo-400/60',
    badgeText: 'text-indigo-200',
    accentColor: '#818CF8',
    description: 'Independently auditing generated output against all mandatory constraints.',
  },
  COMPLETED: {
    label: 'COMPLETED',
    badgeBg: 'bg-emerald-900/90 text-emerald-100 border-emerald-500/60',
    badgeText: 'text-emerald-200',
    accentColor: '#2E8B57',
    description: 'Schedule validated with zero hard constraint violations.',
  },
  INFEASIBLE: {
    label: 'INFEASIBLE',
    badgeBg: 'bg-red-900/90 text-red-100 border-red-400/70',
    badgeText: 'text-red-200',
    accentColor: '#C0392B',
    description: 'No valid schedule satisfies all mandatory constraints and capacities.',
  },
  FAILED: {
    label: 'FAILED',
    badgeBg: 'bg-red-950 text-red-200 border-red-500/70',
    badgeText: 'text-red-200',
    accentColor: '#EF4444',
    description: 'Technical communication or optimization service error occurred.',
  },
  CANCELLED: {
    label: 'CANCELLED',
    badgeBg: 'bg-slate-800 text-slate-300 border-slate-600',
    badgeText: 'text-slate-300',
    accentColor: '#64748B',
    description: 'Generation job terminated by coordinator; previous schedule retained.',
  },
};

const DOMAIN_META: Array<{
  key: SolverDomainKey;
  title: string;
  icon: typeof CalendarClock;
  bullets: string[];
}> = [
  {
    key: 'timetable',
    title: 'Timetable',
    icon: CalendarClock,
    bullets: ['Course scheduling', 'Student conflicts', 'Examination slots'],
  },
  {
    key: 'classrooms',
    title: 'Classrooms',
    icon: Building2,
    bullets: ['Room capacity', 'Room availability', 'Seat allocation'],
  },
  {
    key: 'faculty',
    title: 'Faculty',
    icon: UserCheck,
    bullets: ['Faculty eligibility', 'Regular duties', 'Reserve duties'],
  },
  {
    key: 'teachingAssistants',
    title: 'Teaching Assistants',
    icon: GraduationCap,
    bullets: ['Staffing requirements', 'Availability', 'Workload fairness'],
  },
];

function domainStateStyles(state: SolverDomainState): string {
  switch (state) {
    case 'active':
      return 'border-[#F28C28] bg-[#13315C]';
    case 'passed':
      return 'border-[#2E8B57]/70 bg-[#102A43]';
    case 'warning':
      return 'border-[#F28C28]/70 bg-[#1A2942]';
    case 'blocked':
      return 'border-[#C0392B] bg-[#2D1418]';
    default:
      return 'border-slate-700 bg-[#0F2D52]';
  }
}

function DomainStatusIcon({ state }: { state: SolverDomainState }) {
  if (state === 'active') return <Loader2 className="w-3.5 h-3.5 text-[#F28C28] animate-spin" aria-hidden="true" />;
  if (state === 'passed') return <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />;
  if (state === 'warning') return <AlertTriangle className="w-3.5 h-3.5 text-[#F28C28]" aria-hidden="true" />;
  if (state === 'blocked') return <XCircle className="w-3.5 h-3.5 text-red-400" aria-hidden="true" />;
  return <PauseCircle className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />;
}

export function SolverTopologyVisualizer({
  status,
  activeCourseCount,
  activeSlotCount,
  activeRoomCount,
  activeFacultyCount,
  activeTaCount,
}: SolverTopologyVisualizerProps) {
  const reduceMotion = useUiStore((s) => s.reduceMotion);
  const [selectedDomain, setSelectedDomain] = useState<SolverDomainKey>('timetable');

  const phase: GenerationJobPhase = status?.state ?? 'QUEUED';
  const treatment = STATE_TREATMENT[phase];
  const isAnimating =
    !reduceMotion &&
    (phase === 'QUEUED' ||
      phase === 'VALIDATING' ||
      phase === 'RUNNING' ||
      phase === 'VALIDATING_RESULT');

  const showNumericProgressRing =
    Boolean(status?.supportsProgressPercent) &&
    typeof status?.progressPercent === 'number' &&
    Number.isFinite(status.progressPercent);

  const ringRadius = 26;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset =
    showNumericProgressRing && status?.progressPercent !== null && status?.progressPercent !== undefined
      ? ringCircumference - (Math.max(0, Math.min(100, status.progressPercent)) / 100) * ringCircumference
      : ringCircumference;

  const activeDomainMeta = DOMAIN_META.find((d) => d.key === selectedDomain) ?? DOMAIN_META[0];
  const activeDomainStatus = status?.domains[selectedDomain] ?? {
    status: 'idle' as SolverDomainState,
    detail: 'Ready for optimization pipeline',
  };

  return (
    <section
      aria-label="Optimization Engine Control Visualization"
      className="bg-[#0B2545] text-white border border-[#13315C] rounded-lg p-5 space-y-5"
    >
      {/* Top Control Header: State Badge + Honest Progress Treatment */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
        <div className="space-y-1 max-w-2xl">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-base font-display font-semibold text-white">
              Constraint Solver Architecture & Live State
            </h2>
            <span
              data-testid="solver-phase-badge"
              className={`px-2 py-0.5 text-[11px] font-mono font-semibold border rounded ${treatment.badgeBg}`}
            >
              {treatment.label}
            </span>
          </div>
          <p className="text-xs text-slate-300">
            {status?.stageLabel ?? treatment.description}
          </p>
          <p className="text-[11px] font-mono text-slate-400 tabular-nums">
            Scope: {activeCourseCount} courses · {activeSlotCount} slots · {activeRoomCount} rooms ·{' '}
            {activeFacultyCount} faculty · {activeTaCount} TAs
          </p>
        </div>

        {/* Progress Ring ONLY when backend actually supplies numeric % */}
        <div className="flex items-center gap-3 bg-[#091D36] border border-white/10 rounded-md px-3.5 py-2.5 shrink-0">
          {showNumericProgressRing ? (
            <>
              <svg width="64" height="64" viewBox="0 0 64 64" aria-label={`Solver progress ${status?.progressPercent}%`}>
                <circle
                  cx="32"
                  cy="32"
                  r={ringRadius}
                  fill="none"
                  stroke="rgba(255,255,255,0.12)"
                  strokeWidth="5"
                />
                <circle
                  cx="32"
                  cy="32"
                  r={ringRadius}
                  fill="none"
                  stroke={treatment.accentColor}
                  strokeWidth="5"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringOffset}
                  transform="rotate(-90 32 32)"
                />
                <text
                  x="32"
                  y="36"
                  textAnchor="middle"
                  className="fill-white font-mono text-xs font-semibold"
                >
                  {status?.progressPercent}%
                </text>
              </svg>
              <div className="text-xs">
                <p className="font-semibold text-white">Reported Progress</p>
                <p className="text-[11px] text-slate-300 font-mono tabular-nums">
                  Job {status?.jobId.slice(0, 14)}
                </p>
              </div>
            </>
          ) : (
            <div className="flex items-center gap-2.5 text-xs">
              {isAnimating ? (
                <Loader2 className="w-5 h-5 text-[#F28C28] animate-spin shrink-0" aria-hidden="true" />
              ) : (
                <Clock className="w-5 h-5 text-slate-300 shrink-0" aria-hidden="true" />
              )}
              <div>
                <p className="font-semibold text-white">
                  Phase: {treatment.label}
                </p>
                <p className="text-[11px] text-slate-300">
                  Deterministic phase tracking (no fabricated %)
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Interconnected Four-Domain Graph */}
      <div className="relative">
        {/* SVG Connection Lines between the 4 domains on desktop */}
        <svg
          className="hidden lg:block w-full h-7 pointer-events-none"
          viewBox="0 0 1000 32"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <line
            x1="125"
            y1="16"
            x2="875"
            y2="16"
            stroke="rgba(255,255,255,0.16)"
            strokeWidth="2"
          />
          {isAnimating && (
            <motion.line
              x1="125"
              y1="16"
              x2="875"
              y2="16"
              stroke={treatment.accentColor}
              strokeWidth="2.5"
              strokeDasharray="16 14"
              initial={{ strokeDashoffset: 0 }}
              animate={{ strokeDashoffset: -60 }}
              transition={{ repeat: Infinity, duration: 1.4, ease: 'linear' }}
            />
          )}
          {[125, 375, 625, 875].map((cx) => (
            <circle
              key={cx}
              cx={cx}
              cy="16"
              r="4.5"
              fill={treatment.accentColor}
            />
          ))}
        </svg>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {DOMAIN_META.map((domain, idx) => {
            const Icon = domain.icon;
            const nodeStatus = status?.domains[domain.key] ?? {
              status: 'idle' as SolverDomainState,
              detail: 'Awaiting generation request',
            };
            const isSelected = selectedDomain === domain.key;

            return (
              <motion.button
                key={domain.key}
                type="button"
                onClick={() => setSelectedDomain(domain.key)}
                initial={reduceMotion ? false : { opacity: 0.92, y: 2 }}
                animate={
                  reduceMotion
                    ? undefined
                    : {
                        opacity: 1,
                        y: 0,
                        scale: nodeStatus.status === 'active' ? 1.01 : 1,
                      }
                }
                transition={{ duration: 0.2, delay: reduceMotion ? 0 : idx * 0.04 }}
                className={`text-left border rounded-lg p-4 transition-colors cursor-pointer ${domainStateStyles(
                  nodeStatus.status
                )} ${
                  isSelected
                    ? 'ring-2 ring-white/50'
                    : 'hover:border-white/40'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 text-xs font-semibold text-white">
                    <Icon className="w-4 h-4 text-slate-200 shrink-0" aria-hidden="true" />
                    <span>{domain.title}</span>
                  </span>
                  <DomainStatusIcon state={nodeStatus.status} />
                </div>

                <p className="text-[11px] font-mono text-slate-300 mt-2 min-h-[2.25rem]">
                  {nodeStatus.detail}
                </p>

                <ul className="mt-3 pt-2.5 border-t border-white/10 space-y-1 text-[11px] text-slate-300">
                  {domain.bullets.map((b) => (
                    <li key={b}>· {b}</li>
                  ))}
                </ul>
              </motion.button>
            );
          })}
        </div>
      </div>

      {/* Selected Domain Inspector Strip */}
      <div className="bg-[#091D36] border border-white/10 rounded-md px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-white">
            Domain Focus — {activeDomainMeta.title}:
          </span>
          <span className="text-slate-300">{activeDomainStatus.detail}</span>
        </div>
        <span className="font-mono text-[11px] uppercase text-slate-300">
          State: {activeDomainStatus.status}
        </span>
      </div>
    </section>
  );
}

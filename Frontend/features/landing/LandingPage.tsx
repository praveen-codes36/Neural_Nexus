import React, { Suspense, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Accessibility,
  ArrowRight,
  Building2,
  CalendarClock,
  CheckCircle2,
  FlaskConical,
  Grid3X3,
  ShieldCheck,
  X,
} from 'lucide-react';
import { PublicHeader } from '../../components/layout/PublicHeader';
import { ErrorBoundary } from '../../components/feedback/ErrorBoundary';
import { useTranslation } from '../../hooks/useTranslation';
import { useAuthStore } from '../../store/useAuthStore';
import { useExaminationStore } from '../../store/useExaminationStore';
import { useResourceStore } from '../../store/useResourceStore';
import { useSchedulingStore } from '../../store/useSchedulingStore';
import { useUiStore } from '../../store/useUiStore';
import type { Room } from '../../types/domain';
import { ArchitecturalFallback2D } from './ArchitecturalFallback2D';
import { ParticleTimetableCanvas } from './ParticleTimetableCanvas';

const CampusBuilding3D = React.lazy(() => import('./CampusBuilding3D'));

function detectWebGlProfile(): { supported: boolean; isSoftwareGl: boolean } {
  if (typeof document === 'undefined') return { supported: false, isSoftwareGl: true };
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return { supported: false, isSoftwareGl: true };
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const rendererStr = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    const isSoftware = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(rendererStr);
    return { supported: true, isSoftwareGl: isSoftware };
  } catch {
    return { supported: false, isSoftwareGl: true };
  }
}

function AnimatedMetricValue({ target, suffix = '' }: { target: number; suffix?: string }) {
  const reduceMotion = useUiStore((s) => s.reduceMotion);
  const [value, setValue] = useState(reduceMotion ? target : 0);

  useEffect(() => {
    if (reduceMotion) {
      setValue(target);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const duration = 900;
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setValue(Math.round(target * eased));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, reduceMotion]);

  return (
    <span className="tabular-nums font-mono">
      {value}
      {suffix}
    </span>
  );
}

export function LandingPage() {
  const { t, language, setLanguage } = useTranslation();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const rooms = useResourceStore((s) => s.rooms);
  const students = useResourceStore((s) => s.students);
  const courses = useResourceStore((s) => s.courses);
  const slots = useExaminationStore((s) => s.slots);
  const validationReport = useSchedulingStore((s) => s.validationReport);
  const roomAllocations = useSchedulingStore((s) => s.roomAllocations);

  const { reduceMotion, toggleReduceMotion, highContrast, toggleHighContrast } = useUiStore();

  const [webglProfile] = useState(() => detectWebGlProfile());
  const [selectedRoom, setSelectedRoom] = useState<Room | null>(null);
  const [hoveredRoom, setHoveredRoom] = useState<Room | null>(null);
  const [floorFilter, setFloorFilter] = useState<number | 'all'>('all');

  const selectedRoomStats = useMemo(() => {
    if (!selectedRoom) return null;
    const allocs = roomAllocations.filter((ra) => ra.roomId === selectedRoom.id);
    const totalAssigned = allocs.reduce((sum, a) => sum + a.assignedStudentCount, 0);
    const avgUtil =
      allocs.length > 0
        ? Math.round(allocs.reduce((sum, a) => sum + a.utilizationPercent, 0) / allocs.length)
        : 0;
    return {
      activeSlots: allocs.length,
      totalAssigned,
      avgUtil,
    };
  }, [selectedRoom, roomAllocations]);

  const capabilities = [
    {
      index: '01',
      title: 'Constraint-Aware Timetable Generation',
      description:
        'Builds a course-student conflict graph across departments and open electives, enforcing minimum preparation gap days and daily exam limits.',
      icon: CalendarClock,
    },
    {
      index: '02',
      title: 'Department-Interleaved Seating Matrix',
      description:
        'Assigns row-and-column seating across multi-floor halls while separating same-department neighbors and reserving accessible front rows.',
      icon: Grid3X3,
    },
    {
      index: '03',
      title: 'Accessibility & Designated Sick-Room Routing',
      description:
        'Automatically routes candidates requiring step-free ground-floor access or medical isolation to compliant facilities before general allocation.',
      icon: Accessibility,
    },
    {
      index: '04',
      title: 'Balanced Invigilation & TA Duty Rosters',
      description:
        'Distributes Chief Invigilator, Invigilator, and Teaching Assistant assignments evenly across available faculty and scholars.',
      icon: ShieldCheck,
    },
    {
      index: '05',
      title: 'What-If Scenario Simulation & Validation Audit',
      description:
        'Evaluates policy changes—such as room closures or increased preparation gaps—without overwriting published schedules.',
      icon: FlaskConical,
    },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-[#F4F6F9] text-[#0B2545]">
      <PublicHeader />

      <main className="flex-1">
        {/* Hero Section + Interactive 3D University Complex */}
        <section id="campus-model" className="bg-white border-b border-[#E2E8F0] bg-arch-grid">
          <div className="max-w-[1280px] mx-auto px-6 py-12 lg:py-16 grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
            <div className="lg:col-span-5 flex flex-col justify-center">
              <p className="text-xs font-semibold tracking-wider text-[#13315C] uppercase">
                {t.landing.eyebrow}
              </p>
              <h1
                className="mt-3 font-display font-bold text-[#0B2545] tracking-tight leading-[1.1]"
                style={{ fontSize: 'clamp(2.15rem, 3.6vw, 3.25rem)', textWrap: 'balance' }}
              >
                {t.landing.headline}
              </h1>
              <p className="mt-4 text-base text-[#64748B] leading-relaxed max-w-xl">
                {t.landing.supporting}
              </p>

              <div className="mt-7 flex flex-wrap items-center gap-3">
                <Link
                  to={isAuthenticated ? '/dashboard' : '/login'}
                  className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-[#0B2545] rounded-md hover:bg-[#13315C] transition-colors whitespace-nowrap"
                >
                  <span>{t.landing.primaryCta}</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>
                <a
                  href="#capabilities"
                  className="inline-flex items-center gap-2 px-5 py-3 text-sm font-medium text-[#0B2545] bg-white border border-[#E2E8F0] rounded-md hover:bg-[#F4F6F9] transition-colors whitespace-nowrap"
                >
                  {t.landing.secondaryCta}
                </a>
              </div>
              <p className="mt-3 text-xs text-[#64748B]">
                Checking your exam hall?{' '}
                <Link
                  to="/find-my-seat"
                  className="font-semibold text-[#13315C] hover:underline underline-offset-4"
                >
                  {t.landing.studentPortalCta} →
                </Link>
              </p>

              <div className="mt-8 pt-6 border-t border-[#E2E8F0] grid grid-cols-3 gap-4 text-xs">
                <div>
                  <p className="text-[#64748B]">Sample Scope</p>
                  <p className="font-semibold text-[#0B2545] mt-0.5 tabular-nums">
                    8 Depts · {courses.length} Courses
                  </p>
                </div>
                <div>
                  <p className="text-[#64748B]">Examination Halls</p>
                  <p className="font-semibold text-[#0B2545] mt-0.5 tabular-nums">
                    6 Regular + 1 Sick Room
                  </p>
                </div>
                <div>
                  <p className="text-[#64748B]">Cycle Window</p>
                  <p className="font-semibold text-[#0B2545] mt-0.5 tabular-nums">
                    14 Days · 28 Slots
                  </p>
                </div>
              </div>
            </div>

            {/* Interactive 3D Building Viewport */}
            <div className="lg:col-span-7 flex flex-col">
              <div className="relative flex-1 min-h-[430px] lg:min-h-[490px] border border-[#E2E8F0] rounded-lg overflow-hidden bg-[#EEF2F7]">
                {!webglProfile.supported || reduceMotion ? (
                  <ArchitecturalFallback2D
                    rooms={rooms}
                    selectedRoomId={selectedRoom?.id ?? null}
                    onSelectRoom={(rm) => setSelectedRoom(rm)}
                    reason={!webglProfile.supported ? 'webgl-unavailable' : 'reduced-motion'}
                  />
                ) : (
                  <ErrorBoundary fallbackTitle="3D Architectural Viewport Unavailable">
                    <Suspense
                      fallback={
                        <div className="w-full h-full min-h-[430px] flex flex-col items-center justify-center bg-[#EEF2F7] text-xs text-[#64748B]">
                          <Building2 className="w-7 h-7 text-[#13315C] mb-2" aria-hidden="true" />
                          <span>Initializing 3D Campus Cutaway...</span>
                        </div>
                      }
                    >
                      <CampusBuilding3D
                        rooms={rooms}
                        selectedRoomId={selectedRoom?.id ?? null}
                        onSelectRoom={(rm) => setSelectedRoom(rm)}
                        onHoverRoom={(rm) => setHoveredRoom(rm)}
                        activeFloorFilter={floorFilter}
                        isSoftwareGl={webglProfile.isSoftwareGl}
                      />
                    </Suspense>
                  </ErrorBoundary>
                )}

                {/* Hover Room Tooltip Overlay */}
                {hoveredRoom && (
                  <div
                    role="status"
                    className="pointer-events-none absolute top-3 left-3 bg-white/95 border border-[#E2E8F0] rounded-md px-3 py-2 shadow-sm text-xs"
                  >
                    <p className="font-semibold text-[#0B2545] font-mono">
                      {hoveredRoom.code} · Floor {hoveredRoom.floor}
                    </p>
                    <p className="text-[#64748B]">
                      {hoveredRoom.name} · Capacity {hoveredRoom.capacity}
                    </p>
                  </div>
                )}

              </div>

              {/* Accessible Floor Filter & Keyboard Room Selector Bar */}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 bg-[#F4F6F9] border border-[#E2E8F0] rounded-md px-3 py-2">
                <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Floor filter">
                  {(['all', 1, 2, 3] as const).map((fl) => (
                    <button
                      key={String(fl)}
                      type="button"
                      onClick={() => setFloorFilter(fl)}
                      className={`px-2.5 py-1 text-xs font-medium rounded cursor-pointer transition-colors ${
                        floorFilter === fl
                          ? 'bg-[#0B2545] text-white'
                          : 'bg-white text-[#0B2545] border border-[#E2E8F0] hover:bg-slate-50'
                      }`}
                    >
                      {fl === 'all' ? 'All Floors' : `Floor ${fl}`}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Inspect classroom">
                  {rooms.map((rm) => (
                    <button
                      key={rm.id}
                      type="button"
                      onClick={() => setSelectedRoom(rm)}
                      className={`px-2 py-1 text-[11px] font-mono rounded border cursor-pointer ${
                        selectedRoom?.id === rm.id
                          ? 'bg-[#13315C] text-white border-[#13315C]'
                          : 'bg-white text-[#0B2545] border-[#E2E8F0] hover:border-[#13315C]'
                      }`}
                    >
                      {rm.code}
                    </button>
                  ))}
                </div>
              </div>

              {/* Non-overlapping Spatial Information Panel */}
              {selectedRoom && (
                <div
                  role="region"
                  aria-label={`Spatial details for ${selectedRoom.code}`}
                  className="mt-3 bg-white border border-[#E2E8F0] rounded-lg p-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-mono font-bold text-[#13315C]">
                        {selectedRoom.code} · Floor {selectedRoom.floor} ({selectedRoom.wing} Wing)
                      </p>
                      <h3 className="text-sm font-semibold text-[#0B2545] mt-0.5">
                        {selectedRoom.name}
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedRoom(null)}
                      aria-label="Close room information panel"
                      className="p-1 text-[#64748B] hover:text-[#0B2545] cursor-pointer"
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                  <div className="mt-3 pt-3 border-t border-[#E2E8F0] grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs tabular-nums">
                    <div>
                      <span className="text-[#64748B] block">Seating Grid</span>
                      <span className="font-semibold text-[#0B2545]">
                        {selectedRoom.rows} × {selectedRoom.columns} ({selectedRoom.capacity} seats)
                      </span>
                    </div>
                    <div>
                      <span className="text-[#64748B] block">Designation</span>
                      <span className="font-semibold text-[#0B2545]">
                        {selectedRoom.isSickRoom
                          ? 'Medical Sick Room'
                          : selectedRoom.accessible
                            ? 'Accessible Ground Hall'
                            : 'Standard Exam Hall'}
                      </span>
                    </div>
                    {selectedRoomStats && (
                      <>
                        <div>
                          <span className="text-[#64748B] block">Active Seed Slots</span>
                          <span className="font-semibold text-[#0B2545]">
                            {selectedRoomStats.activeSlots} slots
                          </span>
                        </div>
                        <div>
                          <span className="text-[#64748B] block">Mean Utilization</span>
                          <span className="font-semibold text-[#0B2545]">
                            {selectedRoomStats.avgUtil}%
                          </span>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Impact Metrics Strip (Explicitly Labelled Sample Dataset) */}
        <section id="impact" className="max-w-[1280px] mx-auto px-6 py-12">
          <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
            <div>
              <h2 className="text-xl font-display font-bold text-[#0B2545]">
                {t.landing.impactTitle}
              </h2>
              <p className="text-xs text-[#64748B] mt-1 max-w-2xl">
                {t.landing.impactDisclaimer}
              </p>
            </div>
            <span className="text-xs font-medium text-[#F28C28]">
              Illustrative Sample Dataset · Development Seed
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-[#E2E8F0] rounded-lg p-5">
              <p className="text-xs font-medium text-[#64748B]">Students Managed (Sample)</p>
              <p className="text-3xl font-bold text-[#0B2545] mt-2">
                <AnimatedMetricValue target={students.length} />
              </p>
              <p className="text-xs text-[#64748B] mt-2">Across 8 engineering & humanities depts</p>
            </div>

            <div className="bg-white border border-[#E2E8F0] rounded-lg p-5">
              <p className="text-xs font-medium text-[#64748B]">Examination Sessions Organized</p>
              <p className="text-3xl font-bold text-[#0B2545] mt-2">
                <AnimatedMetricValue target={slots.length} />
              </p>
              <p className="text-xs text-[#64748B] mt-2">14-day window (Forenoon & Afternoon)</p>
            </div>

            <div className="bg-white border border-[#E2E8F0] rounded-lg p-5">
              <p className="text-xs font-medium text-[#64748B]">Constraints Verified</p>
              <p className="text-3xl font-bold text-[#0B2545] mt-2">
                <AnimatedMetricValue target={validationReport?.totalChecksRun ?? 6} />
              </p>
              <p className="text-xs text-[#64748B] mt-2">
                Clashes, gaps, capacity, seating, a11y, duty
              </p>
            </div>

            <div className="bg-white border border-[#E2E8F0] rounded-lg p-5">
              <p className="text-xs font-medium text-[#64748B]">Computed Room Utilization</p>
              <p className="text-3xl font-bold text-[#0B2545] mt-2">
                <AnimatedMetricValue target={validationReport?.averageRoomUtilization ?? 0} suffix="%" />
              </p>
              <p className="text-xs text-[#64748B] mt-2">
                Calculated from active sample seat matrix
              </p>
            </div>
          </div>
        </section>

        {/* Particle-to-Timetable Visualization */}
        <section className="max-w-[1280px] mx-auto px-6 pb-12">
          <ParticleTimetableCanvas />
        </section>

        {/* Capabilities & Product Architecture Preview */}
        <section id="capabilities" className="bg-white border-y border-[#E2E8F0] py-14">
          <div className="max-w-[1280px] mx-auto px-6">
            <div className="max-w-2xl mb-10">
              <h2 className="text-2xl font-display font-bold text-[#0B2545]">
                {t.landing.architectureTitle}
              </h2>
              <p className="text-sm text-[#64748B] mt-2 leading-relaxed">
                ExamSync separates institutional master registries, constraint policy configuration,
                solver execution, and public student lookup behind clean, auditable module boundaries.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {capabilities.map((cap) => {
                const Icon = cap.icon;
                return (
                  <div
                    key={cap.index}
                    className="border border-[#E2E8F0] rounded-lg p-5 bg-[#F4F6F9]/40 flex flex-col justify-between"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-3">
                        <span className="text-xs font-mono font-semibold text-[#13315C]">
                          {cap.index}.
                        </span>
                        <Icon className="w-4 h-4 text-[#13315C]" aria-hidden="true" />
                      </div>
                      <h3 className="text-base font-semibold text-[#0B2545]">{cap.title}</h3>
                      <p className="text-xs text-[#64748B] mt-2 leading-relaxed">
                        {cap.description}
                      </p>
                    </div>
                  </div>
                );
              })}

              <div className="border border-[#0B2545] rounded-lg p-5 bg-[#0B2545] text-white flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <span className="text-xs font-mono font-semibold text-[#F28C28]">06.</span>
                    <CheckCircle2 className="w-4 h-4 text-[#F28C28]" aria-hidden="true" />
                  </div>
                  <h3 className="text-base font-semibold">Public Student Seat Portal</h3>
                  <p className="text-xs text-slate-300 mt-2 leading-relaxed">
                    Zero-admin-privilege lookup portal where students check exam dates, halls,
                    seat coordinates, and verified accessibility arrangements by roll number.
                  </p>
                </div>
                <div className="mt-5">
                  <Link
                    to="/find-my-seat"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F28C28] hover:underline"
                  >
                    <span>Open Find My Seat</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="bg-white border-t border-[#E2E8F0] py-8">
        <div className="max-w-[1280px] mx-auto px-6 flex flex-wrap items-center justify-between gap-4 text-xs text-[#64748B]">
          <div>
            <p className="font-semibold text-[#0B2545]">
              ExamSync · {t.tagline}
            </p>
            <p className="mt-1">
              National-scale academic examination scheduling & resource architecture. Sample mode active.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => setLanguage(language === 'en' ? 'hi' : 'en')}
              className="px-2.5 py-1 border border-[#E2E8F0] rounded hover:bg-[#F4F6F9] text-[#0B2545] cursor-pointer"
            >
              Language: {language === 'en' ? 'English' : 'हिन्दी'}
            </button>
            <button
              type="button"
              onClick={toggleHighContrast}
              className="px-2.5 py-1 border border-[#E2E8F0] rounded hover:bg-[#F4F6F9] text-[#0B2545] cursor-pointer"
            >
              High Contrast: {highContrast ? 'On' : 'Off'}
            </button>
            <button
              type="button"
              onClick={toggleReduceMotion}
              className="px-2.5 py-1 border border-[#E2E8F0] rounded hover:bg-[#F4F6F9] text-[#0B2545] cursor-pointer"
            >
              Reduce Motion: {reduceMotion ? 'On' : 'Off'}
            </button>
            <Link to="/login" className="text-[#13315C] font-medium hover:underline">
              Admin Sign In
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}

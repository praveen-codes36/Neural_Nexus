import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Building2,
  Calendar,
  CalendarClock,
  CheckCircle2,
  Clock,
  Database,
  GraduationCap,
  RefreshCw,
  Server,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  Users,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { EmptyState, ErrorBanner, TableSkeleton } from '../../components/feedback/States';
import { Button } from '../../components/ui/Button';
import { Panel } from '../../components/ui/Card';
import { apiClient, type DashboardStats } from '../../services/apiClient';
import { useActivityStore } from '../../store/useActivityStore';
import { useAuthStore } from '../../store/useAuthStore';
import { useExaminationStore } from '../../store/useExaminationStore';
import { useInstitutionalStore } from '../../store/useInstitutionalStore';
import { useResourceStore } from '../../store/useResourceStore';
import { useSchedulingStore } from '../../store/useSchedulingStore';
import { useUiStore } from '../../store/useUiStore';
import type { ActivityCategory, ServiceConnectionStatus } from '../../types/domain';
import {
  computeExaminationTimeline,
  computeHistoricalComparison,
  computeReadinessChecks,
  computeResourceUtilizationCharts,
  evaluateSystemHealth,
  type ReadinessStatus,
} from '../../utils/dashboardMetrics';

function formatRelativeTime(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(iso).toLocaleDateString();
}

function ReadinessStatusLabel({ status }: { status: ReadinessStatus }) {
  if (status === 'Ready') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2E8B57]">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>Ready</span>
      </span>
    );
  }
  if (status === 'Attention') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F28C28]">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>Attention</span>
      </span>
    );
  }
  if (status === 'Failed') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#C0392B]">
        <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>Action Required</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#64748B]">
      <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>Pending</span>
    </span>
  );
}

function HealthStatusLabel({ status }: { status: ServiceConnectionStatus }) {
  switch (status) {
    case 'connected':
      return <span className="text-xs font-semibold text-[#2E8B57]">Connected</span>;
    case 'standby-seed':
      return <span className="text-xs font-semibold text-[#13315C]">Development Seed</span>;
    case 'checking':
      return <span className="text-xs font-semibold text-[#F28C28]">Checking...</span>;
    case 'unavailable':
      return <span className="text-xs font-semibold text-[#C0392B]">Unavailable</span>;
    default:
      return <span className="text-xs font-semibold text-[#64748B]">Unknown</span>;
  }
}

export function DashboardPage() {
  const navigate = useNavigate();
  const dataMode = useAuthStore((s) => s.dataMode);
  const apiBaseUrl = useAuthStore((s) => s.apiBaseUrl);
  const setDataMode = useAuthStore((s) => s.setDataMode);
  const reduceMotion = useUiStore((s) => s.reduceMotion);
  const pushToast = useUiStore((s) => s.pushToast);

  const departments = useInstitutionalStore((s) => s.departments);
  const institution = useInstitutionalStore((s) => s.institution);

  const students = useResourceStore((s) => s.students);
  const courses = useResourceStore((s) => s.courses);
  const registrations = useResourceStore((s) => s.registrations);
  const rooms = useResourceStore((s) => s.rooms);
  const faculty = useResourceStore((s) => s.faculty);
  const teachingAssistants = useResourceStore((s) => s.teachingAssistants);

  const slots = useExaminationStore((s) => s.slots);
  const policy = useExaminationStore((s) => s.policy);

  const timetable = useSchedulingStore((s) => s.timetable);
  const roomAllocations = useSchedulingStore((s) => s.roomAllocations);
  const facultyAssignments = useSchedulingStore((s) => s.facultyAssignments);
  const taAssignments = useSchedulingStore((s) => s.taAssignments);
  const generationJob = useSchedulingStore((s) => s.generationJob);
  const validationReport = useSchedulingStore((s) => s.validationReport);
  const lastSchedulingError = useSchedulingStore((s) => s.lastError);

  const {
    records: activityRecords,
    historicalBaseline,
    lastSyncedAt,
    probeResult,
    setProbeResult,
    markSynced,
  } = useActivityStore();

  const [departmentFilter, setDepartmentFilter] = useState<string>('all');
  const [sessionFilter, setSessionFilter] = useState<'all' | 'FN' | 'AN'>('all');
  const [activityFilter, setActivityFilter] = useState<'all' | ActivityCategory>('all');
  const [isCheckingHealth, setIsCheckingHealth] = useState(false);
  const [liveStats, setLiveStats] = useState<DashboardStats | null>(null);
  const [liveStatsError, setLiveStatsError] = useState<string | null>(null);

  useEffect(() => {
    if (dataMode !== 'live-api') {
      setLiveStats(null);
      setLiveStatsError(null);
      return;
    }

    const controller = new AbortController();
    setLiveStats(null);
    setLiveStatsError(null);
    void apiClient
      .fetchDashboardStats(controller.signal)
      .then(setLiveStats)
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setLiveStatsError(error instanceof Error ? error.message : 'Dashboard metrics failed.');
        }
      });

    return () => controller.abort();
  }, [dataMode, apiBaseUrl]);

  const availableFacultyCount = useMemo(
    () => faculty.filter((f) => f.available).length,
    [faculty]
  );
  const availableTaCount = useMemo(
    () => teachingAssistants.filter((t) => t.available).length,
    [teachingAssistants]
  );
  const regularRooms = useMemo(() => rooms.filter((r) => !r.isSickRoom), [rooms]);
  const sickRooms = useMemo(() => rooms.filter((r) => r.isSickRoom), [rooms]);
  const regularSeatsTotal = useMemo(
    () => regularRooms.reduce((sum, r) => sum + r.capacity, 0),
    [regularRooms]
  );

  const readinessChecks = useMemo(
    () =>
      computeReadinessChecks({
        departments,
        students,
        courses,
        registrations,
        rooms,
        faculty,
        policy,
        timetable,
        roomAllocations,
        generationJob,
        validationReport,
      }),
    [
      departments,
      students,
      courses,
      registrations,
      rooms,
      faculty,
      policy,
      timetable,
      roomAllocations,
      generationJob,
      validationReport,
    ]
  );

  const readyGatesCount = useMemo(
    () => readinessChecks.filter((c) => c.status === 'Ready').length,
    [readinessChecks]
  );

  const chartsData = useMemo(
    () =>
      computeResourceUtilizationCharts({
        departments,
        courses,
        registrations,
        rooms,
        faculty,
        teachingAssistants,
        slots,
        timetable,
        roomAllocations,
        facultyAssignments,
        taAssignments,
        departmentFilter,
        sessionFilter,
      }),
    [
      departments,
      courses,
      registrations,
      rooms,
      faculty,
      teachingAssistants,
      slots,
      timetable,
      roomAllocations,
      facultyAssignments,
      taAssignments,
      departmentFilter,
      sessionFilter,
    ]
  );

  const timelineDays = useMemo(
    () =>
      computeExaminationTimeline({
        slots,
        courses,
        timetable,
        roomAllocations,
        departmentFilter,
        sessionFilter,
      }),
    [slots, courses, timetable, roomAllocations, departmentFilter, sessionFilter]
  );

  const filteredActivity = useMemo(() => {
    return activityRecords
      .filter((r) => activityFilter === 'all' || r.category === activityFilter)
      .slice(0, 8);
  }, [activityRecords, activityFilter]);

  const systemHealth = useMemo(
    () =>
      evaluateSystemHealth({
        dataMode,
        apiBaseUrl,
        isChecking: isCheckingHealth,
        probeResult,
        lastSyncedAt,
      }),
    [dataMode, apiBaseUrl, isCheckingHealth, probeResult, lastSyncedAt]
  );

  const handleVerifySystemHealth = async () => {
    setIsCheckingHealth(true);
    try {
      const res = await apiClient.checkHealth();
      if (dataMode === 'live-api') {
        setProbeResult({
          checkedAt: new Date().toISOString(),
          reachable: true,
          databaseConnected:
            typeof res.databaseConnected === 'boolean' ? res.databaseConnected : null,
          optimizerConnected:
            typeof res.optimizerConnected === 'boolean' ? res.optimizerConnected : null,
          detail: `Connected (${res.status})`,
        });
        markSynced(res.timestamp);
        pushToast({ title: 'Live API health verified', variant: 'success' });
      } else {
        setProbeResult({
          checkedAt: new Date().toISOString(),
          reachable: false,
          databaseConnected: null,
          optimizerConnected: true,
          detail: 'Development seed adapter active (no live backend request issued)',
        });
        pushToast({
          title: 'Development seed adapter verified',
          description: 'Switch to Live API mode in Settings to connect a backend server.',
          variant: 'info',
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Backend connection failed';
      setProbeResult({
        checkedAt: new Date().toISOString(),
        reachable: false,
        databaseConnected: false,
        optimizerConnected: false,
        detail: msg,
      });
      pushToast({ title: 'Backend health check failed', description: msg, variant: 'error' });
    } finally {
      setIsCheckingHealth(false);
    }
  };

  const kpiCards = [
    {
      label: 'Total registered students',
      value:
        dataMode === 'live-api'
          ? (liveStats?.counts.students.toLocaleString() ?? '—')
          : students.length.toLocaleString(),
      supporting:
        dataMode === 'live-api'
          ? `${liveStats?.counts.registrations.toLocaleString() ?? '—'} database registrations`
          : `${registrations.length.toLocaleString()} course registrations`,
      comparison:
        dataMode === 'live-api'
          ? null
          : computeHistoricalComparison(students.length, historicalBaseline, 'studentCount'),
      icon: GraduationCap,
      to: '/students',
    },
    {
      label: 'Active courses',
      value:
        dataMode === 'live-api'
          ? (liveStats?.counts.courses.toLocaleString() ?? '—')
          : courses.length.toLocaleString(),
      supporting:
        dataMode === 'live-api'
          ? `${liveStats?.counts.examination_sessions ?? '—'} active examination sessions`
          : `${timetable?.entries.length ?? 0} scheduled · ${timetable?.unscheduledCourseIds.length ?? 0} unscheduled`,
      comparison:
        dataMode === 'live-api'
          ? null
          : computeHistoricalComparison(courses.length, historicalBaseline, 'courseCount'),
      icon: BookOpen,
      to: '/courses',
    },
    {
      label: 'Available examination rooms',
      value:
        dataMode === 'live-api'
          ? (liveStats?.counts.rooms.toLocaleString() ?? '—')
          : rooms.length.toLocaleString(),
      supporting:
        dataMode === 'live-api'
          ? `${liveStats?.resource_utilization.assigned_seats ?? '—'} assigned seats · ${liveStats?.resource_utilization.utilization_percent ?? '—'}% utilization`
          : `${regularRooms.length} regular (${regularSeatsTotal} seats) · ${sickRooms.length} sick room`,
      comparison:
        dataMode === 'live-api'
          ? null
          : computeHistoricalComparison(rooms.length, historicalBaseline, 'roomCount'),
      icon: Building2,
      to: '/infrastructure',
    },
    {
      label: 'Faculty available',
      value:
        dataMode === 'live-api'
          ? (liveStats?.counts.faculty.toLocaleString() ?? '—')
          : `${availableFacultyCount} / ${faculty.length}`,
      supporting:
        dataMode === 'live-api'
          ? `${liveStats?.counts.teaching_assistants ?? '—'} active teaching assistants`
          : `${facultyAssignments.length} duties assigned · ${availableTaCount} TAs ready`,
      comparison:
        dataMode === 'live-api'
          ? null
          : computeHistoricalComparison(
              availableFacultyCount,
              historicalBaseline,
              'availableFacultyCount'
            ),
      icon: Users,
      to: '/faculty',
    },
  ];

  const motionProps = reduceMotion
    ? {}
    : {
        initial: { opacity: 0, y: 6 },
        animate: { opacity: 1, y: 0 },
        transition: { duration: 0.18 },
      };

  return (
    <motion.div className="space-y-6" {...motionProps}>
      {/* Page Title & Primary Operations Bar */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-[#0B2545]">
            Examination Operations
          </h1>
          <p className="text-sm text-[#64748B] mt-1">
            Monitor institutional readiness, resource allocation and examination operations.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Link to="/scheduling">
            <Button variant="primary" size="sm">
              <CalendarClock className="w-4 h-4" aria-hidden="true" />
              <span>Schedule Generator</span>
            </Button>
          </Link>
          <Link to="/validation">
            <Button variant="outline" size="sm">
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              <span>Validation Centre</span>
            </Button>
          </Link>
        </div>
      </div>

      {/* Development Adapter Sample-Data Indicator */}
      {dataMode === 'development-seed' && (
        <div
          role="status"
          className="bg-white border border-[#E2E8F0] rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
        >
          <div className="flex items-center gap-2.5 text-[#0B2545]">
            <Database className="w-4 h-4 text-[#F28C28] shrink-0" aria-hidden="true" />
            <span>
              <strong className="font-semibold">Sample Data Mode (Development Adapter):</strong>{' '}
              Displaying deterministic synthetic data for {institution.shortName} ({institution.academicSession}).
              Live backend metrics require switching to Live API mode.
            </span>
          </div>
          <Link
            to="/settings"
            className="font-semibold text-[#13315C] hover:underline whitespace-nowrap shrink-0"
          >
            Configure Live API →
          </Link>
        </div>
      )}

      {/* Honest Error States */}
      {lastSchedulingError && (
        <ErrorBanner
          title="Scheduling Pipeline Error"
          message={lastSchedulingError}
          action={
            dataMode === 'live-api' ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setDataMode('development-seed')}
              >
                Switch to Development Seed
              </Button>
            ) : undefined
          }
        />
      )}

      {dataMode === 'live-api' && probeResult && !probeResult.reachable && (
        <ErrorBanner
          title="Live Backend Unreachable"
          message={probeResult.detail}
          action={
            <Button type="button" variant="outline" size="sm" onClick={handleVerifySystemHealth}>
              Retry Connection
            </Button>
          }
        />
      )}
      {dataMode === 'live-api' && liveStatsError && (
        <ErrorBanner title="Live Dashboard Metrics Unavailable" message={liveStatsError} />
      )}

      {/* A. KPI CARDS */}
      <section aria-label="Key Institutional Metrics" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <Link
              key={card.label}
              to={card.to}
              className="group bg-white border border-[#E2E8F0] rounded-lg p-5 hover:border-[#13315C] transition-colors flex flex-col justify-between gap-3"
            >
              <div className="flex items-start justify-between gap-3">
                <span className="text-xs font-medium text-[#64748B]">{card.label}</span>
                <Icon className="w-4 h-4 text-[#13315C] shrink-0" aria-hidden="true" />
              </div>

              <div>
                <p className="text-2xl font-mono font-bold text-[#0B2545] tabular-nums">
                  {card.value}
                </p>
                <p className="text-xs text-[#64748B] mt-1 tabular-nums">{card.supporting}</p>
              </div>

              <div className="pt-2.5 border-t border-[#E2E8F0] flex items-center justify-between text-xs">
                {card.comparison ? (
                  <span
                    className={`inline-flex items-center gap-1 font-medium tabular-nums ${
                      card.comparison.delta > 0
                        ? 'text-[#2E8B57]'
                        : card.comparison.delta < 0
                          ? 'text-[#F28C28]'
                          : 'text-[#64748B]'
                    }`}
                  >
                    {card.comparison.delta >= 0 ? (
                      <TrendingUp className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <TrendingDown className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>{card.comparison.label}</span>
                  </span>
                ) : (
                  <span className="text-[#64748B]">Current store record</span>
                )}
                <ArrowRight
                  className="w-3.5 h-3.5 text-[#13315C] opacity-70 group-hover:opacity-100 transition-opacity"
                  aria-hidden="true"
                />
              </div>
            </Link>
          );
        })}
      </section>

      {dataMode === 'live-api' && (
        <Panel
          title="Live Schedule Snapshot"
          subtitle={
            liveStats?.semester_id
              ? `Database metrics for semester ${liveStats.semester_id}`
              : 'Loading authorized statistics from the backend'
          }
        >
          {liveStats ? (
            <dl className="grid grid-cols-2 gap-4 text-sm md:grid-cols-4">
              <div>
                <dt className="text-xs text-[#64748B]">Latest run</dt>
                <dd className="mt-1 font-semibold">{liveStats.schedule.latest_run_status ?? 'No run'}</dd>
              </div>
              <div>
                <dt className="text-xs text-[#64748B]">Latest version</dt>
                <dd className="mt-1 font-semibold">
                  {liveStats.schedule.status
                    ? `${liveStats.schedule.status} · ${liveStats.schedule.validation_status}`
                    : 'No schedule'}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#64748B]">Validation</dt>
                <dd className="mt-1 font-semibold">
                  {liveStats.validation.status} · {liveStats.validation.violation_count} violation(s)
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#64748B]">Assignment utilization</dt>
                <dd className="mt-1 font-semibold">
                  {liveStats.resource_utilization.utilization_percent === null
                    ? 'Not available'
                    : `${liveStats.resource_utilization.utilization_percent}%`}
                </dd>
              </div>
            </dl>
          ) : liveStatsError ? (
            <p className="text-sm text-[#C0392B]">No live metrics are being displayed.</p>
          ) : (
            <p className="text-sm text-[#64748B]">Loading database-backed statistics…</p>
          )}
        </Panel>
      )}

      {dataMode === 'development-seed' && (
        <>
      {/* B. EXAMINATION READINESS */}
      <Panel
        title="Examination Readiness"
        subtitle="Operational gates computed directly from current dataset, policy, infrastructure, and validation states"
        actions={
          <span className="text-xs font-mono font-semibold text-[#0B2545] tabular-nums">
            {readyGatesCount} / {readinessChecks.length} Gates Ready
          </span>
        }
      >
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {readinessChecks.map((check) => (
            <Link
              key={check.id}
              to={check.targetRoute}
              className="group p-4 border border-[#E2E8F0] rounded-md hover:border-[#0B2545] hover:bg-[#F4F6F9]/50 transition-colors flex flex-col justify-between gap-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-[#0B2545] group-hover:text-[#13315C]">
                  {check.label}
                </span>
                <ReadinessStatusLabel status={check.status} />
              </div>
              <p className="text-xs text-[#64748B] leading-relaxed tabular-nums">
                {check.summary}
              </p>
            </Link>
          ))}
        </div>
      </Panel>

      {/* C. RESOURCE UTILIZATION (Interactive Filters + 4 Recharts) */}
      <section aria-label="Resource Utilization Analytics" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-[#E2E8F0] rounded-lg px-5 py-3.5">
          <div>
            <h2 className="text-base font-semibold text-[#0B2545]">Resource Utilization</h2>
            <p className="text-xs text-[#64748B]">
              Filter room utilization, faculty & TA workloads, and department examination load
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <select
              aria-label="Filter utilization charts by department"
              value={departmentFilter}
              onChange={(e) => setDepartmentFilter(e.target.value)}
              className="px-3 py-1.5 text-xs bg-white border border-[#E2E8F0] rounded-md text-[#0B2545]"
            >
              <option value="all">All Departments ({departments.length})</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.code} · {d.name}
                </option>
              ))}
            </select>

            <div
              role="group"
              aria-label="Filter utilization charts by examination session"
              className="flex items-center p-1 bg-[#F4F6F9] border border-[#E2E8F0] rounded-md text-xs"
            >
              {(['all', 'FN', 'AN'] as const).map((sess) => (
                <button
                  key={sess}
                  type="button"
                  onClick={() => setSessionFilter(sess)}
                  className={`px-2.5 py-1 rounded cursor-pointer whitespace-nowrap transition-colors ${
                    sessionFilter === sess
                      ? 'bg-[#0B2545] text-white font-medium'
                      : 'text-[#64748B] hover:text-[#0B2545]'
                  }`}
                >
                  {sess === 'all' ? 'All Sessions' : sess === 'FN' ? 'Forenoon (FN)' : 'Afternoon (AN)'}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* 1. Classroom capacity utilization */}
          <Panel
            title="Classroom Capacity Utilization"
            subtitle="Average seat fill percentage across allocated slots"
            actions={
              <Link to="/seating" className="text-xs font-medium text-[#13315C] hover:underline whitespace-nowrap">
                Seating Matrix →
              </Link>
            }
          >
            {!timetable ? (
              <EmptyState
                title="No Classroom Allocations"
                description="Generate a schedule to compute hall capacity utilization."
              />
            ) : (
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartsData.classroomUtilization}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="code" tick={{ fontSize: 12, fill: '#0B2545' }} />
                    <YAxis domain={[0, 100]} unit="%" tick={{ fontSize: 12, fill: '#64748B' }} />
                    <Tooltip
                      formatter={(val) => [`${val ?? 0}%`, 'Avg Utilization']}
                      contentStyle={{ fontSize: '12px', borderColor: '#E2E8F0' }}
                    />
                    <Bar
                      dataKey="avgUtilization"
                      name="Avg Utilization %"
                      fill="#0B2545"
                      radius={[3, 3, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </Panel>

          {/* 2. Department-wise examination distribution */}
          <Panel
            title="Department-wise Examination Distribution"
            subtitle="Scheduled courses vs total department course catalogue"
            actions={
              <Link to="/timetable" className="text-xs font-medium text-[#13315C] hover:underline whitespace-nowrap">
                Master Timetable →
              </Link>
            }
          >
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartsData.departmentDistribution}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="code" tick={{ fontSize: 12, fill: '#0B2545' }} />
                  <YAxis tick={{ fontSize: 12, fill: '#64748B' }} />
                  <Tooltip contentStyle={{ fontSize: '12px', borderColor: '#E2E8F0' }} />
                  <Bar
                    dataKey="totalCourses"
                    name="Active Courses"
                    fill="#94A3B8"
                    radius={[3, 3, 0, 0]}
                  />
                  <Bar
                    dataKey="scheduledCourses"
                    name="Scheduled Courses"
                    fill="#13315C"
                    radius={[3, 3, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Panel>

          {/* 3. Faculty workload distribution */}
          <Panel
            title="Faculty Workload Distribution"
            subtitle="Number of faculty grouped by assigned invigilation duty load"
            actions={
              <Link to="/duties" className="text-xs font-medium text-[#13315C] hover:underline whitespace-nowrap">
                Duty Rosters →
              </Link>
            }
          >
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartsData.facultyWorkload}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="bucket" tick={{ fontSize: 12, fill: '#0B2545' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#64748B' }} />
                  <Tooltip
                    formatter={(val) => [`${val ?? 0} faculty`, 'Headcount']}
                    contentStyle={{ fontSize: '12px', borderColor: '#E2E8F0' }}
                  />
                  <Bar
                    dataKey="count"
                    name="Faculty Count"
                    fill="#13315C"
                    radius={[3, 3, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Panel>

          {/* 4. TA workload distribution */}
          <Panel
            title="TA Workload Distribution"
            subtitle="Teaching assistant allocation across hall assistant and escort duties"
            actions={
              <Link to="/teaching-assistants" className="text-xs font-medium text-[#13315C] hover:underline whitespace-nowrap">
                TA Registry →
              </Link>
            }
          >
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartsData.taWorkload}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="bucket" tick={{ fontSize: 12, fill: '#0B2545' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#64748B' }} />
                  <Tooltip
                    formatter={(val) => [`${val ?? 0} TAs`, 'Headcount']}
                    contentStyle={{ fontSize: '12px', borderColor: '#E2E8F0' }}
                  />
                  <Bar
                    dataKey="count"
                    name="Teaching Assistants"
                    fill="#F28C28"
                    radius={[3, 3, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Panel>
        </div>
      </section>

      {/* D. EXAMINATION TIMELINE */}
      <Panel
        title="Examination Timeline"
        subtitle={`${institution.startDate} to ${institution.endDate} · Forenoon (FN) & Afternoon (AN) schedule density`}
        actions={
          <Link to="/timetable" className="text-xs font-medium text-[#13315C] hover:underline whitespace-nowrap">
            View Full Timetable →
          </Link>
        }
      >
        {!timetable ? (
          <EmptyState
            title="No Timetable Scheduled"
            description="Run the constraint scheduler to populate daily Forenoon and Afternoon examination sessions."
            actionLabel="Open Schedule Generator"
            onAction={() => navigate('/scheduling')}
          />
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
            {timelineDays.map((day) => (
              <Link
                key={day.dayIndex}
                to="/timetable"
                className="p-3 border border-[#E2E8F0] rounded-md hover:border-[#0B2545] transition-colors flex flex-col justify-between gap-2 bg-[#F4F6F9]/40"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-mono font-bold text-[#0B2545] tabular-nums">
                    Day {day.dayIndex}
                  </span>
                  <Calendar className="w-3.5 h-3.5 text-[#64748B]" aria-hidden="true" />
                </div>
                <p className="text-[11px] font-mono text-[#64748B] tabular-nums">{day.date}</p>
                <div className="pt-2 border-t border-[#E2E8F0] space-y-1 text-xs tabular-nums">
                  <div className="flex justify-between">
                    <span className="text-[#64748B]">FN</span>
                    <span className="font-mono font-semibold text-[#0B2545]">{day.fnCourses} courses</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#64748B]">AN</span>
                    <span className="font-mono font-semibold text-[#0B2545]">{day.anCourses} courses</span>
                  </div>
                  <div className="flex justify-between pt-1">
                    <span className="text-[#64748B]">Conflicts</span>
                    <span
                      className={`font-mono font-semibold ${
                        day.conflictsCount > 0 ? 'text-[#C0392B]' : 'text-[#2E8B57]'
                      }`}
                    >
                      {day.conflictsCount}
                    </span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </Panel>

      {/* E. RECENT ACTIVITY & F. SYSTEM HEALTH */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Panel
          title="Recent Activity"
          subtitle="Audit log of dataset imports, student/faculty updates, policy edits, and solver runs"
          className="lg:col-span-7"
          actions={
            <select
              aria-label="Filter recent activity by category"
              value={activityFilter}
              onChange={(e) => setActivityFilter(e.target.value as 'all' | ActivityCategory)}
              className="px-2.5 py-1.5 text-xs bg-white border border-[#E2E8F0] rounded-md text-[#0B2545]"
            >
              <option value="all">All Activity</option>
              <option value="dataset-import">Dataset Imports</option>
              <option value="student-update">Student Updates</option>
              <option value="faculty-change">Faculty Changes</option>
              <option value="policy-change">Policy Changes</option>
              <option value="generation-attempt">Generation Attempts</option>
            </select>
          }
          noPadding
        >
          {filteredActivity.length === 0 ? (
            <div className="p-6">
              <EmptyState
                title="No Matching Activity Records"
                description="Activity records appear automatically when you import datasets, edit registries, update policies, or run scheduling."
              />
            </div>
          ) : (
            <ul className="divide-y divide-[#E2E8F0]">
              {filteredActivity.map((item) => (
                <li key={item.id}>
                  <Link
                    to={item.targetRoute}
                    className="px-5 py-3.5 flex items-start justify-between gap-4 hover:bg-[#F4F6F9]/60 transition-colors"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <Activity className="w-4 h-4 text-[#13315C] shrink-0 mt-0.5" aria-hidden="true" />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#0B2545] truncate">{item.title}</p>
                        <p className="text-xs text-[#64748B] mt-0.5 line-clamp-2">{item.detail}</p>
                        <p className="text-[11px] text-[#64748B] mt-1">
                          {item.actor} · {item.category}
                        </p>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <span
                        className={`block text-xs font-semibold ${
                          item.status === 'failed'
                            ? 'text-[#C0392B]'
                            : item.status === 'warning'
                              ? 'text-[#F28C28]'
                              : 'text-[#2E8B57]'
                        }`}
                      >
                        {item.status === 'failed' ? 'Failed' : item.status === 'warning' ? 'Warning' : 'Recorded'}
                      </span>
                      <span className="block text-[11px] font-mono text-[#64748B] mt-0.5 tabular-nums">
                        {formatRelativeTime(item.timestamp)}
                      </span>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        {/* F. SYSTEM HEALTH */}
        <Panel
          title="System Health"
          subtitle="Honest adapter and service connectivity status"
          className="lg:col-span-5"
          actions={
            <Button
              type="button"
              variant="outline"
              size="sm"
              loading={isCheckingHealth}
              onClick={handleVerifySystemHealth}
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Check Health</span>
            </Button>
          }
        >
          {isCheckingHealth ? (
            <TableSkeleton rows={4} cols={2} />
          ) : (
            <div className="space-y-4">
              <div className="divide-y divide-[#E2E8F0] border border-[#E2E8F0] rounded-md">
                <div className="px-4 py-3 flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#0B2545]">
                      <Server className="w-3.5 h-3.5 text-[#13315C]" aria-hidden="true" />
                      <span>Backend connection</span>
                    </div>
                    <p className="text-xs text-[#64748B] mt-0.5">{systemHealth.backendMessage}</p>
                  </div>
                  <HealthStatusLabel status={systemHealth.backendStatus} />
                </div>

                <div className="px-4 py-3 flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#0B2545]">
                      <Database className="w-3.5 h-3.5 text-[#13315C]" aria-hidden="true" />
                      <span>Database connection</span>
                    </div>
                    <p className="text-xs text-[#64748B] mt-0.5">{systemHealth.databaseMessage}</p>
                  </div>
                  <HealthStatusLabel status={systemHealth.databaseStatus} />
                </div>

                <div className="px-4 py-3 flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#0B2545]">
                      <CalendarClock className="w-3.5 h-3.5 text-[#13315C]" aria-hidden="true" />
                      <span>Optimization service</span>
                    </div>
                    <p className="text-xs text-[#64748B] mt-0.5">{systemHealth.optimizerMessage}</p>
                  </div>
                  <HealthStatusLabel status={systemHealth.optimizerStatus} />
                </div>

                <div className="px-4 py-3 flex items-start justify-between gap-3 bg-[#F4F6F9]/50">
                  <div>
                    <p className="text-xs font-semibold text-[#0B2545]">Last successful synchronization</p>
                    <p className="text-xs font-mono text-[#64748B] mt-0.5 tabular-nums">
                      {systemHealth.lastSyncedAt
                        ? new Date(systemHealth.lastSyncedAt).toLocaleString()
                        : 'Never synced (local seed session)'}
                    </p>
                  </div>
                  <Link
                    to="/settings"
                    className="text-xs font-medium text-[#13315C] hover:underline whitespace-nowrap shrink-0"
                  >
                    Settings →
                  </Link>
                </div>
              </div>
            </div>
          )}
        </Panel>
      </div>
        </>
      )}
    </motion.div>
  );
}

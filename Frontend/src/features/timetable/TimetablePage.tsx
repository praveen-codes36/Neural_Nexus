import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Building2,
  CalendarDays,
  CalendarRange,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  LayoutGrid,
  Printer,
  RotateCcw,
  Search,
  Table2,
} from 'lucide-react';
import { DataTable, type ColumnDef } from '../../components/data-display/DataTable';
import { EmptyState } from '../../components/feedback/States';
import { Button } from '../../components/ui/Button';
import { useAuthStore } from '../../store/useAuthStore';
import { useExaminationStore } from '../../store/useExaminationStore';
import { useInstitutionalStore } from '../../store/useInstitutionalStore';
import { useResourceStore } from '../../store/useResourceStore';
import { useSchedulingStore } from '../../store/useSchedulingStore';
import { useUiStore } from '../../store/useUiStore';
import { serializeToCsv } from '../../utils/csvJsonIO';
import { downloadTextFile } from '../../utils/downloadFile';
import {
  buildTimetableExcelXml,
  buildTimetablePdfBytes,
  triggerBinaryDownload,
} from '../../utils/timetableExport';
import {
  buildEnrichedTimetableEvents,
  detectTimetableConflicts,
  groupEventsIntoWeeks,
  type EnrichedTimetableEvent,
} from '../../utils/timetableLogic';
import { ConflictVisualizationPanel } from './ConflictVisualizationPanel';
import { ExamDetailModal } from './ExamDetailModal';
import { TimetableCard } from './TimetableCard';

type TimetableViewMode = 'week' | 'day' | 'period' | 'session' | 'department' | 'semester';

const VIEW_TABS: Array<{
  id: TimetableViewMode;
  label: string;
  icon: typeof CalendarRange;
}> = [
    { id: 'week', label: 'Week View', icon: CalendarRange },
    { id: 'day', label: 'Day View', icon: CalendarDays },
    { id: 'period', label: 'Full Period', icon: LayoutGrid },
    { id: 'session', label: 'Session Grid', icon: Table2 },
    { id: 'department', label: 'Department-Wise', icon: Building2 },
    { id: 'semester', label: 'Semester-Wise', icon: GraduationCap },
  ];

export function TimetablePage() {
  const user = useAuthStore((s) => s.user);
  const dataMode = useAuthStore((s) => s.dataMode);
  const reduceMotion = useUiStore((s) => s.reduceMotion);
  const pushToast = useUiStore((s) => s.pushToast);

  const institution = useInstitutionalStore((s) => s.institution);
  const departments = useInstitutionalStore((s) => s.departments);
  const semesters = useInstitutionalStore((s) => s.semesters);

  const slots = useExaminationStore((s) => s.slots);
  const policy = useExaminationStore((s) => s.policy);

  const courses = useResourceStore((s) => s.courses);
  const rooms = useResourceStore((s) => s.rooms);
  const students = useResourceStore((s) => s.students);
  const registrations = useResourceStore((s) => s.registrations);
  const faculty = useResourceStore((s) => s.faculty);
  const teachingAssistants = useResourceStore((s) => s.teachingAssistants);

  const timetable = useSchedulingStore((s) => s.timetable);
  const seatAllocations = useSchedulingStore((s) => s.seatAllocations);
  const facultyAssignments = useSchedulingStore((s) => s.facultyAssignments);
  const taAssignments = useSchedulingStore((s) => s.taAssignments);
  const scheduleVersionId = useSchedulingStore((s) => s.scheduleVersionId);
  const scheduleVersionStatus = useSchedulingStore((s) => s.scheduleVersionStatus);
  const publishScheduleVersion = useSchedulingStore((s) => s.publishScheduleVersion);

  const [viewMode, setViewMode] = useState<TimetableViewMode>('week');
  const [searchQuery, setSearchQuery] = useState('');
  const [deptFilter, setDeptFilter] = useState<string>('all');
  const [semesterFilter, setSemesterFilter] = useState<string>('all');
  const [dateFilter, setDateFilter] = useState<string>('all');
  const [sessionFilter, setSessionFilter] = useState<'all' | 'FN' | 'AN'>('all');
  const [activeWeekNumber, setActiveWeekNumber] = useState<number>(1);
  const [activeDayDate, setActiveDayDate] = useState<string>('');
  const [selectedEvent, setSelectedEvent] = useState<EnrichedTimetableEvent | null>(null);
  const [publishingSchedule, setPublishingSchedule] = useState(false);

  const handlePublishSchedule = async () => {
    setPublishingSchedule(true);
    try {
      const published = await publishScheduleVersion();
      pushToast({
        title: `Schedule version ${published.id} published`,
        description: 'The backend independently validated and locked this schedule version.',
        variant: 'success',
      });
    } catch (error) {
      pushToast({
        title: 'Schedule publication failed',
        description: error instanceof Error ? error.message : 'The backend did not publish this version.',
        variant: 'error',
      });
    } finally {
      setPublishingSchedule(false);
    }
  };

  const conflictSummary = useMemo(
    () =>
      detectTimetableConflicts({
        timetable,
        slots,
        courses,
        registrations,
        students,
        policy,
      }),
    [timetable, slots, courses, registrations, students, policy]
  );

  const allEvents = useMemo(
    () =>
      buildEnrichedTimetableEvents({
        timetable,
        slots,
        courses,
        departments,
        semesters,
        rooms,
        faculty,
        teachingAssistants,
        facultyAssignments,
        taAssignments,
        seatAllocations,
        conflictsByCourseId: conflictSummary.conflictsByCourseId,
      }),
    [
      timetable,
      slots,
      courses,
      departments,
      semesters,
      rooms,
      faculty,
      teachingAssistants,
      facultyAssignments,
      taAssignments,
      seatAllocations,
      conflictSummary.conflictsByCourseId,
    ]
  );

  const availableDates = useMemo(() => {
    const dates = new Set<string>();
    for (const s of slots) {
      if (s.date) dates.add(s.date);
    }
    for (const ev of allEvents) {
      if (ev.date) dates.add(ev.date);
    }
    return Array.from(dates).sort();
  }, [slots, allEvents]);

  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allEvents.filter((ev) => {
      if (deptFilter !== 'all' && ev.deptCode !== deptFilter) return false;
      if (semesterFilter !== 'all' && ev.semesterId !== semesterFilter) return false;
      if (dateFilter !== 'all' && ev.date !== dateFilter) return false;
      if (sessionFilter !== 'all' && ev.session !== sessionFilter) return false;
      if (q) {
        const hit =
          ev.courseCode.toLowerCase().includes(q) ||
          ev.courseTitle.toLowerCase().includes(q) ||
          ev.roomsSummary.toLowerCase().includes(q) ||
          ev.deptCode.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [allEvents, deptFilter, semesterFilter, dateFilter, sessionFilter, searchQuery]);

  const weeks = useMemo(
    () => groupEventsIntoWeeks(filteredEvents, slots),
    [filteredEvents, slots]
  );

  const resolvedWeek =
    weeks.find((w) => w.weekNumber === activeWeekNumber) ?? weeks[0] ?? null;

  const filteredDayCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const ev of filteredEvents) {
      counts.set(ev.date, (counts.get(ev.date) ?? 0) + 1);
    }
    return counts;
  }, [filteredEvents]);

  const resolvedDayDate =
    dateFilter !== 'all'
      ? dateFilter
      : activeDayDate && availableDates.includes(activeDayDate)
        ? activeDayDate
        : availableDates.find((d) => (filteredDayCounts.get(d) ?? 0) > 0) ??
        availableDates[0] ??
        '';

  const dayEvents = useMemo(() => {
    const dayFiltered = filteredEvents.filter((ev) => ev.date === resolvedDayDate);
    return {
      FN: dayFiltered.filter((ev) => ev.session === 'FN'),
      AN: dayFiltered.filter((ev) => ev.session === 'AN'),
    };
  }, [filteredEvents, resolvedDayDate]);

  const periodDates = useMemo(() => {
    const sourceDates = dateFilter !== 'all' ? [dateFilter] : availableDates;
    return sourceDates.map((d) => {
      const evs = filteredEvents.filter((e) => e.date === d);
      const slotSample = slots.find((s) => s.date === d);
      return {
        date: d,
        dayIndex: slotSample?.dayIndex ?? evs[0]?.dayIndex ?? 0,
        FN: evs.filter((e) => e.session === 'FN'),
        AN: evs.filter((e) => e.session === 'AN'),
      };
    });
  }, [availableDates, dateFilter, filteredEvents, slots]);

  const groupedByDepartment = useMemo(() => {
    const map = new Map<string, { deptCode: string; deptName: string; events: EnrichedTimetableEvent[] }>();
    for (const ev of filteredEvents) {
      const key = ev.deptCode;
      const existing = map.get(key);
      if (existing) {
        existing.events.push(ev);
      } else {
        map.set(key, {
          deptCode: ev.deptCode,
          deptName: ev.deptName,
          events: [ev],
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.deptCode.localeCompare(b.deptCode));
  }, [filteredEvents]);

  const groupedBySemester = useMemo(() => {
    const map = new Map<
      string,
      { semesterId: string; semesterName: string; semesterNumber: number; events: EnrichedTimetableEvent[] }
    >();
    for (const ev of filteredEvents) {
      const key = ev.semesterName;
      const existing = map.get(key);
      if (existing) {
        existing.events.push(ev);
      } else {
        map.set(key, {
          semesterId: ev.semesterId,
          semesterName: ev.semesterName,
          semesterNumber: ev.semesterNumber,
          events: [ev],
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.semesterNumber - b.semesterNumber);
  }, [filteredEvents]);

  const hasActiveFilters =
    searchQuery.trim().length > 0 ||
    deptFilter !== 'all' ||
    semesterFilter !== 'all' ||
    dateFilter !== 'all' ||
    sessionFilter !== 'all';

  const filterSummary = useMemo(() => {
    const parts: string[] = [];
    if (deptFilter !== 'all') parts.push(`Dept: ${deptFilter}`);
    if (semesterFilter !== 'all') {
      const semName = semesters.find((s) => s.id === semesterFilter)?.name ?? semesterFilter;
      parts.push(`Sem: ${semName}`);
    }
    if (dateFilter !== 'all') parts.push(`Date: ${dateFilter}`);
    if (sessionFilter !== 'all') parts.push(`Session: ${sessionFilter}`);
    if (searchQuery.trim()) parts.push(`Query: "${searchQuery.trim()}"`);
    return parts.length > 0 ? parts.join(' | ') : 'All Scheduled Courses';
  }, [deptFilter, semesterFilter, dateFilter, sessionFilter, searchQuery, semesters]);

  const resetFilters = () => {
    setSearchQuery('');
    setDeptFilter('all');
    setSemesterFilter('all');
    setDateFilter('all');
    setSessionFilter('all');
  };

  const buildExportMeta = () => ({
    institutionName: institution.shortName || institution.name,
    academicSession: institution.academicSession,
    policyVersion: `v${timetable?.policyVersion ?? policy.version}`,
    filterSummary,
    generatedAt: new Date().toISOString(),
  });

  const handleExportCsv = () => {
    const csvRows = filteredEvents.map((ev) => ({
      dayIndex: ev.dayIndex,
      date: ev.date,
      session: ev.session,
      timeRange: ev.timeRange,
      durationMinutes: ev.durationMinutes,
      courseCode: ev.courseCode,
      courseTitle: ev.courseTitle,
      deptCode: ev.deptCode,
      semesterName: ev.semesterName,
      enrolledCount: ev.enrolledCount,
      roomsSummary: ev.roomsSummary,
      schedulingStatus: ev.schedulingStatus,
    }));
    downloadTextFile(
      'examsync-timetable.csv',
      serializeToCsv(csvRows),
      'text/csv'
    );
    pushToast({
      title: 'CSV Exported',
      description: `Exported ${filteredEvents.length} filtered examination entries.`,
      variant: 'success',
    });
  };

  const handleExportExcel = () => {
    const xml = buildTimetableExcelXml(filteredEvents, buildExportMeta());
    triggerBinaryDownload(
      'examsync-timetable.xls',
      xml,
      'application/vnd.ms-excel'
    );
    pushToast({
      title: 'Excel Workbook Exported',
      description: `Exported ${filteredEvents.length} filtered entries (.xls).`,
      variant: 'success',
    });
  };

  const handleExportPdf = () => {
    const bytes = buildTimetablePdfBytes(filteredEvents, buildExportMeta());
    triggerBinaryDownload('examsync-timetable.pdf', bytes, 'application/pdf');
    pushToast({
      title: 'PDF Timetable Exported',
      description: `Generated multi-page PDF with ${filteredEvents.length} filtered entries.`,
      variant: 'success',
    });
  };

  const handlePrint = () => {
    window.print();
  };

  const sessionGridColumns: ColumnDef<EnrichedTimetableEvent>[] = [
    {
      key: 'date',
      header: 'Day & Date',
      sortable: true,
      sortValue: (r) => r.dayIndex,
      render: (r) => (
        <div className="tabular-nums">
          <span className="font-mono font-semibold text-[#0B2545]">Day {r.dayIndex}</span>
          <span className="text-xs text-[#64748B] ml-2">{r.date}</span>
        </div>
      ),
    },
    {
      key: 'session',
      header: 'Session & Time',
      render: (r) => (
        <span className="font-mono text-xs text-[#13315C]">
          {r.session} · {r.timeRange} ({r.durationMinutes}m)
        </span>
      ),
    },
    {
      key: 'course',
      header: 'Course',
      sortable: true,
      sortValue: (r) => r.courseCode,
      render: (r) => (
        <div>
          <span className="font-mono font-semibold text-[#0B2545] mr-2">{r.courseCode}</span>
          <span className="text-xs text-[#0B2545]">{r.courseTitle}</span>
        </div>
      ),
    },
    {
      key: 'deptSem',
      header: 'Dept · Sem',
      render: (r) => (
        <span className="font-mono text-xs text-[#64748B]">
          {r.deptCode} · {r.semesterName.replace('Semester ', 'S')}
        </span>
      ),
    },
    {
      key: 'rooms',
      header: 'Allocated Rooms',
      render: (r) => <span className="font-mono text-xs text-[#0B2545]">{r.roomsSummary}</span>,
    },
    {
      key: 'enrolled',
      header: 'Registered',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.enrolledCount,
      render: (r) => <span className="font-mono font-semibold">{r.enrolledCount}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <span
          className={`text-xs font-semibold ${r.schedulingStatus === 'Conflict'
              ? 'text-[#C0392B]'
              : r.schedulingStatus === 'Under-Allocated'
                ? 'text-[#B45309]'
                : 'text-[#2E8B57]'
            }`}
        >
          {r.schedulingStatus}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      {/* Print-Only Institutional Header */}
      <div className="hidden print-only border-b-2 border-[#0B2545] pb-3 mb-4">
        <h1 className="text-xl font-bold text-[#0B2545]">
          {institution.name} ({institution.shortName}) — Examination Timetable
        </h1>
        <p className="text-xs text-[#64748B] font-mono mt-1">
          Session: {institution.academicSession} · Policy v{timetable?.policyVersion ?? policy.version} · Scope: {filterSummary} · Entries: {filteredEvents.length}
        </p>
      </div>

      {/* Screen Header + Export Actions */}
      <div className="flex flex-wrap items-start justify-between gap-4 no-print">
        <div className="min-w-[260px] flex-1">
          <h1 className="text-2xl font-display font-bold text-[#0B2545]">
            Master Examination Timetable
          </h1>
          <p className="text-xs text-[#64748B] mt-1 tabular-nums">
            Showing {filteredEvents.length} of {allEvents.length} scheduled examination entries · Source:{' '}
            <span className="font-mono text-[#13315C]">
              {timetable?.mode === 'live-api' || dataMode === 'live-api'
                ? 'External Solver Output'
                : 'Development Seed Schedule'}
            </span>{' '}
            · Policy v{timetable?.policyVersion ?? policy.version}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {dataMode === 'live-api' && scheduleVersionId !== null && (
            <Button
              type="button"
              variant="primary"
              size="sm"
              loading={publishingSchedule}
              disabled={scheduleVersionStatus === 'PUBLISHED'}
              onClick={handlePublishSchedule}
            >
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{scheduleVersionStatus === 'PUBLISHED' ? 'Published' : 'Publish Schedule'}</span>
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={filteredEvents.length === 0}
            onClick={handleExportPdf}
          >
            <FileText className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Export PDF</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={filteredEvents.length === 0}
            onClick={handleExportExcel}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Export Excel</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={filteredEvents.length === 0}
            onClick={handleExportCsv}
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Export CSV</span>
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={filteredEvents.length === 0}
            onClick={handlePrint}
          >
            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Print Timetable</span>
          </Button>
        </div>
      </div>

      {!timetable || timetable.entries.length === 0 ? (
        <EmptyState
          title="No Generated Timetable Available"
          description="Run the Intelligent Examination Schedule Generator to place courses into validated examination slots and rooms."
        />
      ) : (
        <>
          {/* Conflict Visualization Strip / Panel */}
          <ConflictVisualizationPanel
            summary={conflictSummary}
            userRole={user?.role ?? 'viewer'}
            onSelectCourseCode={(code) => {
              const target = allEvents.find((e) => e.courseCode === code);
              if (target) setSelectedEvent(target);
            }}
          />

          {/* Interactive View Switcher & Multi-Facet Filter Bar */}
          <div className="bg-white border border-[#E2E8F0] rounded-lg p-4 space-y-4 no-print">
            {/* 6 Calendar View Tabs */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] pb-3">
              <div
                role="tablist"
                aria-label="Timetable calendar views"
                className="flex flex-wrap items-center gap-1.5"
              >
                {VIEW_TABS.map((tab) => {
                  const Icon = tab.icon;
                  const active = viewMode === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setViewMode(tab.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${active
                          ? 'bg-[#0B2545] text-white font-semibold'
                          : 'bg-[#F4F6F9] text-[#0B2545] hover:bg-slate-200/70'
                        }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              <span className="text-xs font-mono text-[#64748B] tabular-nums">
                {filteredEvents.length} match(es)
              </span>
            </div>

            {/* Filter Controls */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
              <div className="relative lg:col-span-2">
                <Search
                  className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  aria-label="Search by course code, title, or room"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search course code, title, or room..."
                  className="w-full pl-8 pr-3 py-2 text-xs bg-white border border-[#E2E8F0] rounded-md text-[#0B2545] placeholder:text-[#64748B] focus:outline-none focus:border-[#0B2545]"
                />
              </div>

              <select
                aria-label="Filter by department"
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                className="px-3 py-2 text-xs bg-white border border-[#E2E8F0] rounded-md text-[#0B2545]"
              >
                <option value="all">All Departments</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.code}>
                    {d.code} — {d.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by semester"
                value={semesterFilter}
                onChange={(e) => setSemesterFilter(e.target.value)}
                className="px-3 py-2 text-xs bg-white border border-[#E2E8F0] rounded-md text-[#0B2545]"
              >
                <option value="all">All Semesters</option>
                {semesters.map((sem) => (
                  <option key={sem.id} value={sem.id}>
                    {sem.name} ({sem.academicYear})
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by examination date"
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value)}
                className="px-3 py-2 text-xs bg-white border border-[#E2E8F0] rounded-md text-[#0B2545]"
              >
                <option value="all">All Examination Dates</option>
                {availableDates.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>

              <div className="flex items-center gap-2">
                <select
                  aria-label="Filter by session"
                  value={sessionFilter}
                  onChange={(e) =>
                    setSessionFilter(e.target.value as 'all' | 'FN' | 'AN')
                  }
                  className="flex-1 px-3 py-2 text-xs bg-white border border-[#E2E8F0] rounded-md text-[#0B2545]"
                >
                  <option value="all">All Sessions</option>
                  <option value="FN">Forenoon (FN)</option>
                  <option value="AN">Afternoon (AN)</option>
                </select>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    title="Reset all filters"
                    aria-label="Reset all filters"
                    className="p-2 border border-[#E2E8F0] rounded-md text-[#0B2545] hover:bg-[#F4F6F9] cursor-pointer shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Empty Filter Match Guard */}
          {filteredEvents.length === 0 ? (
            <EmptyState
              title="No Courses Match Active Filters"
              description="Adjust or reset the active department, semester, date, session, or search filters to view scheduled examinations."
              actionLabel="Reset All Filters"
              onAction={resetFilters}
            />
          ) : (
            <motion.div
              key={viewMode}
              initial={reduceMotion ? false : { opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: reduceMotion ? 0 : 0.16 }}
              className="space-y-4"
            >
              {/* 1. WEEK VIEW */}
              {viewMode === 'week' && resolvedWeek && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-[#E2E8F0] rounded-lg px-4 py-2.5 no-print">
                    <span className="text-xs font-semibold text-[#0B2545]">
                      Weekly Examination Schedule
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {weeks.map((wk) => (
                        <button
                          key={wk.weekNumber}
                          type="button"
                          onClick={() => setActiveWeekNumber(wk.weekNumber)}
                          className={`px-3 py-1.5 text-xs font-mono rounded-md border transition-colors cursor-pointer ${resolvedWeek.weekNumber === wk.weekNumber
                              ? 'bg-[#0B2545] text-white border-[#0B2545] font-semibold'
                              : 'bg-white text-[#0B2545] border-[#E2E8F0] hover:bg-[#F4F6F9]'
                            }`}
                        >
                          {wk.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="overflow-x-auto pb-1">
                    <div className="min-w-[980px] grid grid-cols-7 gap-3">
                      {resolvedWeek.dates.map((dateStr) => {
                        const bucket = resolvedWeek.eventsByDate.get(dateStr) ?? {
                          FN: [],
                          AN: [],
                        };
                        const slotRef = slots.find((s) => s.date === dateStr);
                        return (
                          <div
                            key={dateStr}
                            className="bg-white border border-[#E2E8F0] rounded-lg flex flex-col overflow-hidden"
                          >
                            <div className="bg-[#F4F6F9] border-b border-[#E2E8F0] px-3 py-2 flex items-center justify-between text-xs">
                              <span className="font-mono font-semibold text-[#0B2545]">
                                {slotRef ? `Day ${slotRef.dayIndex}` : 'Exam Day'}
                              </span>
                              <span className="font-mono text-[11px] text-[#64748B]">
                                {dateStr}
                              </span>
                            </div>

                            {/* FN Track */}
                            <div className="p-2.5 space-y-2 border-b border-[#E2E8F0] flex-1">
                              <p className="text-[11px] font-mono font-semibold text-[#13315C]">
                                FN · 09:30–12:30 ({bucket.FN.length})
                              </p>
                              {bucket.FN.length === 0 ? (
                                <p className="text-[11px] text-[#64748B] italic py-2">
                                  No FN exams
                                </p>
                              ) : (
                                bucket.FN.map((ev) => (
                                  <TimetableCard
                                    key={ev.id}
                                    event={ev}
                                    onSelect={setSelectedEvent}
                                    compact
                                  />
                                ))
                              )}
                            </div>

                            {/* AN Track */}
                            <div className="p-2.5 space-y-2 flex-1">
                              <p className="text-[11px] font-mono font-semibold text-[#13315C]">
                                AN · 14:30–17:30 ({bucket.AN.length})
                              </p>
                              {bucket.AN.length === 0 ? (
                                <p className="text-[11px] text-[#64748B] italic py-2">
                                  No AN exams
                                </p>
                              ) : (
                                bucket.AN.map((ev) => (
                                  <TimetableCard
                                    key={ev.id}
                                    event={ev}
                                    onSelect={setSelectedEvent}
                                    compact
                                  />
                                ))
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* 2. DAY VIEW */}
              {viewMode === 'day' && (
                <div className="space-y-4">
                  <div className="bg-white border border-[#E2E8F0] rounded-lg p-3 flex flex-wrap items-center gap-1.5 no-print">
                    {availableDates.map((d) => {
                      const slotRef = slots.find((s) => s.date === d);
                      const isCurrent = d === resolvedDayDate;
                      const dayCount = filteredDayCounts.get(d) ?? 0;
                      return (
                        <button
                          key={d}
                          type="button"
                          onClick={() => setActiveDayDate(d)}
                          className={`px-2.5 py-1.5 text-xs font-mono rounded-md border transition-colors cursor-pointer tabular-nums ${isCurrent
                              ? 'bg-[#0B2545] text-white border-[#0B2545] font-semibold'
                              : dayCount > 0
                                ? 'bg-[#F8FAFC] text-[#0B2545] border-[#E2E8F0] hover:bg-slate-100'
                                : 'bg-white text-[#64748B] border-[#E2E8F0] opacity-70 hover:opacity-100'
                            }`}
                        >
                          {slotRef ? `D${slotRef.dayIndex}` : ''} · {d.slice(5)} ({dayCount})
                        </button>
                      );
                    })}
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {(['FN', 'AN'] as const).map((sess) => {
                      const list = dayEvents[sess];
                      return (
                        <div
                          key={sess}
                          className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden"
                        >
                          <div className="bg-[#F4F6F9] border-b border-[#E2E8F0] px-4 py-3 flex items-center justify-between">
                            <div>
                              <h2 className="text-sm font-semibold text-[#0B2545]">
                                {sess === 'FN' ? 'Forenoon Session (FN)' : 'Afternoon Session (AN)'}
                              </h2>
                              <p className="text-xs font-mono text-[#64748B]">
                                {resolvedDayDate} · {sess === 'FN' ? '09:30 – 12:30' : '14:30 – 17:30'}
                              </p>
                            </div>
                            <span className="font-mono text-xs font-semibold text-[#13315C]">
                              {list.length} exam(s)
                            </span>
                          </div>
                          <div className="p-4 space-y-3">
                            {list.length === 0 ? (
                              <p className="text-xs text-[#64748B] py-4 text-center">
                                No examinations matching active filters in this session.
                              </p>
                            ) : (
                              list.map((ev) => (
                                <TimetableCard
                                  key={ev.id}
                                  event={ev}
                                  onSelect={setSelectedEvent}
                                />
                              ))
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 3. FULL EXAMINATION-PERIOD VIEW */}
              {viewMode === 'period' && (
                <div className="space-y-3">
                  {periodDates.map((day) => (
                    <div
                      key={day.date}
                      className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden"
                    >
                      <div className="bg-[#F4F6F9] border-b border-[#E2E8F0] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-mono font-bold text-[#0B2545]">
                          Day {day.dayIndex} · {day.date}
                        </span>
                        <span className="font-mono text-[#64748B] tabular-nums">
                          {day.FN.length} FN · {day.AN.length} AN ·{' '}
                          {day.FN.reduce((s, e) => s + e.enrolledCount, 0) +
                            day.AN.reduce((s, e) => s + e.enrolledCount, 0)}{' '}
                          candidates
                        </span>
                      </div>
                      <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-[#E2E8F0]">
                        <div className="p-3.5 space-y-2.5">
                          <p className="text-[11px] font-mono font-semibold text-[#13315C]">
                            FORENOON (09:30–12:30)
                          </p>
                          {day.FN.length === 0 ? (
                            <p className="text-xs text-[#64748B] py-2">No FN courses scheduled.</p>
                          ) : (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                              {day.FN.map((ev) => (
                                <TimetableCard
                                  key={ev.id}
                                  event={ev}
                                  onSelect={setSelectedEvent}
                                  compact
                                />
                              ))}
                            </div>
                          )}
                        </div>
                        <div className="p-3.5 space-y-2.5">
                          <p className="text-[11px] font-mono font-semibold text-[#13315C]">
                            AFTERNOON (14:30–17:30)
                          </p>
                          {day.AN.length === 0 ? (
                            <p className="text-xs text-[#64748B] py-2">No AN courses scheduled.</p>
                          ) : (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                              {day.AN.map((ev) => (
                                <TimetableCard
                                  key={ev.id}
                                  event={ev}
                                  onSelect={setSelectedEvent}
                                  compact
                                />
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* 4. SESSION-BASED GRID */}
              {viewMode === 'session' && (
                <DataTable
                  data={filteredEvents}
                  columns={sessionGridColumns}
                  getRowId={(r) => r.id}
                  onRowClick={(r) => setSelectedEvent(r)}
                />
              )}

              {/* 5. DEPARTMENT-WISE VIEW */}
              {viewMode === 'department' && (
                <div className="space-y-4">
                  {groupedByDepartment.map((group) => (
                    <section
                      key={group.deptCode}
                      className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden"
                    >
                      <div className="bg-[#F4F6F9] border-b border-[#E2E8F0] px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h2 className="text-sm font-semibold text-[#0B2545]">
                            {group.deptCode} — {group.deptName}
                          </h2>
                        </div>
                        <span className="font-mono text-xs text-[#13315C] tabular-nums">
                          {group.events.length} scheduled exam(s)
                        </span>
                      </div>
                      <div className="p-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                        {group.events.map((ev) => (
                          <TimetableCard
                            key={ev.id}
                            event={ev}
                            onSelect={setSelectedEvent}
                          />
                        ))}
                      </div>
                    </section>
                  ))}
                </div>
              )}

              {/* 6. SEMESTER-WISE VIEW */}
              {viewMode === 'semester' && (
                <div className="space-y-4">
                  {groupedBySemester.map((group) => (
                    <section
                      key={group.semesterName}
                      className="bg-white border border-[#E2E8F0] rounded-lg overflow-hidden"
                    >
                      <div className="bg-[#F4F6F9] border-b border-[#E2E8F0] px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                        <h2 className="text-sm font-semibold text-[#0B2545]">
                          {group.semesterName} Cohort Schedule
                        </h2>
                        <span className="font-mono text-xs text-[#13315C] tabular-nums">
                          {group.events.length} scheduled exam(s)
                        </span>
                      </div>
                      <div className="p-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                        {group.events.map((ev) => (
                          <TimetableCard
                            key={ev.id}
                            event={ev}
                            onSelect={setSelectedEvent}
                          />
                        ))}
                      </div>
                    </section>
                  ))}
                </div>
              )}
            </motion.div>
          )}
        </>
      )}

      {/* Exam Inspection Modal */}
      <ExamDetailModal
        event={selectedEvent}
        userRole={user?.role ?? 'viewer'}
        onClose={() => setSelectedEvent(null)}
      />
    </div>
  );
}

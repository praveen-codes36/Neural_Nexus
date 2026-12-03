import { useMemo, useState } from 'react';
import {
  BarChart3,
  Download,
  FileJson,
  FileSpreadsheet,
  Printer,
  ShieldCheck,
} from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Panel } from '../../components/ui/Card';
import { useAuthStore } from '../../store/useAuthStore';
import { useExaminationStore } from '../../store/useExaminationStore';
import { useInstitutionalStore } from '../../store/useInstitutionalStore';
import { useResourceStore } from '../../store/useResourceStore';
import { useSchedulingStore } from '../../store/useSchedulingStore';
import { downloadTextFile } from '../../utils/downloadFile';
import {
  buildCsvWithMetadataHeader,
  buildExcelCompatibleSpreadsheet,
  buildJsonReportEnvelope,
  buildReportMetadata,
  buildReportsDataset,
  type ReportFilterState,
} from '../../utils/reportsAnalyticsLogic';

type ReportSuiteTab = 'overview' | 'resources' | 'scheduling' | 'optimization';

export function ReportsPage() {
  const dataMode = useAuthStore((s) => s.dataMode);
  const { institution, departments } = useInstitutionalStore();
  const { slots, policy } = useExaminationStore();
  const { students, courses, registrations, rooms, faculty, teachingAssistants } =
    useResourceStore();
  const {
    timetable,
    roomAllocations,
    seatAllocations,
    facultyAssignments,
    taAssignments,
    validationReport,
    pastRuns,
    solverStatus,
  } = useSchedulingStore();

  const [activeTab, setActiveTab] = useState<ReportSuiteTab>('overview');
  const [filters, setFilters] = useState<ReportFilterState>({
    departmentId: 'all',
    session: 'all',
    roomId: 'all',
  });

  const dataset = useMemo(
    () =>
      buildReportsDataset({
        departments,
        students,
        courses,
        registrations,
        rooms,
        slots,
        faculty,
        teachingAssistants,
        policy,
        timetable,
        roomAllocations,
        seatAllocations,
        facultyAssignments,
        taAssignments,
        validationReport,
        pastRuns,
        solverStatus,
        filters,
      }),
    [
      departments,
      students,
      courses,
      registrations,
      rooms,
      slots,
      faculty,
      teachingAssistants,
      policy,
      timetable,
      roomAllocations,
      seatAllocations,
      facultyAssignments,
      taAssignments,
      validationReport,
      pastRuns,
      solverStatus,
      filters,
    ]
  );

  const currentMeta = useMemo(() => {
    const titles: Record<ReportSuiteTab, string> = {
      overview: 'Institutional Examination Overview Report',
      resources: 'Institutional Resource Utilization & Workload Report',
      scheduling: 'Examination Timetable & Preparation Gap Report',
      optimization: 'Optimization Solver & Validation Metrics Report',
    };
    return buildReportMetadata({
      institution,
      reportTitle: titles[activeTab],
      dataMode,
      filters,
      departments,
      rooms,
      validationReport,
    });
  }, [activeTab, institution, dataMode, filters, departments, rooms, validationReport]);

  const exportCurrentSuite = (format: 'csv' | 'excel' | 'json') => {
    if (format === 'json') {
      const payload =
        activeTab === 'overview'
          ? dataset.overview
          : activeTab === 'resources'
            ? {
                roomUtilization: dataset.roomUtilization,
                facultyWorkloads: dataset.facultyWorkloads,
                taWorkloads: dataset.taWorkloads,
                departmentExams: dataset.departmentExams,
                accessibilityAllocations: dataset.accessibilityAllocations,
              }
            : activeTab === 'scheduling'
              ? {
                  timetableRows: dataset.timetableRows,
                  sessionDistribution: dataset.sessionDistribution,
                  preparationGapRows: dataset.preparationGapRows,
                }
              : dataset.optimization;

      downloadTextFile(
        `examsync-${activeTab}-report.json`,
        buildJsonReportEnvelope(currentMeta, payload),
        'application/json'
      );
      return;
    }

    if (activeTab === 'overview') {
      const rows = [dataset.overview];
      const cols: Array<keyof typeof dataset.overview> = [
        'totalStudents',
        'scheduledCoursesCount',
        'totalCoursesCount',
        'totalSessionsUsed',
        'roomsUtilizedCount',
        'meanSeatUtilizationPercent',
        'facultyDutiesCount',
        'taDutiesCount',
        'validationStatus',
      ];
      if (format === 'csv') {
        downloadTextFile(
          'examsync-institutional-overview.csv',
          buildCsvWithMetadataHeader({ meta: currentMeta, records: rows, columns: cols }),
          'text/csv'
        );
      } else {
        downloadTextFile(
          'examsync-institutional-overview.xls',
          buildExcelCompatibleSpreadsheet({
            meta: currentMeta,
            records: rows,
            columns: cols.map((k) => ({ key: k, label: String(k) })),
          }),
          'application/vnd.ms-excel'
        );
      }
      return;
    }

    if (activeTab === 'resources') {
      const rows = dataset.roomUtilization;
      const cols: Array<keyof (typeof rows)[number]> = [
        'roomCode',
        'roomName',
        'building',
        'floor',
        'capacity',
        'slotAppearances',
        'totalSeatsOccupied',
        'meanUtilizationPercent',
      ];
      if (format === 'csv') {
        downloadTextFile(
          'examsync-resource-utilization.csv',
          buildCsvWithMetadataHeader({ meta: currentMeta, records: rows, columns: cols }),
          'text/csv'
        );
      } else {
        downloadTextFile(
          'examsync-resource-utilization.xls',
          buildExcelCompatibleSpreadsheet({
            meta: currentMeta,
            records: rows,
            columns: cols.map((k) => ({ key: k, label: String(k) })),
          }),
          'application/vnd.ms-excel'
        );
      }
      return;
    }

    if (activeTab === 'scheduling') {
      const rows = dataset.timetableRows;
      const cols: Array<keyof (typeof rows)[number]> = [
        'courseCode',
        'courseTitle',
        'deptCode',
        'date',
        'session',
        'enrolledCount',
        'rooms',
      ];
      if (format === 'csv') {
        downloadTextFile(
          'examsync-timetable-schedule.csv',
          buildCsvWithMetadataHeader({ meta: currentMeta, records: rows, columns: cols }),
          'text/csv'
        );
      } else {
        downloadTextFile(
          'examsync-timetable-schedule.xls',
          buildExcelCompatibleSpreadsheet({
            meta: currentMeta,
            records: rows,
            columns: cols.map((k) => ({ key: k, label: String(k) })),
          }),
          'application/vnd.ms-excel'
        );
      }
      return;
    }

    const optRows = [dataset.optimization];
    const optCols: Array<keyof typeof dataset.optimization> = [
      'latestRunId',
      'solverState',
      'scheduledRatioText',
      'hardViolationsCount',
      'softWarningsCount',
      'meanRoomUtilizationPercent',
      'solverDurationMs',
    ];
    if (format === 'csv') {
      downloadTextFile(
        'examsync-optimization-metrics.csv',
        buildCsvWithMetadataHeader({ meta: currentMeta, records: optRows, columns: optCols }),
        'text/csv'
      );
    } else {
      downloadTextFile(
        'examsync-optimization-metrics.xls',
        buildExcelCompatibleSpreadsheet({
          meta: currentMeta,
          records: optRows,
          columns: optCols.map((k) => ({ key: k, label: String(k) })),
        }),
        'application/vnd.ms-excel'
      );
    }
  };

  return (
    <div className="space-y-6">
      {/* Print-Only Formal Institutional Masthead */}
      <div className="hidden print-only border-b-2 border-[#0B2545] pb-4 mb-4">
        <p className="text-xs font-mono font-bold text-[#13315C] uppercase">
          {currentMeta.institutionName} ({currentMeta.institutionCode})
        </p>
        <h2 className="text-xl font-display font-bold text-[#0B2545] mt-1">
          {currentMeta.reportTitle}
        </h2>
        <div className="grid grid-cols-2 gap-2 text-xs text-[#64748B] mt-2">
          <span>Generated: {new Date(currentMeta.generatedAt).toLocaleString()}</span>
          <span>Data Source: {currentMeta.dataSource}</span>
          <span>Filters: {currentMeta.activeFiltersSummary}</span>
          <span>Validation: {currentMeta.validationStatusSummary}</span>
        </div>
      </div>

      {/* Screen Header */}
      <div className="no-print flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-[#0B2545]">
            Institutional Reports &amp; Analytics Centre
          </h1>
          <p className="text-xs text-[#64748B] mt-1 tabular-nums">
            {currentMeta.dataSource} · {currentMeta.activeFiltersSummary} · Validation:{' '}
            {currentMeta.validationStatusSummary}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => exportCurrentSuite('csv')}
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>CSV</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => exportCurrentSuite('excel')}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Excel (.xls)</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => exportCurrentSuite('json')}
          >
            <FileJson className="w-3.5 h-3.5" aria-hidden="true" />
            <span>JSON</span>
          </Button>
          <Button type="button" variant="primary" size="sm" onClick={() => window.print()}>
            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Print / PDF</span>
          </Button>
        </div>
      </div>

      {/* Active Report Filters & Suite Tabs */}
      <Panel className="no-print">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { key: 'overview', label: '1. Institutional Overview' },
                { key: 'resources', label: '2. Resource Reports' },
                { key: 'scheduling', label: '3. Scheduling Reports' },
                { key: 'optimization', label: '4. Optimization Reports' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md border cursor-pointer ${
                  activeTab === tab.key
                    ? 'bg-[#0B2545] text-white border-[#0B2545]'
                    : 'bg-white text-[#0B2545] border-[#E2E8F0] hover:bg-[#F8FAFC]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              aria-label="Filter reports by department"
              value={filters.departmentId}
              onChange={(e) => setFilters((f) => ({ ...f, departmentId: e.target.value }))}
              className="px-2.5 py-1.5 bg-white border border-[#E2E8F0] rounded-md text-[#0B2545]"
            >
              <option value="all">All Departments</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.code} — {d.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter reports by session"
              value={filters.session}
              onChange={(e) =>
                setFilters((f) => ({ ...f, session: e.target.value as 'all' | 'FN' | 'AN' }))
              }
              className="px-2.5 py-1.5 bg-white border border-[#E2E8F0] rounded-md text-[#0B2545]"
            >
              <option value="all">All Sessions</option>
              <option value="FN">Forenoon (FN)</option>
              <option value="AN">Afternoon (AN)</option>
            </select>

            <select
              aria-label="Filter reports by room"
              value={filters.roomId}
              onChange={(e) => setFilters((f) => ({ ...f, roomId: e.target.value }))}
              className="px-2.5 py-1.5 bg-white border border-[#E2E8F0] rounded-md text-[#0B2545]"
            >
              <option value="all">All Rooms</option>
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.code} ({r.capacity})
                </option>
              ))}
            </select>
          </div>
        </div>
      </Panel>

      {/* Suite 1: Institutional Overview */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 tabular-nums">
            {[
              { label: 'Total Students (Scoped)', val: dataset.overview.totalStudents },
              {
                label: 'Scheduled Courses',
                val: `${dataset.overview.scheduledCoursesCount} / ${dataset.overview.totalCoursesCount}`,
              },
              {
                label: 'Sessions Utilized',
                val: `${dataset.overview.totalSessionsUsed} / ${dataset.overview.totalSessionsAvailable}`,
              },
              {
                label: 'Rooms Utilized',
                val: `${dataset.overview.roomsUtilizedCount} / ${dataset.overview.totalRoomsAvailable}`,
              },
              {
                label: 'Mean Seat Utilization',
                val: `${dataset.overview.meanSeatUtilizationPercent}%`,
              },
              { label: 'Faculty Duties Assigned', val: dataset.overview.facultyDutiesCount },
              { label: 'TA Shifts Assigned', val: dataset.overview.taDutiesCount },
              { label: 'Validation Verdict', val: dataset.overview.validationStatus },
            ].map((kpi) => (
              <div key={kpi.label} className="bg-white border border-[#E2E8F0] rounded-lg p-4">
                <p className="text-xs text-[#64748B]">{kpi.label}</p>
                <p className="text-xl font-mono font-bold text-[#0B2545] mt-1">{kpi.val}</p>
              </div>
            ))}
          </div>

          <Panel
            title="Department-Wise Examination Summary"
            subtitle="Student count, courses, and allocated seats per department"
          >
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse tabular-nums">
                <thead>
                  <tr className="border-b border-[#E2E8F0] text-[#64748B]">
                    <th className="py-2 pr-4 font-semibold">Dept Code</th>
                    <th className="py-2 pr-4 font-semibold">Department Name</th>
                    <th className="py-2 pr-4 font-semibold text-right">Students</th>
                    <th className="py-2 pr-4 font-semibold text-right">Total Courses</th>
                    <th className="py-2 pr-4 font-semibold text-right">Scheduled</th>
                    <th className="py-2 font-semibold text-right">Seat Allocations</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {dataset.departmentExams.map((row) => (
                    <tr key={row.deptCode}>
                      <td className="py-2.5 pr-4 font-mono font-bold text-[#13315C]">
                        {row.deptCode}
                      </td>
                      <td className="py-2.5 pr-4 text-[#0B2545]">{row.deptName}</td>
                      <td className="py-2.5 pr-4 text-right font-mono">{row.studentCount}</td>
                      <td className="py-2.5 pr-4 text-right font-mono">{row.courseCount}</td>
                      <td className="py-2.5 pr-4 text-right font-mono">
                        {row.scheduledCourseCount}
                      </td>
                      <td className="py-2.5 text-right font-mono">{row.seatAllocationsCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </div>
      )}

      {/* Suite 2: Resource Reports */}
      {activeTab === 'resources' && (
        <div className="space-y-6">
          <Panel
            title="Room Utilization Report"
            subtitle="Active slot appearances, cumulative seats occupied, and mean room utilization"
          >
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse tabular-nums">
                <thead>
                  <tr className="border-b border-[#E2E8F0] text-[#64748B]">
                    <th className="py-2 pr-3 font-semibold">Room</th>
                    <th className="py-2 pr-3 font-semibold">Building &amp; Floor</th>
                    <th className="py-2 pr-3 font-semibold text-right">Capacity</th>
                    <th className="py-2 pr-3 font-semibold text-right">Slots Used</th>
                    <th className="py-2 pr-3 font-semibold text-right">Seats Occupied</th>
                    <th className="py-2 font-semibold text-right">Mean Utilization</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {dataset.roomUtilization.map((r) => (
                    <tr key={r.roomCode}>
                      <td className="py-2.5 pr-3 font-mono font-bold text-[#13315C]">
                        {r.roomCode}
                      </td>
                      <td className="py-2.5 pr-3 text-[#0B2545]">
                        {r.building} · Floor {r.floor} {r.accessible ? '(Accessible)' : ''}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono">{r.capacity}</td>
                      <td className="py-2.5 pr-3 text-right font-mono">{r.slotAppearances}</td>
                      <td className="py-2.5 pr-3 text-right font-mono">{r.totalSeatsOccupied}</td>
                      <td className="py-2.5 text-right font-mono font-semibold">
                        {r.meanUtilizationPercent}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Panel
              title="Faculty Duty Workload Summary"
              subtitle={`${dataset.facultyWorkloads.length} faculty members`}
            >
              <div className="overflow-x-auto max-h-80 overflow-y-auto">
                <table className="w-full text-left text-xs border-collapse tabular-nums">
                  <thead>
                    <tr className="border-b border-[#E2E8F0] text-[#64748B]">
                      <th className="py-2 pr-2 font-semibold">Faculty</th>
                      <th className="py-2 pr-2 font-semibold">Dept</th>
                      <th className="py-2 pr-2 font-semibold text-right">Regular</th>
                      <th className="py-2 pr-2 font-semibold text-right">Reserve</th>
                      <th className="py-2 font-semibold text-right">Total / Cap</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {dataset.facultyWorkloads.map((f) => (
                      <tr key={f.employeeCode}>
                        <td className="py-2 pr-2 font-medium text-[#0B2545]">
                          {f.name}{' '}
                          <span className="font-mono text-[#64748B] text-[10px]">
                            ({f.employeeCode})
                          </span>
                        </td>
                        <td className="py-2 pr-2 font-mono">{f.deptCode}</td>
                        <td className="py-2 pr-2 text-right font-mono">{f.regularDuties}</td>
                        <td className="py-2 pr-2 text-right font-mono">{f.reserveDuties}</td>
                        <td className="py-2 text-right font-mono font-semibold">
                          {f.totalDuties} / {f.quotaCap}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>

            <Panel
              title="TA Workload & Accessibility Allocation"
              subtitle={`${dataset.taWorkloads.length} TAs · ${dataset.accessibilityAllocations.length} accessibility candidates`}
            >
              <div className="overflow-x-auto max-h-80 overflow-y-auto space-y-4">
                <table className="w-full text-left text-xs border-collapse tabular-nums">
                  <thead>
                    <tr className="border-b border-[#E2E8F0] text-[#64748B]">
                      <th className="py-2 pr-2 font-semibold">TA Name</th>
                      <th className="py-2 pr-2 font-semibold">Program</th>
                      <th className="py-2 pr-2 font-semibold">Dept</th>
                      <th className="py-2 font-semibold text-right">Shifts / Max</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {dataset.taWorkloads.map((t) => (
                      <tr key={t.rollCode}>
                        <td className="py-2 pr-2 font-medium text-[#0B2545]">{t.name}</td>
                        <td className="py-2 pr-2 font-mono">{t.program}</td>
                        <td className="py-2 pr-2 font-mono">{t.deptCode}</td>
                        <td className="py-2 text-right font-mono font-semibold">
                          {t.dutyCount} / {t.maxDuties}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>
          </div>
        </div>
      )}

      {/* Suite 3: Scheduling Reports */}
      {activeTab === 'scheduling' && (
        <div className="space-y-6">
          <Panel
            title="Preparation Gap Report by Department"
            subtitle="Calendar day gap & tight-transition student counts across scheduled exams"
          >
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse tabular-nums">
                <thead>
                  <tr className="border-b border-[#E2E8F0] text-[#64748B]">
                    <th className="py-2 pr-3 font-semibold">Department</th>
                    <th className="py-2 pr-3 font-semibold text-right">Students</th>
                    <th className="py-2 pr-3 font-semibold text-right">Tight-Gap Students</th>
                    <th className="py-2 pr-3 font-semibold text-right">Min Observed Gap</th>
                    <th className="py-2 font-semibold text-right">Mean Calendar Gap</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {dataset.preparationGapRows.map((g) => (
                    <tr key={g.deptCode}>
                      <td className="py-2.5 pr-3 font-medium text-[#0B2545]">
                        <span className="font-mono font-bold text-[#13315C] mr-1.5">
                          {g.deptCode}
                        </span>
                        {g.deptName}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono">{g.studentCount}</td>
                      <td className="py-2.5 pr-3 text-right font-mono">{g.tightGapStudents}</td>
                      <td className="py-2.5 pr-3 text-right font-mono">
                        {g.minCalendarGapObserved}
                      </td>
                      <td className="py-2.5 text-right font-mono">{g.meanCalendarGap}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>

          <Panel
            title="Scheduled Examination Timetable Report"
            subtitle={`Showing ${dataset.timetableRows.length} scheduled course entries matching active filters`}
          >
            <div className="overflow-x-auto max-h-96 overflow-y-auto">
              <table className="w-full text-left text-xs border-collapse tabular-nums">
                <thead>
                  <tr className="border-b border-[#E2E8F0] text-[#64748B]">
                    <th className="py-2 pr-3 font-semibold">Course</th>
                    <th className="py-2 pr-3 font-semibold">Dept</th>
                    <th className="py-2 pr-3 font-semibold">Date &amp; Session</th>
                    <th className="py-2 pr-3 font-semibold text-right">Enrolled</th>
                    <th className="py-2 font-semibold">Allocated Rooms</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {dataset.timetableRows.slice(0, 80).map((row) => (
                    <tr key={row.courseCode}>
                      <td className="py-2 pr-3">
                        <span className="font-mono font-bold text-[#13315C] mr-1.5">
                          {row.courseCode}
                        </span>
                        <span className="text-[#0B2545]">{row.courseTitle}</span>
                      </td>
                      <td className="py-2 pr-3 font-mono">{row.deptCode}</td>
                      <td className="py-2 pr-3 font-mono">
                        {row.date} · {row.session}
                      </td>
                      <td className="py-2 pr-3 text-right font-mono">{row.enrolledCount}</td>
                      <td className="py-2 font-mono text-[#64748B]">{row.rooms || 'None'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </div>
      )}

      {/* Suite 4: Optimization Reports */}
      {activeTab === 'optimization' && (
        <Panel
          title="Optimization Run & Constraint Feasibility Report"
          subtitle="Strictly reflects metrics emitted by the active solver & independent validator (no fabricated objective scores)"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 tabular-nums">
            <div className="p-4 border border-[#E2E8F0] rounded-md bg-[#F8FAFC]">
              <span className="text-xs text-[#64748B] block">Latest Run ID</span>
              <span className="font-mono text-sm font-bold text-[#0B2545]">
                {dataset.optimization.latestRunId ?? 'None'}
              </span>
            </div>
            <div className="p-4 border border-[#E2E8F0] rounded-md bg-[#F8FAFC]">
              <span className="text-xs text-[#64748B] block">Solver Terminal State</span>
              <span className="font-mono text-sm font-bold text-[#0B2545]">
                {dataset.optimization.solverState}
              </span>
            </div>
            <div className="p-4 border border-[#E2E8F0] rounded-md bg-[#F8FAFC]">
              <span className="text-xs text-[#64748B] block">Scheduled Coverage</span>
              <span className="font-mono text-sm font-bold text-[#0B2545]">
                {dataset.optimization.scheduledRatioText}
              </span>
            </div>
            <div className="p-4 border border-[#E2E8F0] rounded-md bg-[#F8FAFC]">
              <span className="text-xs text-[#64748B] block">Policy Version</span>
              <span className="font-mono text-sm font-bold text-[#0B2545]">
                {dataset.optimization.policyVersion ?? 'N/A'}
              </span>
            </div>
            <div className="p-4 border border-[#E2E8F0] rounded-md bg-[#F8FAFC]">
              <span className="text-xs text-[#64748B] block">Hard Constraint Violations</span>
              <span className="font-mono text-sm font-bold text-[#0B2545]">
                {dataset.optimization.hardViolationsCount ?? 'Not checked'}
              </span>
            </div>
            <div className="p-4 border border-[#E2E8F0] rounded-md bg-[#F8FAFC]">
              <span className="text-xs text-[#64748B] block">Soft Optimization Notices</span>
              <span className="font-mono text-sm font-bold text-[#0B2545]">
                {dataset.optimization.softWarningsCount ?? 'Not checked'}
              </span>
            </div>
            <div className="p-4 border border-[#E2E8F0] rounded-md bg-[#F8FAFC]">
              <span className="text-xs text-[#64748B] block">Mean Room Utilization</span>
              <span className="font-mono text-sm font-bold text-[#0B2545]">
                {dataset.optimization.meanRoomUtilizationPercent !== null
                  ? `${dataset.optimization.meanRoomUtilizationPercent}%`
                  : 'N/A'}
              </span>
            </div>
            <div className="p-4 border border-[#E2E8F0] rounded-md bg-[#F8FAFC]">
              <span className="text-xs text-[#64748B] block">Measured Solver Runtime</span>
              <span className="font-mono text-sm font-bold text-[#0B2545]">
                {dataset.optimization.solverDurationMs !== null
                  ? `${dataset.optimization.solverDurationMs} ms`
                  : 'Not reported'}
              </span>
            </div>
          </div>

          <div className="mt-5 p-4 border border-[#E2E8F0] rounded-md bg-white flex items-start gap-3 text-xs">
            <BarChart3 className="w-4 h-4 text-[#13315C] shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p className="font-semibold text-[#0B2545]">
                Scalar Objective Score: Not Reported by Active Solver
              </p>
              <p className="text-[#64748B] mt-0.5">{dataset.optimization.notes}</p>
            </div>
          </div>

          <div className="mt-4 flex items-center gap-2 text-xs text-[#64748B]">
            <ShieldCheck className="w-4 h-4 text-[#2E8B57]" aria-hidden="true" />
            <span>
              Validation Reference: {currentMeta.validationStatusSummary} · Data Source:{' '}
              {currentMeta.dataSource}
            </span>
          </div>
        </Panel>
      )}
    </div>
  );
}

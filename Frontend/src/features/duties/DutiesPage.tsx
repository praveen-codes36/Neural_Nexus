import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Download,
  Scale,
  Users,
  X,
} from 'lucide-react';
import { DataTable, type ColumnDef } from '../../components/data-display/DataTable';
import { Button } from '../../components/ui/Button';
import { Panel } from '../../components/ui/Card';
import { useExaminationStore } from '../../store/useExaminationStore';
import { useInstitutionalStore } from '../../store/useInstitutionalStore';
import { useResourceStore } from '../../store/useResourceStore';
import { useSchedulingStore } from '../../store/useSchedulingStore';
import { useUiStore } from '../../store/useUiStore';
import { serializeToCsv } from '../../utils/csvJsonIO';
import { downloadTextFile } from '../../utils/downloadFile';
import {
  analyzeFacultyWorkloads,
  analyzeTaWorkloads,
  evaluateWorkloadFairness,
  type DutyCategory,
  type FacultyWorkloadSummary,
  type TaWorkloadSummary,
} from '../../utils/dutyRosterLogic';
import { DutyHeatmapGrid } from './DutyHeatmapGrid';
import { FairnessEqualizerPanel } from './FairnessEqualizerPanel';

type DutiesTab = 'faculty' | 'ta' | 'fairness' | 'heatmap';
type FacultyViewMode = 'faculty-wise' | 'date-wise' | 'department-wise';

export function DutiesPage() {
  const reduceMotion = useUiStore((s) => s.reduceMotion);
  const slots = useExaminationStore((s) => s.slots);
  const policy = useExaminationStore((s) => s.policy);
  const departments = useInstitutionalStore((s) => s.departments);
  const rooms = useResourceStore((s) => s.rooms);
  const faculty = useResourceStore((s) => s.faculty);
  const teachingAssistants = useResourceStore((s) => s.teachingAssistants);
  const facultyAssignments = useSchedulingStore((s) => s.facultyAssignments);
  const taAssignments = useSchedulingStore((s) => s.taAssignments);

  const [activeTab, setActiveTab] = useState<DutiesTab>('faculty');
  const [facultyViewMode, setFacultyViewMode] = useState<FacultyViewMode>('faculty-wise');
  const [dutyTypeFilter, setDutyTypeFilter] = useState<'all' | DutyCategory>('all');
  const [deptFilter, setDeptFilter] = useState<string>('all');
  const [selectedFacultyId, setSelectedFacultyId] = useState<string | null>(null);

  const facultySummaries = useMemo(
    () =>
      analyzeFacultyWorkloads({
        faculty,
        facultyAssignments,
        slots,
        rooms,
        departments,
        policy,
      }),
    [faculty, facultyAssignments, slots, rooms, departments, policy]
  );

  const taSummaries = useMemo(
    () =>
      analyzeTaWorkloads({
        teachingAssistants,
        taAssignments,
        slots,
        rooms,
        departments,
        policy,
      }),
    [teachingAssistants, taAssignments, slots, rooms, departments, policy]
  );

  const fairness = useMemo(
    () =>
      evaluateWorkloadFairness({
        facultySummaries,
        taSummaries,
        policy,
      }),
    [facultySummaries, taSummaries, policy]
  );

  const totalFacultyDuties = facultyAssignments.length;
  const totalTaShifts = taAssignments.length;
  const totalConflicts =
    facultySummaries.reduce((sum, f) => sum + f.policyViolations.length, 0) +
    taSummaries.reduce((sum, t) => sum + t.policyViolations.length, 0);

  const filteredFaculty = useMemo(() => {
    return facultySummaries.filter((fs) => {
      if (deptFilter !== 'all' && fs.deptCode !== deptFilter) return false;
      if (dutyTypeFilter !== 'all') {
        if (dutyTypeFilter === 'Regular' && fs.regularDuties === 0) return false;
        if (dutyTypeFilter === 'Reserve' && fs.reserveDuties === 0) return false;
        if (dutyTypeFilter === 'Sick-room' && fs.sickRoomDuties === 0) return false;
      }
      return true;
    });
  }, [facultySummaries, deptFilter, dutyTypeFilter]);

  const dateWiseRows = useMemo(() => {
    const list: Array<{
      id: string;
      date: string;
      dayIndex: number;
      session: 'FN' | 'AN';
      slotLabel: string;
      roomCode: string;
      facultyName: string;
      employeeCode: string;
      deptCode: string;
      dutyType: DutyCategory;
      role: string;
      conflict: boolean;
    }> = [];

    for (const fs of filteredFaculty) {
      for (const a of fs.assignments) {
        if (dutyTypeFilter !== 'all' && a.dutyType !== dutyTypeFilter) continue;
        list.push({
          id: a.assignmentId,
          date: a.date,
          dayIndex: a.dayIndex,
          session: a.session,
          slotLabel: a.slotLabel,
          roomCode: a.roomCode,
          facultyName: fs.faculty.name,
          employeeCode: fs.faculty.employeeCode,
          deptCode: fs.deptCode,
          dutyType: a.dutyType,
          role: a.role,
          conflict: a.isUnavailabilityConflict,
        });
      }
    }
    return list.sort(
      (a, b) =>
        a.dayIndex - b.dayIndex ||
        (a.session === b.session ? a.roomCode.localeCompare(b.roomCode) : a.session === 'FN' ? -1 : 1)
    );
  }, [filteredFaculty, dutyTypeFilter]);

  const deptWiseSummaries = useMemo(() => {
    return departments.map((dept) => {
      const members = facultySummaries.filter((f) => f.deptCode === dept.code);
      const regular = members.reduce((s, m) => s + m.regularDuties, 0);
      const reserve = members.reduce((s, m) => s + m.reserveDuties, 0);
      const sickRoom = members.reduce((s, m) => s + m.sickRoomDuties, 0);
      const total = members.reduce((s, m) => s + m.totalDuties, 0);
      const violations = members.filter((m) => m.policyViolations.length > 0).length;
      return {
        id: dept.id,
        deptCode: dept.code,
        deptName: dept.name,
        facultyCount: members.length,
        regular,
        reserve,
        sickRoom,
        total,
        meanPerFaculty: members.length > 0 ? Number((total / members.length).toFixed(1)) : 0,
        violations,
      };
    });
  }, [departments, facultySummaries]);

  const inspectedFaculty = useMemo(
    () => facultySummaries.find((f) => f.faculty.id === selectedFacultyId) ?? null,
    [facultySummaries, selectedFacultyId]
  );

  const facultyColumns: ColumnDef<FacultyWorkloadSummary>[] = [
    {
      key: 'code',
      header: 'Faculty ID',
      sortable: true,
      sortValue: (r) => r.faculty.employeeCode,
      render: (r) => (
        <span className="font-mono text-xs font-semibold text-[#13315C]">
          {r.faculty.employeeCode}
        </span>
      ),
    },
    {
      key: 'name',
      header: 'Name & Designation',
      render: (r) => (
        <div>
          <p className="font-medium text-[#0B2545] text-xs">{r.faculty.name}</p>
          <p className="text-[11px] text-[#64748B]">
            {r.faculty.designation} · {r.deptCode}
          </p>
        </div>
      ),
    },
    {
      key: 'regular',
      header: 'Regular',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.regularDuties,
      render: (r) => <span className="font-mono text-xs">{r.regularDuties}</span>,
    },
    {
      key: 'reserve',
      header: 'Reserve',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.reserveDuties,
      render: (r) => <span className="font-mono text-xs">{r.reserveDuties}</span>,
    },
    {
      key: 'sick',
      header: 'Sick-Room',
      align: 'right',
      render: (r) => <span className="font-mono text-xs">{r.sickRoomDuties}</span>,
    },
    {
      key: 'total',
      header: 'Assigned / Cap',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.totalDuties,
      render: (r) => (
        <span
          className={`font-mono text-xs font-semibold ${
            r.exceedsQuota ? 'text-[#C0392B]' : 'text-[#0B2545]'
          }`}
        >
          {r.totalDuties} / {r.effectiveQuotaCap} ({r.remainingQuota} left)
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Policy Check',
      render: (r) =>
        r.policyViolations.length > 0 ? (
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#C0392B]">
            <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{r.policyViolations.length} Flag(s)</span>
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#2E8B57]">
            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Within Quota</span>
          </span>
        ),
    },
  ];

  const taColumns: ColumnDef<TaWorkloadSummary>[] = [
    {
      key: 'code',
      header: 'TA ID',
      sortable: true,
      sortValue: (r) => r.ta.rollCode,
      render: (r) => (
        <span className="font-mono text-xs font-semibold text-[#13315C]">
          {r.ta.rollCode}
        </span>
      ),
    },
    {
      key: 'name',
      header: 'Teaching Assistant',
      render: (r) => (
        <div>
          <p className="font-medium text-[#0B2545] text-xs">{r.ta.name}</p>
          <p className="text-[11px] text-[#64748B]">
            {r.ta.program} · {r.deptCode}
          </p>
        </div>
      ),
    },
    {
      key: 'duties',
      header: 'Duties / Cap',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.dutyCount,
      render: (r) => (
        <span
          className={`font-mono text-xs font-semibold ${
            r.exceedsLimit ? 'text-[#C0392B]' : 'text-[#0B2545]'
          }`}
        >
          {r.dutyCount} / {r.maxDuties} ({r.remainingCapacity} free)
        </span>
      ),
    },
    {
      key: 'slots',
      header: 'Assigned Slots & Rooms',
      render: (r) => (
        <span className="font-mono text-[11px] text-[#64748B]">
          {r.assignments.length > 0
            ? r.assignments
                .slice(0, 3)
                .map((a) => `${a.date.slice(5)} ${a.session} (${a.roomCode})`)
                .join(' · ') + (r.assignments.length > 3 ? ` +${r.assignments.length - 3}` : '')
            : 'No shifts assigned'}
        </span>
      ),
    },
    {
      key: 'availability',
      header: 'Availability',
      render: (r) => (
        <span
          className={`text-xs font-semibold ${
            r.ta.available ? 'text-[#2E8B57]' : 'text-[#C0392B]'
          }`}
        >
          {r.ta.available ? 'Available' : 'Unavailable'}
        </span>
      ),
    },
  ];

  const handleExportFacultyCsv = () => {
    const rows = dateWiseRows.map((r) => ({
      date: r.date,
      session: r.session,
      slot: r.slotLabel,
      room: r.roomCode,
      employeeCode: r.employeeCode,
      facultyName: r.facultyName,
      department: r.deptCode,
      dutyType: r.dutyType,
      role: r.role,
      unavailabilityConflict: r.conflict ? 'Yes' : 'No',
    }));
    downloadTextFile('examsync-faculty-duties.csv', serializeToCsv(rows), 'text/csv');
  };

  const handleExportTaCsv = () => {
    const rows = taSummaries.flatMap((ts) =>
      ts.assignments.map((a) => ({
        rollCode: ts.ta.rollCode,
        name: ts.ta.name,
        program: ts.ta.program,
        department: ts.deptCode,
        date: a.date,
        session: a.session,
        roomCode: a.roomCode,
        role: a.role,
        dutyCount: ts.dutyCount,
        maxDuties: ts.maxDuties,
      }))
    );
    downloadTextFile('examsync-ta-duties.csv', serializeToCsv(rows), 'text/csv');
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-[#0B2545]">
            Faculty & Teaching Assistant Duty Management
          </h1>
          <p className="text-xs text-[#64748B] mt-1">
            Inspect invigilation rosters, designation quotas, TA workload fairness, and daily session schedules.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={dateWiseRows.length === 0}
            onClick={handleExportFacultyCsv}
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Export Faculty CSV</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={totalTaShifts === 0}
            onClick={handleExportTaCsv}
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Export TA CSV</span>
          </Button>
        </div>
      </div>

      {/* Policy Violation Banner (Honest status check) */}
      {totalConflicts > 0 && (
        <div
          role="alert"
          className="bg-red-50 border border-red-200 rounded-lg px-4 py-3 flex items-center gap-3 text-xs text-[#C0392B]"
        >
          <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>
            <strong>{totalConflicts} duty policy flag(s) detected</strong> across assigned faculty or teaching assistants (quota exceedance, consecutive shift limit, or leave-date conflicts). Review highlighted rows below.
          </span>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-4 tabular-nums">
          <p className="text-[11px] font-medium text-[#64748B]">Faculty Duty Assignments</p>
          <p className="text-2xl font-bold font-mono text-[#0B2545] mt-1">
            {totalFacultyDuties}
          </p>
          <p className="text-[11px] text-[#64748B] mt-0.5">
            Spread: {fairness.facultyMin}–{fairness.facultyMax} per faculty
          </p>
        </div>
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-4 tabular-nums">
          <p className="text-[11px] font-medium text-[#64748B]">Teaching Assistant Shifts</p>
          <p className="text-2xl font-bold font-mono text-[#0B2545] mt-1">
            {totalTaShifts}
          </p>
          <p className="text-[11px] text-[#64748B] mt-0.5">
            Spread: {fairness.taMin}–{fairness.taMax} (diff {fairness.taSpread})
          </p>
        </div>
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-4">
          <p className="text-[11px] font-medium text-[#64748B]">TA Workload Fairness</p>
          <div className="mt-1.5 flex items-center gap-1.5 text-sm font-semibold">
            {fairness.taRuleSatisfied ? (
              <span className="inline-flex items-center gap-1 text-[#2E8B57]">
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                <span>Balanced (±{fairness.configuredTaThreshold})</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-[#C0392B]">
                <AlertTriangle className="w-4 h-4" aria-hidden="true" />
                <span>Exceeds ±{fairness.configuredTaThreshold}</span>
              </span>
            )}
          </div>
        </div>
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-4 tabular-nums">
          <p className="text-[11px] font-medium text-[#64748B]">Policy & Leave Conflicts</p>
          <p
            className={`text-2xl font-bold font-mono mt-1 ${
              totalConflicts > 0 ? 'text-[#C0392B]' : 'text-[#2E8B57]'
            }`}
          >
            {totalConflicts}
          </p>
        </div>
      </div>

      {/* Domain Navigation Tabs */}
      <div
        role="tablist"
        aria-label="Duty management sections"
        className="flex flex-wrap gap-2 border-b border-[#E2E8F0] pb-2"
      >
        {(
          [
            ['faculty', 'Faculty Roster & Analytics', Users],
            ['ta', 'Teaching Assistant Roster', Users],
            ['fairness', 'Fairness Equalizer', Scale],
            ['heatmap', 'Calendar Heatmap', CalendarDays],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={activeTab === id}
            data-testid={`duties-tab-${id}`}
            onClick={() => setActiveTab(id)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
              activeTab === id
                ? 'bg-[#0B2545] text-white'
                : 'bg-white text-[#0B2545] border border-[#E2E8F0] hover:bg-[#F8FAFC]'
            }`}
          >
            <Icon className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* TAB 1: Faculty Roster */}
      {activeTab === 'faculty' && (
        <div className="space-y-4">
          {/* View Mode & Filters */}
          <div className="bg-white border border-[#E2E8F0] rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex border border-[#E2E8F0] rounded bg-[#F8FAFC] p-0.5">
              {(
                [
                  ['faculty-wise', 'Faculty-wise'],
                  ['date-wise', 'Date-wise'],
                  ['department-wise', 'Department-wise'],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setFacultyViewMode(mode)}
                  className={`px-3 py-1 text-xs font-medium rounded cursor-pointer ${
                    facultyViewMode === mode
                      ? 'bg-[#0B2545] text-white'
                      : 'text-[#0B2545] hover:bg-slate-200/60'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filter by duty category"
                value={dutyTypeFilter}
                onChange={(e) =>
                  setDutyTypeFilter(e.target.value as 'all' | DutyCategory)
                }
                className="px-2.5 py-1.5 text-xs bg-white border border-[#E2E8F0] rounded text-[#0B2545]"
              >
                <option value="all">All Duty Types</option>
                <option value="Regular">Regular</option>
                <option value="Reserve">Reserve (Relief Squad)</option>
                <option value="Sick-room">Sick-room</option>
              </select>

              <select
                aria-label="Filter by department"
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                className="px-2.5 py-1.5 text-xs bg-white border border-[#E2E8F0] rounded text-[#0B2545]"
              >
                <option value="all">All Departments</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.code}>
                    {d.code} — {d.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {facultyViewMode === 'faculty-wise' && (
            <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
              <div className={inspectedFaculty ? 'xl:col-span-2' : 'xl:col-span-3'}>
                <DataTable
                  data={filteredFaculty}
                  columns={facultyColumns}
                  getRowId={(r) => r.faculty.id}
                  onRowClick={(r) => setSelectedFacultyId(r.faculty.id)}
                  searchPlaceholder="Search faculty name, ID, designation, or department..."
                  searchPredicate={(r, q) =>
                    r.faculty.name.toLowerCase().includes(q) ||
                    r.faculty.employeeCode.toLowerCase().includes(q) ||
                    r.faculty.designation.toLowerCase().includes(q) ||
                    r.deptCode.toLowerCase().includes(q)
                  }
                />
              </div>

              {inspectedFaculty && (
                <Panel
                  title={inspectedFaculty.faculty.name}
                  subtitle={`${inspectedFaculty.faculty.employeeCode} · ${inspectedFaculty.faculty.designation} · ${inspectedFaculty.deptName}`}
                  actions={
                    <button
                      type="button"
                      aria-label="Close faculty history drawer"
                      onClick={() => setSelectedFacultyId(null)}
                      className="p-1 text-[#64748B] hover:text-[#0B2545] cursor-pointer"
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                    </button>
                  }
                >
                  <div className="space-y-3 text-xs">
                    <div className="grid grid-cols-3 gap-2 font-mono text-[11px] bg-[#F8FAFC] p-2.5 rounded border border-[#E2E8F0] tabular-nums">
                      <div>
                        <p className="text-[#64748B]">Regular</p>
                        <p className="font-bold text-[#0B2545]">
                          {inspectedFaculty.regularDuties}
                          {inspectedFaculty.designationRegularQuota !== null
                            ? ` / ${inspectedFaculty.designationRegularQuota}`
                            : ''}
                        </p>
                      </div>
                      <div>
                        <p className="text-[#64748B]">Reserve</p>
                        <p className="font-bold text-[#0B2545]">
                          {inspectedFaculty.reserveDuties}
                          {inspectedFaculty.designationReserveQuota !== null
                            ? ` / ${inspectedFaculty.designationReserveQuota}`
                            : ''}
                        </p>
                      </div>
                      <div>
                        <p className="text-[#64748B]">Remaining</p>
                        <p className="font-bold text-[#2E8B57]">
                          {inspectedFaculty.remainingQuota}
                        </p>
                      </div>
                    </div>

                    {inspectedFaculty.policyViolations.length > 0 && (
                      <div className="p-2.5 bg-red-50 border border-red-200 rounded text-[#C0392B] space-y-1">
                        {inspectedFaculty.policyViolations.map((msg, idx) => (
                          <p key={idx}>{msg}</p>
                        ))}
                      </div>
                    )}

                    <div className="space-y-1.5 max-h-72 overflow-y-auto">
                      <p className="font-semibold text-[#0B2545]">
                        Assigned Duty History ({inspectedFaculty.assignments.length})
                      </p>
                      {inspectedFaculty.assignments.map((a) => (
                        <div
                          key={a.assignmentId}
                          className={`p-2 border rounded font-mono text-[11px] flex items-center justify-between ${
                            a.isUnavailabilityConflict
                              ? 'border-red-300 bg-red-50/40'
                              : 'border-[#E2E8F0] bg-white'
                          }`}
                        >
                          <div>
                            <p className="font-semibold text-[#0B2545]">
                              {a.date} · {a.session} · {a.roomCode}
                            </p>
                            <p className="text-[#64748B]">
                              {a.role} ({a.dutyType})
                            </p>
                          </div>
                          {a.isUnavailabilityConflict && (
                            <span className="text-[#C0392B] font-semibold">Leave Conflict</span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </Panel>
              )}
            </div>
          )}

          {facultyViewMode === 'date-wise' && (
            <DataTable
              data={dateWiseRows}
              getRowId={(r) => r.id}
              searchPlaceholder="Search date, room, or faculty..."
              searchPredicate={(r, q) =>
                r.date.includes(q) ||
                r.roomCode.toLowerCase().includes(q) ||
                r.facultyName.toLowerCase().includes(q) ||
                r.employeeCode.toLowerCase().includes(q)
              }
              columns={[
                {
                  key: 'date',
                  header: 'Date & Session',
                  sortable: true,
                  sortValue: (r) => `${r.dayIndex}-${r.session}`,
                  render: (r) => (
                    <span className="font-mono text-xs text-[#0B2545]">
                      D{r.dayIndex} · {r.date} ({r.session})
                    </span>
                  ),
                },
                {
                  key: 'room',
                  header: 'Hall',
                  render: (r) => (
                    <span className="font-mono text-xs font-semibold text-[#13315C]">
                      {r.roomCode}
                    </span>
                  ),
                },
                {
                  key: 'faculty',
                  header: 'Faculty Member',
                  render: (r) => (
                    <span className="text-xs font-medium text-[#0B2545]">
                      {r.facultyName} ({r.deptCode})
                    </span>
                  ),
                },
                {
                  key: 'type',
                  header: 'Duty Type & Role',
                  render: (r) => (
                    <span className="text-xs text-[#64748B]">
                      {r.dutyType} — {r.role}
                    </span>
                  ),
                },
              ]}
            />
          )}

          {facultyViewMode === 'department-wise' && (
            <DataTable
              data={deptWiseSummaries}
              getRowId={(r) => r.id}
              columns={[
                {
                  key: 'dept',
                  header: 'Department',
                  render: (r) => (
                    <span className="text-xs font-semibold text-[#0B2545]">
                      {r.deptCode} — {r.deptName}
                    </span>
                  ),
                },
                {
                  key: 'facCount',
                  header: 'Faculty',
                  align: 'right',
                  render: (r) => <span className="font-mono text-xs">{r.facultyCount}</span>,
                },
                {
                  key: 'reg',
                  header: 'Regular',
                  align: 'right',
                  render: (r) => <span className="font-mono text-xs">{r.regular}</span>,
                },
                {
                  key: 'res',
                  header: 'Reserve',
                  align: 'right',
                  render: (r) => <span className="font-mono text-xs">{r.reserve}</span>,
                },
                {
                  key: 'total',
                  header: 'Total Duties',
                  align: 'right',
                  render: (r) => (
                    <span className="font-mono text-xs font-semibold text-[#13315C]">
                      {r.total} ({r.meanPerFaculty}/fac)
                    </span>
                  ),
                },
                {
                  key: 'flags',
                  header: 'Policy Flags',
                  align: 'right',
                  render: (r) => (
                    <span
                      className={`font-mono text-xs font-semibold ${
                        r.violations > 0 ? 'text-[#C0392B]' : 'text-[#2E8B57]'
                      }`}
                    >
                      {r.violations}
                    </span>
                  ),
                },
              ]}
            />
          )}
        </div>
      )}

      {/* TAB 2: TA Roster */}
      {activeTab === 'ta' && (
        <DataTable
          data={taSummaries}
          columns={taColumns}
          getRowId={(r) => r.ta.id}
          searchPlaceholder="Search TA name, roll code, program, or department..."
          searchPredicate={(r, q) =>
            r.ta.name.toLowerCase().includes(q) ||
            r.ta.rollCode.toLowerCase().includes(q) ||
            r.ta.program.toLowerCase().includes(q) ||
            r.deptCode.toLowerCase().includes(q)
          }
        />
      )}

      {/* TAB 3: Fairness Equalizer */}
      {activeTab === 'fairness' && (
        <FairnessEqualizerPanel
          facultySummaries={facultySummaries}
          taSummaries={taSummaries}
          policy={policy}
          reduceMotion={reduceMotion}
        />
      )}

      {/* TAB 4: Calendar Heatmap */}
      {activeTab === 'heatmap' && (
        <DutyHeatmapGrid
          slots={slots}
          departments={departments}
          facultySummaries={facultySummaries}
          taSummaries={taSummaries}
        />
      )}
    </div>
  );
}

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  History,
  Plus,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { DataTable, type ColumnDef } from '../../components/data-display/DataTable';
import { ExportMenu } from '../../components/data-display/ExportMenu';
import { FilterPanel } from '../../components/data-display/FilterPanel';
import { ImportWizard } from '../../components/forms/ImportWizard';
import { Button } from '../../components/ui/Button';
import { Panel } from '../../components/ui/Card';
import { apiClient } from '../../services/apiClient';
import { useAuthStore } from '../../store/useAuthStore';
import { useInstitutionalStore } from '../../store/useInstitutionalStore';
import { useResourceStore } from '../../store/useResourceStore';
import { useUiStore } from '../../store/useUiStore';
import type { Course, Registration, RegistrationHistoryEntry, Student } from '../../types/domain';
import { serializeToCsv } from '../../utils/csvJsonIO';
import { downloadTextFile } from '../../utils/downloadFile';
import { detectRegistrationAnomalies } from '../../utils/institutionalDataLogic';

export function RegistrationsPage() {
  const {
    registrations,
    registrationHistory,
    students,
    courses,
    addRegistration,
    toggleRegistrationVerified,
    verifyAllRegistrations,
    removeRegistration,
  } = useResourceStore();
  const { departments } = useInstitutionalStore();
  const user = useAuthStore((s) => s.user);
  const pushToast = useUiStore((s) => s.pushToast);

  const [activeTab, setActiveTab] = useState<'records' | 'counts' | 'unregistered' | 'history'>(
    'records'
  );
  const [selectedStudentId, setSelectedStudentId] = useState(students[0]?.id ?? '');
  const [selectedCourseId, setSelectedCourseId] = useState(courses[0]?.id ?? '');
  const [regType, setRegType] = useState<'regular' | 'backlog' | 'audit'>('regular');
  const [verifyFilter, setVerifyFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [importOpen, setImportOpen] = useState(false);

  const studentMap = useMemo(() => new Map(students.map((s) => [s.id, s])), [students]);
  const courseMap = useMemo(() => new Map(courses.map((c) => [c.id, c])), [courses]);
  const deptMap = useMemo(() => new Map(departments.map((d) => [d.id, d])), [departments]);

  const auditSummary = useMemo(
    () => detectRegistrationAnomalies({ students, courses, registrations }),
    [students, courses, registrations]
  );

  const filteredRegistrations = useMemo(() => {
    return registrations.filter((r) => {
      if (verifyFilter === 'verified' && !r.verified) return false;
      if (verifyFilter === 'pending' && r.verified) return false;
      if (typeFilter !== 'all' && r.registrationType !== typeFilter) return false;
      return true;
    });
  }, [registrations, verifyFilter, typeFilter]);

  const courseCounts = useMemo(() => {
    const verifiedByCourse = new Map<string, number>();
    for (const r of registrations) {
      if (r.verified) {
        verifiedByCourse.set(r.courseId, (verifiedByCourse.get(r.courseId) ?? 0) + 1);
      }
    }
    return courses.map((c) => {
      const total = auditSummary.enrollmentByCourseId.get(c.id) ?? 0;
      const verified = verifiedByCourse.get(c.id) ?? 0;
      return {
        ...c,
        totalEnrolled: total,
        verifiedCount: verified,
        pendingCount: total - verified,
      };
    });
  }, [courses, registrations, auditSummary]);

  const handleEnroll = async (e: React.FormEvent) => {
    e.preventDefault();
    const student = studentMap.get(selectedStudentId);
    const course = courseMap.get(selectedCourseId);
    if (!student || !course) return;

    const exists = registrations.some(
      (r) => r.studentId === selectedStudentId && r.courseId === selectedCourseId
    );
    if (exists) {
      pushToast({
        title: 'Duplicate registration prevented',
        description: `${student.rollNumber} is already enrolled in ${course.code}. Duplicate edges are not stored.`,
        variant: 'warning',
      });
      return;
    }

    const newReg: Registration = {
      id: `reg-${Date.now()}`,
      studentId: selectedStudentId,
      courseId: selectedCourseId,
      semesterId: student.semesterId,
      registrationType: regType,
      verified: false,
      createdAt: new Date().toISOString(),
    };
    await apiClient.createRegistration(newReg);
    const added = addRegistration(newReg, {
      studentRoll: student.rollNumber,
      courseCode: course.code,
      actor: user?.name ?? 'Coordinator',
    });
    if (added) {
      pushToast({
        title: `Enrolled ${student.rollNumber} in ${course.code}`,
        variant: 'success',
      });
    }
  };

  const regColumns: ColumnDef<Registration>[] = [
    {
      key: 'student',
      header: 'Student',
      sortable: true,
      sortValue: (r) => studentMap.get(r.studentId)?.rollNumber ?? r.studentId,
      render: (r) => {
        const st = studentMap.get(r.studentId);
        return (
          <div>
            <span className="font-mono font-semibold text-[#13315C] mr-2">{st?.rollNumber}</span>
            <span className="text-sm text-[#0B2545]">{st?.name}</span>
          </div>
        );
      },
    },
    {
      key: 'course',
      header: 'Course',
      sortable: true,
      sortValue: (r) => courseMap.get(r.courseId)?.code ?? r.courseId,
      render: (r) => {
        const c = courseMap.get(r.courseId);
        return (
          <div>
            <span className="font-mono font-semibold text-[#0B2545] mr-2">{c?.code}</span>
            <span className="text-xs text-[#64748B]">{c?.title}</span>
          </div>
        );
      },
    },
    {
      key: 'type',
      header: 'Type',
      render: (r) => <span className="text-xs capitalize text-[#0B2545]">{r.registrationType}</span>,
    },
    {
      key: 'verified',
      header: 'Verification',
      align: 'right',
      render: (r) => (
        <button
          type="button"
          onClick={async () => {
            await apiClient.verifyRegistration(r.id, !r.verified);
            toggleRegistrationVerified(r.id, user?.name ?? 'Coordinator');
          }}
          className={`px-2.5 py-1 text-xs font-medium rounded border cursor-pointer ${
            r.verified
              ? 'bg-[#2E8B57]/10 text-[#2E8B57] border-[#2E8B57]/30'
              : 'bg-[#F28C28]/10 text-[#B45309] border-[#F28C28]/40'
          }`}
        >
          {r.verified ? 'Verified' : 'Verify Now'}
        </button>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (r) => (
        <button
          type="button"
          onClick={async () => {
            await apiClient.deleteRegistration(r.id);
            removeRegistration(r.id, user?.name ?? 'Coordinator');
            pushToast({ title: 'Registration removed', variant: 'info' });
          }}
          aria-label={`Remove registration ${r.id}`}
          className="p-1.5 text-[#64748B] hover:text-[#C0392B] cursor-pointer"
        >
          <Trash2 className="w-4 h-4" aria-hidden="true" />
        </button>
      ),
    },
  ];

  const courseCountColumns: ColumnDef<Course & { totalEnrolled: number; verifiedCount: number; pendingCount: number }>[] = [
    {
      key: 'code',
      header: 'Course Code',
      sortable: true,
      sortValue: (c) => c.code,
      render: (c) => <span className="font-mono font-semibold text-[#13315C]">{c.code}</span>,
    },
    {
      key: 'title',
      header: 'Course Title',
      sortable: true,
      sortValue: (c) => c.title,
      render: (c) => <span className="text-[#0B2545] font-medium">{c.title}</span>,
    },
    {
      key: 'dept',
      header: 'Dept',
      render: (c) => <span className="font-mono text-xs">{deptMap.get(c.departmentId)?.code}</span>,
    },
    {
      key: 'verified',
      header: 'Verified',
      align: 'right',
      sortable: true,
      sortValue: (c) => c.verifiedCount,
      render: (c) => <span className="font-mono text-xs text-[#2E8B57]">{c.verifiedCount}</span>,
    },
    {
      key: 'pending',
      header: 'Pending',
      align: 'right',
      sortable: true,
      sortValue: (c) => c.pendingCount,
      render: (c) => (
        <span className={`font-mono text-xs ${c.pendingCount > 0 ? 'text-[#B45309] font-semibold' : 'text-[#64748B]'}`}>
          {c.pendingCount}
        </span>
      ),
    },
    {
      key: 'total',
      header: 'Total Enrolled',
      align: 'right',
      sortable: true,
      sortValue: (c) => c.totalEnrolled,
      render: (c) => <span className="font-mono font-bold text-[#0B2545]">{c.totalEnrolled}</span>,
    },
  ];

  const unregisteredColumns: ColumnDef<Student>[] = [
    {
      key: 'roll',
      header: 'Roll Number',
      sortable: true,
      sortValue: (s) => s.rollNumber,
      render: (s) => <span className="font-mono font-semibold text-[#13315C]">{s.rollNumber}</span>,
    },
    {
      key: 'name',
      header: 'Student Name',
      render: (s) => <span className="font-medium text-[#0B2545]">{s.name}</span>,
    },
    {
      key: 'dept',
      header: 'Department',
      render: (s) => <span className="font-mono text-xs">{deptMap.get(s.departmentId)?.code}</span>,
    },
    {
      key: 'quickEnroll',
      header: 'Action',
      align: 'right',
      render: (s) => (
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => {
            setSelectedStudentId(s.id);
            const deptCourse = courses.find((c) => c.departmentId === s.departmentId) ?? courses[0];
            if (deptCourse) setSelectedCourseId(deptCourse.id);
          }}
        >
          Select for Enrollment
        </Button>
      ),
    },
  ];

  const historyColumns: ColumnDef<RegistrationHistoryEntry>[] = [
    {
      key: 'time',
      header: 'Timestamp',
      render: (h) => (
        <span className="font-mono text-xs text-[#64748B]">
          {new Date(h.timestamp).toLocaleString()}
        </span>
      ),
    },
    {
      key: 'action',
      header: 'Action',
      render: (h) => (
        <span className="text-xs font-semibold uppercase text-[#13315C]">{h.action}</span>
      ),
    },
    {
      key: 'student',
      header: 'Student',
      render: (h) => <span className="font-mono text-xs">{h.studentRoll}</span>,
    },
    {
      key: 'course',
      header: 'Course',
      render: (h) => <span className="font-mono text-xs font-semibold">{h.courseCode}</span>,
    },
    {
      key: 'actor',
      header: 'Actor / Note',
      render: (h) => (
        <span className="text-xs text-[#64748B]">
          {h.actor}
          {h.note ? ` · ${h.note}` : ''}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-[#0B2545]">
            Course Registrations ({registrations.length})
          </h1>
          <p className="text-xs text-[#64748B] mt-1">
            Duplicate-guarded student-course enrollment, verification workflows, unregistered student detection, and history.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => setImportOpen(true)}>
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Bulk Import Registrations</span>
          </Button>
          <ExportMenu
            onExportCsv={() =>
              downloadTextFile(
                'examsync-registrations.csv',
                serializeToCsv(
                  registrations.map((r) => ({
                    id: r.id,
                    studentRoll: studentMap.get(r.studentId)?.rollNumber ?? r.studentId,
                    courseCode: courseMap.get(r.courseId)?.code ?? r.courseId,
                    registrationType: r.registrationType,
                    verified: r.verified,
                  })),
                  ['id', 'studentRoll', 'courseCode', 'registrationType', 'verified']
                ),
                'text/csv'
              )
            }
          />
        </div>
      </div>

      {/* Integrity Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-4 flex items-center justify-between">
          <div>
            <p className="text-xs text-[#64748B]">Duplicate Edges</p>
            <p className="text-lg font-bold font-mono text-[#0B2545] mt-0.5 tabular-nums">
              {auditSummary.duplicatePairs.length}
            </p>
          </div>
          <CheckCircle2 className="w-5 h-5 text-[#2E8B57]" aria-hidden="true" />
        </div>
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-4 flex items-center justify-between">
          <div>
            <p className="text-xs text-[#64748B]">Pending Verification</p>
            <p className="text-lg font-bold font-mono text-[#0B2545] mt-0.5 tabular-nums">
              {auditSummary.unverifiedCount}
            </p>
          </div>
          <ShieldCheck
            className={`w-5 h-5 ${auditSummary.unverifiedCount > 0 ? 'text-[#F28C28]' : 'text-[#2E8B57]'}`}
            aria-hidden="true"
          />
        </div>
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-4 flex items-center justify-between">
          <div>
            <p className="text-xs text-[#64748B]">Unregistered Active Students</p>
            <p className="text-lg font-bold font-mono text-[#0B2545] mt-0.5 tabular-nums">
              {auditSummary.unregisteredStudents.length}
            </p>
          </div>
          <AlertTriangle
            className={`w-5 h-5 ${
              auditSummary.unregisteredStudents.length > 0 ? 'text-[#F28C28]' : 'text-[#2E8B57]'
            }`}
            aria-hidden="true"
          />
        </div>
      </div>

      <Panel title="Add Student Course Registration">
        <form onSubmit={handleEnroll} className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
          <div className="flex flex-col gap-1">
            <label htmlFor="reg-student" className="text-xs font-semibold text-[#0B2545]">
              Student
            </label>
            <select
              id="reg-student"
              value={selectedStudentId}
              onChange={(e) => setSelectedStudentId(e.target.value)}
              className="px-3 py-2 text-sm bg-white border border-[#E2E8F0] rounded-md"
            >
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.rollNumber} · {s.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="reg-course" className="text-xs font-semibold text-[#0B2545]">
              Course
            </label>
            <select
              id="reg-course"
              value={selectedCourseId}
              onChange={(e) => setSelectedCourseId(e.target.value)}
              className="px-3 py-2 text-sm bg-white border border-[#E2E8F0] rounded-md"
            >
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} · {c.title}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="reg-type" className="text-xs font-semibold text-[#0B2545]">
              Category
            </label>
            <select
              id="reg-type"
              value={regType}
              onChange={(e) => setRegType(e.target.value as 'regular' | 'backlog' | 'audit')}
              className="px-3 py-2 text-sm bg-white border border-[#E2E8F0] rounded-md"
            >
              <option value="regular">Regular</option>
              <option value="backlog">Backlog / Supplementary</option>
              <option value="audit">Audit</option>
            </select>
          </div>
          <Button type="submit" variant="primary">
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Enroll Student</span>
          </Button>
        </form>
      </Panel>

      {/* Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] pb-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {(
            [
              { id: 'records', label: `All Registrations (${registrations.length})` },
              { id: 'counts', label: `Course Enrollment Counts (${courses.length})` },
              {
                id: 'unregistered',
                label: `Unregistered Students (${auditSummary.unregisteredStudents.length})`,
              },
              { id: 'history', label: `Registration History (${registrationHistory.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3 py-1.5 rounded-md font-medium cursor-pointer transition-colors ${
                activeTab === tab.id
                  ? 'bg-[#0B2545] text-white'
                  : 'bg-white border border-[#E2E8F0] text-[#64748B] hover:text-[#0B2545]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {activeTab === 'records' && (
        <DataTable
          data={filteredRegistrations}
          columns={regColumns}
          getRowId={(r) => r.id}
          selectable
          selectedIds={selectedIds}
          onSelectionChange={setSelectedIds}
          bulkActions={
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="bg-white/10 text-white border-white/25 hover:bg-white/20"
              onClick={() => {
                verifyAllRegistrations(selectedIds, user?.name ?? 'Coordinator');
                pushToast({
                  title: `Verified ${selectedIds.length} registration(s)`,
                  variant: 'success',
                });
                setSelectedIds([]);
              }}
            >
              Verify Selected
            </Button>
          }
          searchPlaceholder="Search by roll number or course code..."
          searchPredicate={(r, q) => {
            const st = studentMap.get(r.studentId);
            const c = courseMap.get(r.courseId);
            return Boolean(
              st?.rollNumber.toLowerCase().includes(q) ||
                st?.name.toLowerCase().includes(q) ||
                c?.code.toLowerCase().includes(q) ||
                c?.title.toLowerCase().includes(q)
            );
          }}
          toolbarExtra={
            <FilterPanel
              filters={[
                {
                  id: 'reg-verify',
                  label: 'Filter by verification status',
                  value: verifyFilter,
                  onChange: setVerifyFilter,
                  options: [
                    { label: 'All Verification', value: 'all' },
                    { label: 'Verified Only', value: 'verified' },
                    { label: 'Pending Verification', value: 'pending' },
                  ],
                },
                {
                  id: 'reg-cat',
                  label: 'Filter by registration type',
                  value: typeFilter,
                  onChange: setTypeFilter,
                  options: [
                    { label: 'All Types', value: 'all' },
                    { label: 'Regular', value: 'regular' },
                    { label: 'Backlog', value: 'backlog' },
                    { label: 'Audit', value: 'audit' },
                  ],
                },
              ]}
              onReset={() => {
                setVerifyFilter('all');
                setTypeFilter('all');
              }}
            />
          }
        />
      )}

      {activeTab === 'counts' && (
        <DataTable
          data={courseCounts}
          columns={courseCountColumns}
          getRowId={(c) => c.id}
          searchPlaceholder="Search course code or title..."
          searchPredicate={(c, q) =>
            c.code.toLowerCase().includes(q) || c.title.toLowerCase().includes(q)
          }
        />
      )}

      {activeTab === 'unregistered' && (
        <DataTable
          data={auditSummary.unregisteredStudents}
          columns={unregisteredColumns}
          getRowId={(s) => s.id}
          emptyTitle="All active students are registered"
          emptyDescription="Every active student currently has at least one course registration."
          searchPlaceholder="Search unregistered students..."
          searchPredicate={(s, q) =>
            s.rollNumber.toLowerCase().includes(q) || s.name.toLowerCase().includes(q)
          }
        />
      )}

      {activeTab === 'history' && (
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-xs text-[#64748B]">
            <History className="w-4 h-4 text-[#13315C]" aria-hidden="true" />
            <span>Chronological audit trail of enrollment, verification, bulk import, and removal events.</span>
          </div>
          <DataTable
            data={registrationHistory}
            columns={historyColumns}
            getRowId={(h) => h.id}
            searchPlaceholder="Filter history by roll number, course, or action..."
            searchPredicate={(h, q) =>
              h.studentRoll.toLowerCase().includes(q) ||
              h.courseCode.toLowerCase().includes(q) ||
              h.action.toLowerCase().includes(q)
            }
          />
        </div>
      )}

      <ImportWizard
        isOpen={importOpen}
        onClose={() => setImportOpen(false)}
        defaultEntity="registrations"
      />
    </div>
  );
}

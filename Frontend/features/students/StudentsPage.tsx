import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Edit3, Eye, EyeOff, Lock, Plus, ShieldCheck, Trash2, Upload, X } from 'lucide-react';
import { DataTable, type ColumnDef } from '../../components/data-display/DataTable';
import { ExportMenu } from '../../components/data-display/ExportMenu';
import { FilterPanel } from '../../components/data-display/FilterPanel';
import { EntityForm } from '../../components/forms/EntityForm';
import { ImportWizard } from '../../components/forms/ImportWizard';
import { Button } from '../../components/ui/Button';
import { Input, Select } from '../../components/ui/Input';
import { apiClient } from '../../services/apiClient';
import { useActivityStore } from '../../store/useActivityStore';
import { useAuthStore } from '../../store/useAuthStore';
import { useInstitutionalStore } from '../../store/useInstitutionalStore';
import { useResourceStore } from '../../store/useResourceStore';
import { useUiStore } from '../../store/useUiStore';
import type { Student } from '../../types/domain';
import { serializeToCsv } from '../../utils/csvJsonIO';
import { downloadTextFile } from '../../utils/downloadFile';

const studentSchema = z.object({
  rollNumber: z.string().min(4, 'Roll number must be at least 4 characters').toUpperCase(),
  name: z.string().min(2, 'Student name is required'),
  email: z.union([z.string().email('Valid email required'), z.literal('')]),
  departmentId: z.string().min(1),
  semesterId: z.string().min(1),
  status: z.enum(['active', 'detained', 'deferred']),
  accessibilityNeed: z.enum([
    'none',
    'wheelchair-ground-floor',
    'extra-time-30m',
    'scribe-required',
    'large-print',
    'medical-isolation',
  ]),
});

type StudentForm = z.infer<typeof studentSchema>;

function maskEmail(email: string): string {
  if (!email) return 'Not Provided';
  const [local, domain] = email.split('@');
  if (!domain) return '***';
  return `${local.slice(0, 2)}***@${domain}`;
}

export function StudentsPage() {
  const {
    students,
    courses,
    rooms,
    faculty,
    registrations,
    addStudent,
    updateStudent,
    bulkUpdateStudentsStatus,
    removeStudent,
    removeStudentsBatch,
  } = useResourceStore();
  const { departments, semesters } = useInstitutionalStore();
  const user = useAuthStore((s) => s.user);
  const { recordActivity, ensureBaselineCaptured } = useActivityStore();
  const { pushToast, openConfirmDialog } = useUiStore();

  const [deptFilter, setDeptFilter] = useState<string>('all');
  const [semFilter, setSemFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [profileStudent, setProfileStudent] = useState<Student | null>(null);
  const [revealSensitive, setRevealSensitive] = useState(false);
  const [importOpen, setImportOpen] = useState(false);

  const canRevealPrivate = user?.role === 'admin' || user?.role === 'coordinator';

  const deptMap = useMemo(() => new Map(departments.map((d) => [d.id, d])), [departments]);
  const semMap = useMemo(() => new Map(semesters.map((s) => [s.id, s])), [semesters]);
  const courseMap = useMemo(() => new Map(courses.map((c) => [c.id, c])), [courses]);

  const filteredStudents = useMemo(() => {
    return students.filter((st) => {
      if (deptFilter !== 'all' && st.departmentId !== deptFilter) return false;
      if (semFilter !== 'all' && st.semesterId !== semFilter) return false;
      if (statusFilter !== 'all' && st.status !== statusFilter) return false;
      return true;
    });
  }, [students, deptFilter, semFilter, statusFilter]);

  const form = useForm<StudentForm>({
    resolver: zodResolver(studentSchema),
    defaultValues: {
      rollNumber: '',
      name: '',
      email: '',
      departmentId: departments[0]?.id ?? 'dept-cse',
      semesterId: semesters[0]?.id ?? 'sem-1',
      status: 'active',
      accessibilityNeed: 'none',
    },
  });

  const editForm = useForm<StudentForm>({
    resolver: zodResolver(studentSchema),
    defaultValues: {
      rollNumber: '',
      name: '',
      email: '',
      departmentId: departments[0]?.id ?? 'dept-cse',
      semesterId: semesters[0]?.id ?? 'sem-1',
      status: 'active',
      accessibilityNeed: 'none',
    },
  });

  const handleCreate = async (values: StudentForm) => {
    if (students.some((s) => s.rollNumber.toLowerCase() === values.rollNumber.toLowerCase())) {
      form.setError('rollNumber', { message: 'Roll number already exists in registry' });
      return;
    }
    const newStudent: Student = {
      id: `stu-${Date.now()}`,
      rollNumber: values.rollNumber.toUpperCase(),
      name: values.name,
      email: values.email ?? '',
      departmentId: values.departmentId,
      semesterId: values.semesterId,
      batchYear: 2026,
      accessibilityNeed: values.accessibilityNeed,
      status: values.status,
    };
    await apiClient.createStudent(newStudent);
    ensureBaselineCaptured({
      studentCount: students.length,
      courseCount: courses.length,
      roomCount: rooms.length,
      availableFacultyCount: faculty.filter((f) => f.available).length,
    });
    addStudent(newStudent);
    recordActivity({
      category: 'student-update',
      title: `Registered student ${newStudent.rollNumber}`,
      detail: `${newStudent.name} · ${deptMap.get(newStudent.departmentId)?.code ?? newStudent.departmentId}`,
      actor: user?.name,
      targetRoute: '/students',
    });
    form.reset();
    setShowAddForm(false);
    pushToast({ title: `Student ${newStudent.rollNumber} added`, variant: 'success' });
  };

  const handleSaveEdit = async (values: StudentForm) => {
    if (!editingStudent) return;
    await apiClient.updateStudent(editingStudent.id, values);
    updateStudent(editingStudent.id, {
      rollNumber: values.rollNumber.toUpperCase(),
      name: values.name,
      email: values.email ?? '',
      departmentId: values.departmentId,
      semesterId: values.semesterId,
      status: values.status,
      accessibilityNeed: values.accessibilityNeed,
    });
    recordActivity({
      category: 'student-update',
      title: `Updated student ${values.rollNumber.toUpperCase()}`,
      detail: `Status: ${values.status} · Dept: ${deptMap.get(values.departmentId)?.code}`,
      actor: user?.name,
      targetRoute: '/students',
    });
    if (profileStudent?.id === editingStudent.id) {
      setProfileStudent({ ...editingStudent, ...values });
    }
    setEditingStudent(null);
    pushToast({ title: `Updated ${values.rollNumber.toUpperCase()}`, variant: 'success' });
  };

  const handleDelete = (student: Student) => {
    openConfirmDialog({
      title: `Remove ${student.rollNumber}?`,
      description: `This removes ${student.name} and their course registrations from the current workspace session.`,
      confirmLabel: 'Remove Student',
      cancelLabel: 'Cancel',
      destructive: true,
      onConfirm: async () => {
        await apiClient.deleteStudent(student.id);
        ensureBaselineCaptured({
          studentCount: students.length,
          courseCount: courses.length,
          roomCount: rooms.length,
          availableFacultyCount: faculty.filter((f) => f.available).length,
        });
        removeStudent(student.id);
        setSelectedIds((ids) => ids.filter((id) => id !== student.id));
        if (profileStudent?.id === student.id) setProfileStudent(null);
        recordActivity({
          category: 'student-update',
          title: `Removed student ${student.rollNumber}`,
          detail: `${student.name} removed from active registry`,
          actor: user?.name,
          status: 'warning',
          targetRoute: '/students',
        });
        pushToast({ title: `Removed ${student.rollNumber}`, variant: 'info' });
      },
    });
  };

  const handleBulkStatus = (nextStatus: Student['status']) => {
    bulkUpdateStudentsStatus(selectedIds, nextStatus);
    recordActivity({
      category: 'student-update',
      title: `Bulk updated ${selectedIds.length} student(s) to ${nextStatus}`,
      detail: 'Applied via Students Registry bulk selection toolbar',
      actor: user?.name,
      targetRoute: '/students',
    });
    pushToast({
      title: `Updated ${selectedIds.length} student(s) to ${nextStatus}`,
      variant: 'success',
    });
    setSelectedIds([]);
  };

  const handleBulkDelete = () => {
    openConfirmDialog({
      title: `Remove ${selectedIds.length} selected student(s)?`,
      description: 'Selected students and their associated course registrations will be removed.',
      confirmLabel: `Remove ${selectedIds.length} Student(s)`,
      cancelLabel: 'Cancel',
      destructive: true,
      onConfirm: () => {
        removeStudentsBatch(selectedIds);
        recordActivity({
          category: 'student-update',
          title: `Bulk removed ${selectedIds.length} student(s)`,
          detail: 'Removed via bulk selection action',
          actor: user?.name,
          status: 'warning',
          targetRoute: '/students',
        });
        pushToast({ title: `Removed ${selectedIds.length} student(s)`, variant: 'info' });
        setSelectedIds([]);
      },
    });
  };

  const profileCourses = useMemo(() => {
    if (!profileStudent) return [];
    return registrations
      .filter((r) => r.studentId === profileStudent.id)
      .map((r) => ({
        registration: r,
        course: courseMap.get(r.courseId),
      }));
  }, [profileStudent, registrations, courseMap]);

  const columns: ColumnDef<Student>[] = [
    {
      key: 'rollNumber',
      header: 'Student ID / Roll',
      sortable: true,
      sortValue: (s) => s.rollNumber,
      render: (s) => (
        <div>
          <span className="font-mono font-semibold text-[#13315C]">{s.rollNumber}</span>
          <p className="text-[11px] font-mono text-[#64748B]">{s.id}</p>
        </div>
      ),
    },
    {
      key: 'name',
      header: 'Student Name',
      sortable: true,
      sortValue: (s) => s.name,
      render: (s) => (
        <div>
          <p className="font-medium text-[#0B2545]">{s.name}</p>
          <p className="text-xs text-[#64748B]">{maskEmail(s.email)}</p>
        </div>
      ),
    },
    {
      key: 'department',
      header: 'Dept / Sem',
      sortable: true,
      sortValue: (s) => deptMap.get(s.departmentId)?.code ?? s.departmentId,
      render: (s) => (
        <span className="font-mono text-xs whitespace-nowrap">
          {deptMap.get(s.departmentId)?.code ?? s.departmentId} ·{' '}
          {semMap.get(s.semesterId)?.code ?? s.semesterId}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Enrollment',
      sortable: true,
      sortValue: (s) => s.status,
      render: (s) => (
        <span
          className={`text-xs font-semibold capitalize ${
            s.status === 'active'
              ? 'text-[#2E8B57]'
              : s.status === 'detained'
                ? 'text-[#C0392B]'
                : 'text-[#B45309]'
          }`}
        >
          {s.status}
        </span>
      ),
    },
    {
      key: 'accessibility',
      header: 'Accessibility',
      render: (s) => (
        <span className="text-xs text-[#64748B]">
          {s.accessibilityNeed === 'none'
            ? 'Standard'
            : canRevealPrivate
              ? 'Protected (Flagged)'
              : 'Restricted'}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (s) => (
        <div className="inline-flex items-center justify-end gap-1">
          <button
            type="button"
            onClick={() => {
              setRevealSensitive(false);
              setProfileStudent(s);
            }}
            aria-label={`View profile for ${s.rollNumber}`}
            className="p-1.5 text-[#64748B] hover:text-[#13315C] rounded cursor-pointer"
          >
            <Eye className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => {
              editForm.reset({
                rollNumber: s.rollNumber,
                name: s.name,
                email: s.email,
                departmentId: s.departmentId,
                semesterId: s.semesterId,
                status: s.status,
                accessibilityNeed: s.accessibilityNeed,
              });
              setEditingStudent(s);
              setShowAddForm(false);
            }}
            aria-label={`Edit ${s.rollNumber}`}
            className="p-1.5 text-[#64748B] hover:text-[#0B2545] rounded cursor-pointer"
          >
            <Edit3 className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => handleDelete(s)}
            aria-label={`Delete ${s.rollNumber}`}
            className="p-1.5 text-[#64748B] hover:text-[#C0392B] rounded cursor-pointer"
          >
            <Trash2 className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-[#0B2545]">
            Students Registry ({students.length})
          </h1>
          <p className="text-xs text-[#64748B] mt-1">
            Full lifecycle CRUD, privacy-controlled student profiles, bulk actions, and 9-stage import pipeline.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => setImportOpen(true)}>
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Import Wizard</span>
          </Button>
          <ExportMenu
            onExportCsv={() =>
              downloadTextFile(
                'examsync-students.csv',
                serializeToCsv(filteredStudents, [
                  'id',
                  'rollNumber',
                  'name',
                  'departmentId',
                  'semesterId',
                  'status',
                ]),
                'text/csv;charset=utf-8'
              )
            }
            onExportJson={() =>
              downloadTextFile(
                'examsync-students.json',
                JSON.stringify(
                  filteredStudents.map((s) => ({
                    ...s,
                    email: maskEmail(s.email),
                  })),
                  null,
                  2
                ),
                'application/json'
              )
            }
          />
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => {
              setEditingStudent(null);
              setShowAddForm((v) => !v);
            }}
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Add Student</span>
          </Button>
        </div>
      </div>

      {showAddForm && (
        <EntityForm
          title="Register New Student"
          subtitle="Email and accessibility requirements are protected under institutional privacy controls"
          onSubmit={form.handleSubmit(handleCreate)}
          onCancel={() => setShowAddForm(false)}
          submitLabel="Save Student"
        >
          <Input
            label="Roll Number"
            placeholder="CSE26B999"
            {...form.register('rollNumber')}
            error={form.formState.errors.rollNumber?.message}
          />
          <Input
            label="Full Name"
            placeholder="Ananya Verma"
            {...form.register('name')}
            error={form.formState.errors.name?.message}
          />
          <Input
            label="Email (optional)"
            type="email"
            placeholder="ananya@sample.edu.in"
            {...form.register('email')}
            error={form.formState.errors.email?.message}
          />
          <Select label="Department" {...form.register('departmentId')}>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.code} · {d.name}
              </option>
            ))}
          </Select>
          <Select label="Semester" {...form.register('semesterId')}>
            {semesters.map((sem) => (
              <option key={sem.id} value={sem.id}>
                {sem.name}
              </option>
            ))}
          </Select>
          <Select label="Enrollment Status" {...form.register('status')}>
            <option value="active">Active</option>
            <option value="detained">Detained</option>
            <option value="deferred">Deferred</option>
          </Select>
          <Select label="Accessibility Requirement" {...form.register('accessibilityNeed')}>
            <option value="none">None (Standard)</option>
            <option value="wheelchair-ground-floor">Wheelchair · Ground Floor</option>
            <option value="extra-time-30m">Extra Time (+30 mins)</option>
            <option value="scribe-required">Scribe Required</option>
            <option value="large-print">Large Print Paper</option>
            <option value="medical-isolation">Medical Sick Room</option>
          </Select>
        </EntityForm>
      )}

      {editingStudent && (
        <EntityForm
          title={`Edit Student · ${editingStudent.rollNumber}`}
          subtitle={`Record ID: ${editingStudent.id}`}
          onSubmit={editForm.handleSubmit(handleSaveEdit)}
          onCancel={() => setEditingStudent(null)}
          submitLabel="Update Student"
        >
          <Input
            label="Roll Number"
            {...editForm.register('rollNumber')}
            error={editForm.formState.errors.rollNumber?.message}
          />
          <Input
            label="Full Name"
            {...editForm.register('name')}
            error={editForm.formState.errors.name?.message}
          />
          <Input
            label="Email (optional)"
            type="email"
            {...editForm.register('email')}
            error={editForm.formState.errors.email?.message}
          />
          <Select label="Department" {...editForm.register('departmentId')}>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.code} · {d.name}
              </option>
            ))}
          </Select>
          <Select label="Semester" {...editForm.register('semesterId')}>
            {semesters.map((sem) => (
              <option key={sem.id} value={sem.id}>
                {sem.name}
              </option>
            ))}
          </Select>
          <Select label="Enrollment Status" {...editForm.register('status')}>
            <option value="active">Active</option>
            <option value="detained">Detained</option>
            <option value="deferred">Deferred</option>
          </Select>
          <Select label="Accessibility Requirement" {...editForm.register('accessibilityNeed')}>
            <option value="none">None (Standard)</option>
            <option value="wheelchair-ground-floor">Wheelchair · Ground Floor</option>
            <option value="extra-time-30m">Extra Time (+30 mins)</option>
            <option value="scribe-required">Scribe Required</option>
            <option value="large-print">Large Print Paper</option>
            <option value="medical-isolation">Medical Sick Room</option>
          </Select>
        </EntityForm>
      )}

      <div className={profileStudent ? 'grid grid-cols-1 lg:grid-cols-3 gap-6 items-start' : ''}>
        <div className={profileStudent ? 'lg:col-span-2' : ''}>
          <DataTable
            data={filteredStudents}
            columns={columns}
            getRowId={(s) => s.id}
            selectable
            selectedIds={selectedIds}
            onSelectionChange={setSelectedIds}
            bulkActions={
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="bg-white/10 text-white border-white/25 hover:bg-white/20"
                  onClick={() => handleBulkStatus('active')}
                >
                  Mark Active
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="bg-white/10 text-white border-white/25 hover:bg-white/20"
                  onClick={() => handleBulkStatus('detained')}
                >
                  Mark Detained
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="bg-white/10 text-white border-white/25 hover:bg-white/20"
                  onClick={() => {
                    const selectedRows = students.filter((s) => selectedIds.includes(s.id));
                    downloadTextFile(
                      'examsync-selected-students.csv',
                      serializeToCsv(selectedRows, [
                        'id',
                        'rollNumber',
                        'name',
                        'departmentId',
                        'semesterId',
                        'status',
                      ]),
                      'text/csv'
                    );
                  }}
                >
                  Export Selected
                </Button>
                <Button type="button" size="sm" variant="danger" onClick={handleBulkDelete}>
                  Delete Selected
                </Button>
              </>
            }
            searchPlaceholder="Search by student ID, roll number, or name..."
            searchPredicate={(s, q) =>
              s.id.toLowerCase().includes(q) ||
              s.rollNumber.toLowerCase().includes(q) ||
              s.name.toLowerCase().includes(q)
            }
            toolbarExtra={
              <FilterPanel
                filters={[
                  {
                    id: 'stu-dept',
                    label: 'Filter by department',
                    value: deptFilter,
                    onChange: setDeptFilter,
                    options: [
                      { label: 'All Departments', value: 'all' },
                      ...departments.map((d) => ({ label: d.code, value: d.id })),
                    ],
                  },
                  {
                    id: 'stu-sem',
                    label: 'Filter by semester',
                    value: semFilter,
                    onChange: setSemFilter,
                    options: [
                      { label: 'All Semesters', value: 'all' },
                      ...semesters.map((s) => ({ label: s.code, value: s.id })),
                    ],
                  },
                  {
                    id: 'stu-status',
                    label: 'Filter by enrollment status',
                    value: statusFilter,
                    onChange: setStatusFilter,
                    options: [
                      { label: 'All Statuses', value: 'all' },
                      { label: 'Active', value: 'active' },
                      { label: 'Detained', value: 'detained' },
                      { label: 'Deferred', value: 'deferred' },
                    ],
                  },
                ]}
                onReset={() => {
                  setDeptFilter('all');
                  setSemFilter('all');
                  setStatusFilter('all');
                }}
              />
            }
          />
        </div>

        {profileStudent && (
          <aside
            aria-label="Detailed Student Profile"
            className="bg-white border border-[#E2E8F0] rounded-lg p-5 space-y-4"
          >
            <div className="flex items-start justify-between gap-2 border-b border-[#E2E8F0] pb-3">
              <div>
                <p className="text-[11px] font-mono text-[#64748B]">
                  {profileStudent.rollNumber} · {profileStudent.id}
                </p>
                <h2 className="text-base font-semibold text-[#0B2545]">{profileStudent.name}</h2>
              </div>
              <button
                type="button"
                onClick={() => setProfileStudent(null)}
                aria-label="Close student profile"
                className="p-1 text-[#64748B] hover:text-[#0B2545] cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <dl className="space-y-2 text-xs">
              <div className="flex justify-between">
                <dt className="text-[#64748B]">Department</dt>
                <dd className="font-medium text-[#0B2545]">
                  {deptMap.get(profileStudent.departmentId)?.name ?? profileStudent.departmentId}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[#64748B]">Semester</dt>
                <dd className="font-medium text-[#0B2545]">
                  {semMap.get(profileStudent.semesterId)?.name ?? profileStudent.semesterId}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[#64748B]">Enrollment Status</dt>
                <dd className="font-semibold capitalize text-[#0B2545]">
                  {profileStudent.status}
                </dd>
              </div>
            </dl>

            {/* Privacy Control Block */}
            <div className="p-3.5 bg-[#F8FAFC] border border-[#E2E8F0] rounded-md space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#0B2545]">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#13315C]" aria-hidden="true" />
                  <span>Protected Student Fields</span>
                </span>
                {canRevealPrivate ? (
                  <button
                    type="button"
                    onClick={() => setRevealSensitive((v) => !v)}
                    className="inline-flex items-center gap-1 text-[#13315C] hover:underline font-medium cursor-pointer"
                  >
                    {revealSensitive ? (
                      <>
                        <EyeOff className="w-3 h-3" aria-hidden="true" />
                        <span>Mask Fields</span>
                      </>
                    ) : (
                      <>
                        <Eye className="w-3 h-3" aria-hidden="true" />
                        <span>Reveal Protected</span>
                      </>
                    )}
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[#64748B]">
                    <Lock className="w-3 h-3" aria-hidden="true" />
                    <span>Restricted Role</span>
                  </span>
                )}
              </div>

              <div className="flex justify-between">
                <span className="text-[#64748B]">Contact Email</span>
                <span className="font-mono text-[#0B2545]">
                  {canRevealPrivate && revealSensitive
                    ? profileStudent.email || 'Not Provided'
                    : maskEmail(profileStudent.email)}
                </span>
              </div>

              <div className="flex justify-between">
                <span className="text-[#64748B]">Accessibility Need</span>
                <span className="font-medium text-[#0B2545]">
                  {canRevealPrivate && revealSensitive
                    ? profileStudent.accessibilityNeed
                    : profileStudent.accessibilityNeed === 'none'
                      ? 'None'
                      : 'Hidden (Authorized Reveal Required)'}
                </span>
              </div>
            </div>

            <div className="pt-2 border-t border-[#E2E8F0] space-y-2">
              <p className="text-xs font-semibold text-[#0B2545]">
                Registered Courses ({profileCourses.length})
              </p>
              {profileCourses.length === 0 ? (
                <p className="text-xs text-[#64748B]">No active course registrations recorded.</p>
              ) : (
                <ul className="divide-y divide-[#E2E8F0] border border-[#E2E8F0] rounded-md text-xs">
                  {profileCourses.map(({ registration, course }) => (
                    <li
                      key={registration.id}
                      className="px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <div>
                        <span className="font-mono font-semibold text-[#13315C] mr-1.5">
                          {course?.code ?? registration.courseId}
                        </span>
                        <span className="text-[#0B2545]">{course?.title ?? ''}</span>
                      </div>
                      <span className="text-[#64748B] capitalize">
                        {registration.registrationType}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </aside>
        )}
      </div>

      <ImportWizard
        isOpen={importOpen}
        onClose={() => setImportOpen(false)}
        defaultEntity="students"
      />
    </div>
  );
}

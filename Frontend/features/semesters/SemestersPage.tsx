import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { CalendarDays, Edit3, Eye, Plus, X } from 'lucide-react';
import { DataTable, type ColumnDef } from '../../components/data-display/DataTable';
import { FilterPanel } from '../../components/data-display/FilterPanel';
import { EntityForm } from '../../components/forms/EntityForm';
import { Button } from '../../components/ui/Button';
import { Panel } from '../../components/ui/Card';
import { Input, Select } from '../../components/ui/Input';
import { apiClient } from '../../services/apiClient';
import { useActivityStore } from '../../store/useActivityStore';
import { useAuthStore } from '../../store/useAuthStore';
import { useInstitutionalStore } from '../../store/useInstitutionalStore';
import { useResourceStore } from '../../store/useResourceStore';
import { useUiStore } from '../../store/useUiStore';
import type { Course, Semester, Student } from '../../types/domain';

const semesterSchema = z.object({
  code: z.string().min(3, 'Semester code required').toUpperCase(),
  name: z.string().min(4, 'Semester name required'),
  number: z.coerce.number().min(1).max(10),
  academicYear: z.string().min(4, 'Academic year required'),
  departmentId: z.string().optional(),
  cohortLabel: z.string().min(2, 'Cohort label required'),
  status: z.enum(['active', 'planned', 'completed']),
});

type SemesterForm = z.infer<typeof semesterSchema>;

export function SemestersPage() {
  const { semesters, departments, addSemester, updateSemester, toggleSemesterActive, institution } =
    useInstitutionalStore();
  const { students, courses, registrations } = useResourceStore();
  const user = useAuthStore((s) => s.user);
  const recordActivity = useActivityStore((s) => s.recordActivity);
  const pushToast = useUiStore((s) => s.pushToast);

  const [showAdd, setShowAdd] = useState(false);
  const [editingSem, setEditingSem] = useState<Semester | null>(null);
  const [selectedSemesterId, setSelectedSemesterId] = useState<string | null>(
    semesters[0]?.id ?? null
  );
  const [cohortTab, setCohortTab] = useState<'students' | 'courses'>('students');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'planned' | 'completed'>('all');
  const [deptFilter, setDeptFilter] = useState<string>('all');

  const deptMap = useMemo(() => new Map(departments.map((d) => [d.id, d])), [departments]);

  const form = useForm<SemesterForm>({
    resolver: zodResolver(semesterSchema) as never,
    defaultValues: {
      code: '',
      name: '',
      number: 2,
      academicYear: institution.academicSession,
      departmentId: 'all',
      cohortLabel: 'Batch 2026',
      status: 'active',
    },
  });

  const editForm = useForm<SemesterForm>({
    resolver: zodResolver(semesterSchema) as never,
    defaultValues: {
      code: '',
      name: '',
      number: 1,
      academicYear: institution.academicSession,
      departmentId: 'all',
      cohortLabel: 'Batch 2026',
      status: 'active',
    },
  });

  const semesterSummaries = useMemo(() => {
    return semesters
      .map((sem) => {
        const effectiveDept = sem.departmentId ?? 'all';
        const semStudents = students.filter(
          (st) =>
            st.semesterId === sem.id &&
            (deptFilter === 'all' || st.departmentId === deptFilter)
        );
        const semCourses = courses.filter(
          (c) =>
            c.semesterId === sem.id &&
            (deptFilter === 'all' || c.departmentId === deptFilter)
        );
        const semRegs = registrations.filter((r) => r.semesterId === sem.id);
        return {
          ...sem,
          effectiveDept,
          derivedStatus: sem.status ?? (sem.isActive ? 'active' : 'completed'),
          studentCount: semStudents.length,
          courseCount: semCourses.length,
          regCount: semRegs.length,
        };
      })
      .filter((sem) => {
        if (statusFilter !== 'all' && sem.derivedStatus !== statusFilter) return false;
        if (deptFilter !== 'all' && sem.effectiveDept !== 'all' && sem.effectiveDept !== deptFilter) {
          return false;
        }
        return true;
      });
  }, [semesters, students, courses, registrations, statusFilter, deptFilter]);

  const inspectedSemester = useMemo(
    () => semesters.find((s) => s.id === selectedSemesterId) ?? null,
    [semesters, selectedSemesterId]
  );

  const inspectedStudents = useMemo(
    () =>
      inspectedSemester
        ? students.filter(
            (st) =>
              st.semesterId === inspectedSemester.id &&
              (deptFilter === 'all' || st.departmentId === deptFilter)
          )
        : [],
    [inspectedSemester, students, deptFilter]
  );

  const inspectedCourses = useMemo(
    () =>
      inspectedSemester
        ? courses.filter(
            (c) =>
              c.semesterId === inspectedSemester.id &&
              (deptFilter === 'all' || c.departmentId === deptFilter)
          )
        : [],
    [inspectedSemester, courses, deptFilter]
  );

  const handleCreate = async (data: SemesterForm) => {
    if (semesters.some((s) => s.code.toLowerCase() === data.code.toLowerCase())) {
      form.setError('code', { message: 'Semester code already exists' });
      return;
    }
    const newSem: Semester = {
      id: `sem-${data.number}-${Date.now().toString().slice(-4)}`,
      code: data.code.toUpperCase(),
      name: data.name,
      number: data.number,
      academicYear: data.academicYear,
      departmentId: data.departmentId && data.departmentId !== 'all' ? data.departmentId : undefined,
      cohortLabel: data.cohortLabel,
      status: data.status,
      isActive: data.status === 'active',
    };
    await apiClient.createSemester(newSem);
    addSemester(newSem);
    recordActivity({
      category: 'semester-update',
      title: `Created semester ${newSem.code}`,
      detail: `${newSem.name} · ${newSem.cohortLabel} (${newSem.academicYear})`,
      actor: user?.name,
      targetRoute: '/semesters',
    });
    form.reset();
    setShowAdd(false);
    setSelectedSemesterId(newSem.id);
    pushToast({ title: `Semester ${newSem.code} added`, variant: 'success' });
  };

  const handleSaveEdit = (data: SemesterForm) => {
    if (!editingSem) return;
    updateSemester(editingSem.id, {
      code: data.code.toUpperCase(),
      name: data.name,
      number: data.number,
      academicYear: data.academicYear,
      departmentId: data.departmentId && data.departmentId !== 'all' ? data.departmentId : undefined,
      cohortLabel: data.cohortLabel,
      status: data.status,
      isActive: data.status === 'active',
    });
    recordActivity({
      category: 'semester-update',
      title: `Updated semester ${data.code.toUpperCase()}`,
      detail: `Cohort: ${data.cohortLabel} · Status: ${data.status}`,
      actor: user?.name,
      targetRoute: '/semesters',
    });
    setEditingSem(null);
    pushToast({ title: `Updated ${data.code.toUpperCase()}`, variant: 'success' });
  };

  const studentCols: ColumnDef<Student>[] = [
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
      sortable: true,
      sortValue: (s) => s.name,
      render: (s) => <span className="font-medium text-[#0B2545]">{s.name}</span>,
    },
    {
      key: 'dept',
      header: 'Department',
      render: (s) => <span className="font-mono text-xs">{deptMap.get(s.departmentId)?.code}</span>,
    },
    {
      key: 'status',
      header: 'Enrollment',
      render: (s) => <span className="text-xs capitalize text-[#0B2545]">{s.status}</span>,
    },
  ];

  const courseCols: ColumnDef<Course>[] = [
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
      render: (c) => <span className="font-medium text-[#0B2545]">{c.title}</span>,
    },
    {
      key: 'dept',
      header: 'Department',
      render: (c) => <span className="font-mono text-xs">{deptMap.get(c.departmentId)?.code}</span>,
    },
    {
      key: 'duration',
      header: 'Duration / Credits',
      align: 'right',
      render: (c) => (
        <span className="font-mono text-xs">
          {c.durationMinutes}m · {c.credits} Cr
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-[#0B2545]">
            Academic Semesters ({semesters.length})
          </h1>
          <p className="text-xs text-[#64748B] mt-1">
            Manage semester cohorts, department allocations, and inspect semester-specific students and courses.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <FilterPanel
            filters={[
              {
                id: 'sem-status',
                label: 'Filter by semester status',
                value: statusFilter,
                onChange: (v) => setStatusFilter(v as typeof statusFilter),
                options: [
                  { label: 'All Statuses', value: 'all' },
                  { label: 'Active', value: 'active' },
                  { label: 'Planned', value: 'planned' },
                  { label: 'Completed', value: 'completed' },
                ],
              },
              {
                id: 'sem-dept',
                label: 'Filter cohort by department',
                value: deptFilter,
                onChange: setDeptFilter,
                options: [
                  { label: 'All Departments', value: 'all' },
                  ...departments.map((d) => ({ label: d.code, value: d.id })),
                ],
              },
            ]}
            onReset={() => {
              setStatusFilter('all');
              setDeptFilter('all');
            }}
          />
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => {
              setEditingSem(null);
              setShowAdd((v) => !v);
            }}
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Add Semester</span>
          </Button>
        </div>
      </div>

      {showAdd && (
        <EntityForm
          title="Add Academic Semester"
          onSubmit={form.handleSubmit(handleCreate)}
          onCancel={() => setShowAdd(false)}
          submitLabel="Save Semester"
        >
          <Input
            label="Semester Code"
            placeholder="SEM2"
            {...form.register('code')}
            error={form.formState.errors.code?.message}
          />
          <Input
            label="Semester Name"
            placeholder="Semester II (Even)"
            {...form.register('name')}
            error={form.formState.errors.name?.message}
          />
          <Input
            label="Semester Number"
            type="number"
            {...form.register('number')}
            error={form.formState.errors.number?.message}
          />
          <Input
            label="Academic Year"
            {...form.register('academicYear')}
            error={form.formState.errors.academicYear?.message}
          />
          <Select label="Department Scope" {...form.register('departmentId')}>
            <option value="all">All Departments (Institute-Wide)</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.code} · {d.name}
              </option>
            ))}
          </Select>
          <Input
            label="Student Cohort"
            placeholder="Batch 2026"
            {...form.register('cohortLabel')}
            error={form.formState.errors.cohortLabel?.message}
          />
          <Select label="Status" {...form.register('status')}>
            <option value="active">Active</option>
            <option value="planned">Planned</option>
            <option value="completed">Completed</option>
          </Select>
        </EntityForm>
      )}

      {editingSem && (
        <EntityForm
          title={`Edit Semester · ${editingSem.code}`}
          subtitle={`Semester ID: ${editingSem.id}`}
          onSubmit={editForm.handleSubmit(handleSaveEdit)}
          onCancel={() => setEditingSem(null)}
          submitLabel="Update Semester"
        >
          <Input
            label="Semester Code"
            {...editForm.register('code')}
            error={editForm.formState.errors.code?.message}
          />
          <Input
            label="Semester Name"
            {...editForm.register('name')}
            error={editForm.formState.errors.name?.message}
          />
          <Input
            label="Semester Number"
            type="number"
            {...editForm.register('number')}
            error={editForm.formState.errors.number?.message}
          />
          <Input
            label="Academic Year"
            {...editForm.register('academicYear')}
            error={editForm.formState.errors.academicYear?.message}
          />
          <Select label="Department Scope" {...editForm.register('departmentId')}>
            <option value="all">All Departments (Institute-Wide)</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.code} · {d.name}
              </option>
            ))}
          </Select>
          <Input
            label="Student Cohort"
            {...editForm.register('cohortLabel')}
            error={editForm.formState.errors.cohortLabel?.message}
          />
          <Select label="Status" {...editForm.register('status')}>
            <option value="active">Active</option>
            <option value="planned">Planned</option>
            <option value="completed">Completed</option>
          </Select>
        </EntityForm>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {semesterSummaries.map((sem) => {
          const isSelected = selectedSemesterId === sem.id;
          return (
            <div
              key={sem.id}
              className={`bg-white border rounded-lg p-5 flex flex-col justify-between gap-4 transition-colors ${
                isSelected ? 'border-[#0B2545] ring-1 ring-[#0B2545]/20' : 'border-[#E2E8F0]'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B] font-mono">
                    <CalendarDays className="w-3.5 h-3.5 text-[#13315C]" aria-hidden="true" />
                    <span>{sem.id}</span>
                    <span aria-hidden="true">·</span>
                    <span>{sem.code}</span>
                    <span aria-hidden="true">·</span>
                    <span>Sem {sem.number}</span>
                    <span aria-hidden="true">·</span>
                    <span>{sem.academicYear}</span>
                  </div>
                  <h2 className="text-base font-semibold text-[#0B2545] mt-1">{sem.name}</h2>
                  <p className="text-xs text-[#64748B] mt-0.5">
                    Cohort: {sem.cohortLabel ?? 'General Cohort'} · Scope:{' '}
                    {sem.departmentId ? deptMap.get(sem.departmentId)?.code ?? sem.departmentId : 'All Departments'}
                  </p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      editForm.reset({
                        code: sem.code,
                        name: sem.name,
                        number: sem.number,
                        academicYear: sem.academicYear,
                        departmentId: sem.departmentId ?? 'all',
                        cohortLabel: sem.cohortLabel ?? `Batch ${2027 - sem.number}`,
                        status: sem.derivedStatus,
                      });
                      setEditingSem(sem);
                      setShowAdd(false);
                    }}
                    aria-label={`Edit semester ${sem.code}`}
                    className="p-1.5 text-[#64748B] hover:text-[#0B2545] cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      toggleSemesterActive(sem.id);
                      recordActivity({
                        category: 'semester-update',
                        title: `${sem.isActive ? 'Completed' : 'Activated'} ${sem.code}`,
                        detail: `${sem.name} cycle status toggled`,
                        actor: user?.name,
                        targetRoute: '/semesters',
                      });
                    }}
                    className={`px-2.5 py-1 rounded border text-xs font-medium capitalize cursor-pointer ${
                      sem.derivedStatus === 'active'
                        ? 'bg-[#2E8B57]/10 text-[#2E8B57] border-[#2E8B57]/30'
                        : 'bg-slate-100 text-[#64748B] border-[#E2E8F0]'
                    }`}
                  >
                    {sem.derivedStatus}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3 pt-3 border-t border-[#E2E8F0] text-xs">
                <div>
                  <p className="text-[#64748B]">Students</p>
                  <p className="font-mono font-semibold text-[#0B2545] text-sm mt-0.5 tabular-nums">
                    {sem.studentCount}
                  </p>
                </div>
                <div>
                  <p className="text-[#64748B]">Courses</p>
                  <p className="font-mono font-semibold text-[#0B2545] text-sm mt-0.5 tabular-nums">
                    {sem.courseCount}
                  </p>
                </div>
                <div className="flex items-end justify-between">
                  <div>
                    <p className="text-[#64748B]">Registrations</p>
                    <p className="font-mono font-semibold text-[#0B2545] text-sm mt-0.5 tabular-nums">
                      {sem.regCount}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant={isSelected ? 'primary' : 'outline'}
                    onClick={() => setSelectedSemesterId(sem.id)}
                  >
                    <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{isSelected ? 'Inspecting' : 'Inspect'}</span>
                  </Button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {inspectedSemester && (
        <Panel
          title={`Cohort Inspection · ${inspectedSemester.name} (${inspectedSemester.code})`}
          subtitle={`${inspectedStudents.length} students · ${inspectedCourses.length} courses${
            deptFilter !== 'all' ? ` · Filtered to ${deptMap.get(deptFilter)?.code}` : ''
          }`}
          actions={
            <div className="flex items-center gap-2">
              <div className="flex items-center p-1 bg-[#F4F6F9] border border-[#E2E8F0] rounded-md text-xs">
                <button
                  type="button"
                  onClick={() => setCohortTab('students')}
                  className={`px-3 py-1 rounded cursor-pointer ${
                    cohortTab === 'students' ? 'bg-[#0B2545] text-white font-medium' : 'text-[#64748B]'
                  }`}
                >
                  Students ({inspectedStudents.length})
                </button>
                <button
                  type="button"
                  onClick={() => setCohortTab('courses')}
                  className={`px-3 py-1 rounded cursor-pointer ${
                    cohortTab === 'courses' ? 'bg-[#0B2545] text-white font-medium' : 'text-[#64748B]'
                  }`}
                >
                  Courses ({inspectedCourses.length})
                </button>
              </div>
              <button
                type="button"
                onClick={() => setSelectedSemesterId(null)}
                aria-label="Close semester cohort inspector"
                className="p-1.5 text-[#64748B] hover:text-[#0B2545] cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          }
        >
          {cohortTab === 'students' ? (
            <DataTable
              data={inspectedStudents}
              columns={studentCols}
              getRowId={(s) => s.id}
              pageSize={6}
              searchPlaceholder="Search semester students..."
              searchPredicate={(s, q) =>
                s.rollNumber.toLowerCase().includes(q) || s.name.toLowerCase().includes(q)
              }
            />
          ) : (
            <DataTable
              data={inspectedCourses}
              columns={courseCols}
              getRowId={(c) => c.id}
              pageSize={6}
              searchPlaceholder="Search semester courses..."
              searchPredicate={(c, q) =>
                c.code.toLowerCase().includes(q) || c.title.toLowerCase().includes(q)
              }
            />
          )}
        </Panel>
      )}
    </div>
  );
}

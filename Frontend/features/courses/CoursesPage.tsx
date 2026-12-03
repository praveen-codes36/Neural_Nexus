import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Edit3, Eye, Plus, Trash2, Upload, X } from 'lucide-react';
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
import type { Course } from '../../types/domain';
import { serializeToCsv } from '../../utils/csvJsonIO';
import { downloadTextFile } from '../../utils/downloadFile';

const courseSchema = z.object({
  code: z.string().min(4, 'Course code required').toUpperCase(),
  title: z.string().min(3, 'Course title required'),
  departmentId: z.string().min(1),
  semesterId: z.string().min(1),
  credits: z.coerce.number().min(1).max(8),
  durationMinutes: z.coerce.number().min(30).max(360),
  category: z.enum(['Core', 'Elective', 'Open Elective', 'Lab']),
  examType: z.enum(['theory', 'practical', 'open-elective']),
});

type CourseForm = z.infer<typeof courseSchema>;

export function CoursesPage() {
  const {
    courses,
    students,
    rooms,
    faculty,
    registrations,
    addCourse,
    updateCourse,
    removeCourse,
  } = useResourceStore();
  const { departments, semesters } = useInstitutionalStore();
  const user = useAuthStore((s) => s.user);
  const { recordActivity, ensureBaselineCaptured } = useActivityStore();
  const { pushToast, openConfirmDialog } = useUiStore();

  const [deptFilter, setDeptFilter] = useState('all');
  const [semFilter, setSemFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [showAdd, setShowAdd] = useState(false);
  const [editingCourse, setEditingCourse] = useState<Course | null>(null);
  const [detailCourse, setDetailCourse] = useState<Course | null>(null);
  const [importOpen, setImportOpen] = useState(false);

  const deptMap = useMemo(() => new Map(departments.map((d) => [d.id, d])), [departments]);
  const semMap = useMemo(() => new Map(semesters.map((s) => [s.id, s])), [semesters]);
  const studentMap = useMemo(() => new Map(students.map((s) => [s.id, s])), [students]);

  const enrollmentCount = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of registrations) {
      map.set(r.courseId, (map.get(r.courseId) ?? 0) + 1);
    }
    return map;
  }, [registrations]);

  const filtered = useMemo(() => {
    return courses.filter((c) => {
      if (deptFilter !== 'all' && c.departmentId !== deptFilter) return false;
      if (semFilter !== 'all' && c.semesterId !== semFilter) return false;
      const cat = c.category ?? 'Core';
      if (categoryFilter !== 'all' && cat !== categoryFilter) return false;
      return true;
    });
  }, [courses, deptFilter, semFilter, categoryFilter]);

  const detailRegisteredStudents = useMemo(() => {
    if (!detailCourse) return [];
    return registrations
      .filter((r) => r.courseId === detailCourse.id)
      .map((r) => ({
        registration: r,
        student: studentMap.get(r.studentId),
      }))
      .filter((item) => Boolean(item.student));
  }, [detailCourse, registrations, studentMap]);

  const form = useForm<CourseForm>({
    resolver: zodResolver(courseSchema) as never,
    defaultValues: {
      code: '',
      title: '',
      departmentId: departments[0]?.id ?? 'dept-cse',
      semesterId: semesters[0]?.id ?? 'sem-1',
      credits: 3,
      durationMinutes: 180,
      category: 'Core',
      examType: 'theory',
    },
  });

  const editForm = useForm<CourseForm>({
    resolver: zodResolver(courseSchema) as never,
    defaultValues: {
      code: '',
      title: '',
      departmentId: departments[0]?.id ?? 'dept-cse',
      semesterId: semesters[0]?.id ?? 'sem-1',
      credits: 3,
      durationMinutes: 180,
      category: 'Core',
      examType: 'theory',
    },
  });

  const handleCreate = async (data: CourseForm) => {
    if (courses.some((c) => c.code.toLowerCase() === data.code.toLowerCase())) {
      form.setError('code', { message: 'Course code already exists' });
      return;
    }
    const newCourse: Course = {
      id: `crs-${Date.now()}`,
      code: data.code.toUpperCase(),
      title: data.title,
      departmentId: data.departmentId,
      semesterId: data.semesterId,
      credits: data.credits,
      durationMinutes: data.durationMinutes,
      category: data.category,
      examType: data.examType,
      facultyId: faculty[0]?.id ?? 'fac-001',
      requiresLab: data.category === 'Lab' || data.examType === 'practical',
    };
    await apiClient.createCourse(newCourse);
    ensureBaselineCaptured({
      studentCount: students.length,
      courseCount: courses.length,
      roomCount: rooms.length,
      availableFacultyCount: faculty.filter((f) => f.available).length,
    });
    addCourse(newCourse);
    recordActivity({
      category: 'dataset-import',
      title: `Added course ${newCourse.code}`,
      detail: `${newCourse.title} (${newCourse.credits} Cr · ${newCourse.durationMinutes}m · ${newCourse.category})`,
      actor: user?.name,
      targetRoute: '/courses',
    });
    form.reset();
    setShowAdd(false);
    pushToast({ title: `Course ${newCourse.code} added`, variant: 'success' });
  };

  const handleSaveEdit = (data: CourseForm) => {
    if (!editingCourse) return;
    updateCourse(editingCourse.id, {
      code: data.code.toUpperCase(),
      title: data.title,
      departmentId: data.departmentId,
      semesterId: data.semesterId,
      credits: data.credits,
      durationMinutes: data.durationMinutes,
      category: data.category,
      examType: data.examType,
      requiresLab: data.category === 'Lab' || data.examType === 'practical',
    });
    if (detailCourse?.id === editingCourse.id) {
      setDetailCourse({ ...editingCourse, ...data });
    }
    setEditingCourse(null);
    pushToast({ title: `Updated ${data.code.toUpperCase()}`, variant: 'success' });
  };

  const columns: ColumnDef<Course>[] = [
    {
      key: 'code',
      header: 'Course ID / Code',
      sortable: true,
      sortValue: (c) => c.code,
      render: (c) => (
        <div>
          <span className="font-mono font-semibold text-[#13315C]">{c.code}</span>
          <p className="text-[11px] font-mono text-[#64748B]">{c.id}</p>
        </div>
      ),
    },
    {
      key: 'title',
      header: 'Course Title',
      sortable: true,
      sortValue: (c) => c.title,
      render: (c) => (
        <div>
          <p className="font-medium text-[#0B2545]">{c.title}</p>
          <p className="text-xs text-[#64748B]">
            {c.category ?? 'Core'} · {c.credits} Credits · {c.durationMinutes} mins
          </p>
        </div>
      ),
    },
    {
      key: 'department',
      header: 'Dept / Sem',
      sortable: true,
      sortValue: (c) => deptMap.get(c.departmentId)?.code ?? c.departmentId,
      render: (c) => (
        <span className="text-xs font-mono text-[#0B2545] whitespace-nowrap">
          {deptMap.get(c.departmentId)?.code} · {semMap.get(c.semesterId)?.code}
        </span>
      ),
    },
    {
      key: 'enrolled',
      header: 'Registrations',
      align: 'right',
      sortable: true,
      sortValue: (c) => enrollmentCount.get(c.id) ?? 0,
      render: (c) => (
        <span className="font-mono font-semibold text-[#0B2545]">
          {enrollmentCount.get(c.id) ?? 0}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (c) => (
        <div className="inline-flex items-center justify-end gap-1">
          <button
            type="button"
            onClick={() => setDetailCourse(c)}
            aria-label={`Inspect course ${c.code}`}
            className="p-1.5 text-[#64748B] hover:text-[#13315C] cursor-pointer"
          >
            <Eye className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => {
              editForm.reset({
                code: c.code,
                title: c.title,
                departmentId: c.departmentId,
                semesterId: c.semesterId,
                credits: c.credits,
                durationMinutes: c.durationMinutes,
                category: c.category ?? 'Core',
                examType: c.examType,
              });
              setEditingCourse(c);
              setShowAdd(false);
            }}
            aria-label={`Edit ${c.code}`}
            className="p-1.5 text-[#64748B] hover:text-[#0B2545] cursor-pointer"
          >
            <Edit3 className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() =>
              openConfirmDialog({
                title: `Remove ${c.code}?`,
                description: `Removes ${c.title} and associated registrations.`,
                confirmLabel: 'Remove Course',
                cancelLabel: 'Cancel',
                destructive: true,
                onConfirm: async () => {
                  await apiClient.deleteCourse(c.id);
                  removeCourse(c.id);
                  if (detailCourse?.id === c.id) setDetailCourse(null);
                  pushToast({ title: `Removed ${c.code}`, variant: 'info' });
                },
              })
            }
            aria-label={`Delete ${c.code}`}
            className="p-1.5 text-[#64748B] hover:text-[#C0392B] cursor-pointer"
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
            Courses Catalogue ({courses.length})
          </h1>
          <p className="text-xs text-[#64748B] mt-1">
            Examination subjects, durations, categories, and course-level registered student rosters.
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
                'examsync-courses.csv',
                serializeToCsv(
                  filtered.map((c) => ({
                    ...c,
                    registrations: enrollmentCount.get(c.id) ?? 0,
                  })),
                  [
                    'id',
                    'code',
                    'title',
                    'departmentId',
                    'semesterId',
                    'credits',
                    'durationMinutes',
                    'category',
                    'registrations',
                  ]
                ),
                'text/csv'
              )
            }
            onExportJson={() =>
              downloadTextFile(
                'examsync-courses.json',
                JSON.stringify(filtered, null, 2),
                'application/json'
              )
            }
          />
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => {
              setEditingCourse(null);
              setShowAdd((v) => !v);
            }}
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Add Course</span>
          </Button>
        </div>
      </div>

      {showAdd && (
        <EntityForm
          title="Add Examination Course"
          onSubmit={form.handleSubmit(handleCreate)}
          onCancel={() => setShowAdd(false)}
          submitLabel="Save Course"
        >
          <Input
            label="Course Code"
            placeholder="CSE799"
            {...form.register('code')}
            error={form.formState.errors.code?.message}
          />
          <Input
            label="Course Title"
            placeholder="Quantum Computing Systems"
            {...form.register('title')}
            error={form.formState.errors.title?.message}
          />
          <Input
            label="Credits"
            type="number"
            {...form.register('credits')}
            error={form.formState.errors.credits?.message}
          />
          <Input
            label="Exam Duration (minutes)"
            type="number"
            {...form.register('durationMinutes')}
            error={form.formState.errors.durationMinutes?.message}
          />
          <Select label="Department" {...form.register('departmentId')}>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.code} · {d.name}
              </option>
            ))}
          </Select>
          <Select label="Semester" {...form.register('semesterId')}>
            {semesters.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
          <Select label="Course Category" {...form.register('category')}>
            <option value="Core">Core</option>
            <option value="Elective">Elective</option>
            <option value="Open Elective">Open Elective</option>
            <option value="Lab">Lab</option>
          </Select>
          <Select label="Exam Type" {...form.register('examType')}>
            <option value="theory">Theory</option>
            <option value="open-elective">Open Elective</option>
            <option value="practical">Practical</option>
          </Select>
        </EntityForm>
      )}

      {editingCourse && (
        <EntityForm
          title={`Edit Course · ${editingCourse.code}`}
          subtitle={`Course ID: ${editingCourse.id}`}
          onSubmit={editForm.handleSubmit(handleSaveEdit)}
          onCancel={() => setEditingCourse(null)}
          submitLabel="Update Course"
        >
          <Input
            label="Course Code"
            {...editForm.register('code')}
            error={editForm.formState.errors.code?.message}
          />
          <Input
            label="Course Title"
            {...editForm.register('title')}
            error={editForm.formState.errors.title?.message}
          />
          <Input
            label="Credits"
            type="number"
            {...editForm.register('credits')}
            error={editForm.formState.errors.credits?.message}
          />
          <Input
            label="Exam Duration (minutes)"
            type="number"
            {...editForm.register('durationMinutes')}
            error={editForm.formState.errors.durationMinutes?.message}
          />
          <Select label="Department" {...editForm.register('departmentId')}>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.code} · {d.name}
              </option>
            ))}
          </Select>
          <Select label="Semester" {...editForm.register('semesterId')}>
            {semesters.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
          <Select label="Course Category" {...editForm.register('category')}>
            <option value="Core">Core</option>
            <option value="Elective">Elective</option>
            <option value="Open Elective">Open Elective</option>
            <option value="Lab">Lab</option>
          </Select>
          <Select label="Exam Type" {...editForm.register('examType')}>
            <option value="theory">Theory</option>
            <option value="open-elective">Open Elective</option>
            <option value="practical">Practical</option>
          </Select>
        </EntityForm>
      )}

      <div className={detailCourse ? 'grid grid-cols-1 lg:grid-cols-3 gap-6 items-start' : ''}>
        <div className={detailCourse ? 'lg:col-span-2' : ''}>
          <DataTable
            data={filtered}
            columns={columns}
            getRowId={(c) => c.id}
            searchPlaceholder="Search by course ID, code, or title..."
            searchPredicate={(c, q) =>
              c.id.toLowerCase().includes(q) ||
              c.code.toLowerCase().includes(q) ||
              c.title.toLowerCase().includes(q)
            }
            toolbarExtra={
              <FilterPanel
                filters={[
                  {
                    id: 'crs-dept',
                    label: 'Filter courses by department',
                    value: deptFilter,
                    onChange: setDeptFilter,
                    options: [
                      { label: 'All Departments', value: 'all' },
                      ...departments.map((d) => ({ label: d.code, value: d.id })),
                    ],
                  },
                  {
                    id: 'crs-sem',
                    label: 'Filter courses by semester',
                    value: semFilter,
                    onChange: setSemFilter,
                    options: [
                      { label: 'All Semesters', value: 'all' },
                      ...semesters.map((s) => ({ label: s.code, value: s.id })),
                    ],
                  },
                  {
                    id: 'crs-cat',
                    label: 'Filter courses by category',
                    value: categoryFilter,
                    onChange: setCategoryFilter,
                    options: [
                      { label: 'All Categories', value: 'all' },
                      { label: 'Core', value: 'Core' },
                      { label: 'Elective', value: 'Elective' },
                      { label: 'Open Elective', value: 'Open Elective' },
                      { label: 'Lab', value: 'Lab' },
                    ],
                  },
                ]}
                onReset={() => {
                  setDeptFilter('all');
                  setSemFilter('all');
                  setCategoryFilter('all');
                }}
              />
            }
          />
        </div>

        {detailCourse && (
          <aside
            aria-label="Course Registered Students"
            className="bg-white border border-[#E2E8F0] rounded-lg p-5 space-y-4"
          >
            <div className="flex items-start justify-between gap-2 border-b border-[#E2E8F0] pb-3">
              <div>
                <p className="text-[11px] font-mono text-[#64748B]">
                  {detailCourse.code} · {detailCourse.id}
                </p>
                <h2 className="text-base font-semibold text-[#0B2545]">{detailCourse.title}</h2>
              </div>
              <button
                type="button"
                onClick={() => setDetailCourse(null)}
                aria-label="Close course details"
                className="p-1 text-[#64748B] hover:text-[#0B2545] cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <dl className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <dt className="text-[#64748B]">Category</dt>
                <dd className="font-semibold text-[#0B2545]">{detailCourse.category ?? 'Core'}</dd>
              </div>
              <div>
                <dt className="text-[#64748B]">Duration / Credits</dt>
                <dd className="font-mono font-semibold text-[#0B2545]">
                  {detailCourse.durationMinutes}m · {detailCourse.credits} Cr
                </dd>
              </div>
            </dl>

            <div className="pt-2 border-t border-[#E2E8F0] space-y-2">
              <p className="text-xs font-semibold text-[#0B2545] tabular-nums">
                Registered Students ({detailRegisteredStudents.length})
              </p>
              {detailRegisteredStudents.length === 0 ? (
                <p className="text-xs text-[#64748B]">No students currently registered.</p>
              ) : (
                <div className="max-h-80 overflow-y-auto border border-[#E2E8F0] rounded-md divide-y divide-[#E2E8F0] text-xs">
                  {detailRegisteredStudents.map(({ registration, student }) => (
                    <div key={registration.id} className="px-3 py-2 flex items-center justify-between gap-2">
                      <div>
                        <span className="font-mono font-semibold text-[#13315C] mr-1.5">
                          {student?.rollNumber}
                        </span>
                        <span className="text-[#0B2545]">{student?.name}</span>
                      </div>
                      <span
                        className={`text-[11px] font-medium ${
                          registration.verified ? 'text-[#2E8B57]' : 'text-[#F28C28]'
                        }`}
                      >
                        {registration.verified ? 'Verified' : 'Pending'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
        )}
      </div>

      <ImportWizard
        isOpen={importOpen}
        onClose={() => setImportOpen(false)}
        defaultEntity="courses"
      />
    </div>
  );
}

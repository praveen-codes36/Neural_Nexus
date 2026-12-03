import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Archive, Edit3, Eye, Plus, Trash2, Upload, X } from 'lucide-react';
import { DataTable, type ColumnDef } from '../../components/data-display/DataTable';
import { ExportMenu } from '../../components/data-display/ExportMenu';
import { FilterPanel } from '../../components/data-display/FilterPanel';
import { ConfirmationDialog } from '../../components/feedback/ConfirmDialog';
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
import type { Department } from '../../types/domain';
import { serializeToCsv } from '../../utils/csvJsonIO';
import { downloadTextFile } from '../../utils/downloadFile';
import { getDepartmentDependencies } from '../../utils/institutionalDataLogic';

const deptSchema = z.object({
  code: z.string().min(2, 'Department code must be 2–8 characters').max(8).toUpperCase(),
  name: z.string().min(4, 'Department name is required'),
  buildingBlock: z.string().min(3, 'Building block is required'),
  headOfDepartment: z.string().min(3, 'Head of Department is required'),
  status: z.enum(['active', 'archived']),
});

type DeptForm = z.infer<typeof deptSchema>;

interface DeptRow extends Department {
  liveStudents: number;
  liveCourses: number;
  liveFaculty: number;
  liveTas: number;
}

export function DepartmentsPage() {
  const { institution, departments, addDepartment, updateDepartment, removeDepartment } =
    useInstitutionalStore();
  const { students, courses, faculty, teachingAssistants, reassignDepartmentDependencies } =
    useResourceStore();
  const user = useAuthStore((s) => s.user);
  const recordActivity = useActivityStore((s) => s.recordActivity);
  const pushToast = useUiStore((s) => s.pushToast);

  const [showAdd, setShowAdd] = useState(false);
  const [editingDept, setEditingDept] = useState<Department | null>(null);
  const [detailDept, setDetailDept] = useState<DeptRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DeptRow | null>(null);
  const [reassignTargetId, setReassignTargetId] = useState<string>('');
  const [importOpen, setImportOpen] = useState(false);
  const [blockFilter, setBlockFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  const form = useForm<DeptForm>({
    resolver: zodResolver(deptSchema),
    defaultValues: {
      code: '',
      name: '',
      buildingBlock: '',
      headOfDepartment: '',
      status: 'active',
    },
  });

  const editForm = useForm<DeptForm>({
    resolver: zodResolver(deptSchema),
    defaultValues: {
      code: '',
      name: '',
      buildingBlock: '',
      headOfDepartment: '',
      status: 'active',
    },
  });

  const rows = useMemo<DeptRow[]>(() => {
    return departments
      .map((d) => ({
        ...d,
        status: d.status ?? 'active',
        liveStudents: students.filter((s) => s.departmentId === d.id).length,
        liveCourses: courses.filter((c) => c.departmentId === d.id).length,
        liveFaculty: faculty.filter((f) => f.departmentId === d.id).length,
        liveTas: teachingAssistants.filter((t) => t.departmentId === d.id).length,
      }))
      .filter((d) => {
        if (blockFilter !== 'all' && d.buildingBlock !== blockFilter) return false;
        if (statusFilter !== 'all' && (d.status ?? 'active') !== statusFilter) return false;
        return true;
      });
  }, [departments, students, courses, faculty, teachingAssistants, blockFilter, statusFilter]);

  const blocks = useMemo(
    () => Array.from(new Set(departments.map((d) => d.buildingBlock))),
    [departments]
  );

  const deleteDeps = useMemo(() => {
    if (!deleteTarget) return null;
    return getDepartmentDependencies(deleteTarget.id, {
      students,
      courses,
      faculty,
      teachingAssistants,
    });
  }, [deleteTarget, students, courses, faculty, teachingAssistants]);

  const handleCreate = async (data: DeptForm) => {
    if (departments.some((d) => d.code.toLowerCase() === data.code.toLowerCase())) {
      form.setError('code', { message: 'Department code already exists' });
      return;
    }
    const newDept: Department = {
      id: `dept-${data.code.toLowerCase()}-${Date.now().toString().slice(-4)}`,
      code: data.code.toUpperCase(),
      name: data.name,
      institutionId: institution.id,
      buildingBlock: data.buildingBlock,
      headOfDepartment: data.headOfDepartment,
      status: data.status,
      studentCount: 0,
    };
    try {
      await apiClient.createDepartment(newDept);
      addDepartment(newDept);
      recordActivity({
        category: 'department-update',
        title: `Added department ${newDept.code}`,
        detail: `${newDept.name} (${newDept.buildingBlock}) · HoD: ${newDept.headOfDepartment}`,
        actor: user?.name,
        targetRoute: '/departments',
      });
      form.reset();
      setShowAdd(false);
      pushToast({ title: `Department ${newDept.code} added`, variant: 'success' });
    } catch (err) {
      pushToast({
        title: 'Create failed',
        description: err instanceof Error ? err.message : 'Unable to save department',
        variant: 'error',
      });
    }
  };

  const handleSaveEdit = async (data: DeptForm) => {
    if (!editingDept) return;
    try {
      await apiClient.updateDepartment(editingDept.id, data);
      updateDepartment(editingDept.id, {
        code: data.code.toUpperCase(),
        name: data.name,
        buildingBlock: data.buildingBlock,
        headOfDepartment: data.headOfDepartment,
        status: data.status,
      });
      recordActivity({
        category: 'department-update',
        title: `Updated department ${data.code.toUpperCase()}`,
        detail: `Status: ${data.status} · HoD: ${data.headOfDepartment}`,
        actor: user?.name,
        targetRoute: '/departments',
      });
      setEditingDept(null);
      pushToast({ title: `Updated ${data.code.toUpperCase()}`, variant: 'success' });
    } catch (err) {
      pushToast({
        title: 'Update failed',
        description: err instanceof Error ? err.message : 'Unable to update department',
        variant: 'error',
      });
    }
  };

  const handleArchiveInstead = async () => {
    if (!deleteTarget) return;
    await apiClient.updateDepartment(deleteTarget.id, { status: 'archived' });
    updateDepartment(deleteTarget.id, { status: 'archived' });
    recordActivity({
      category: 'department-update',
      title: `Archived department ${deleteTarget.code}`,
      detail: `Preserved ${deleteDeps?.totalDependencies ?? 0} dependent records`,
      actor: user?.name,
      status: 'warning',
      targetRoute: '/departments',
    });
    pushToast({ title: `Archived ${deleteTarget.code}`, variant: 'info' });
    setDeleteTarget(null);
  };

  const handleReassignAndDelete = async () => {
    if (!deleteTarget) return;
    if (deleteDeps && !deleteDeps.canDeleteSafely) {
      if (!reassignTargetId || reassignTargetId === deleteTarget.id) {
        pushToast({
          title: 'Select target department',
          description: 'Choose another active department for safe dependency reassignment.',
          variant: 'warning',
        });
        return;
      }
      reassignDepartmentDependencies(deleteTarget.id, reassignTargetId);
    }
    await apiClient.deleteDepartment(deleteTarget.id);
    removeDepartment(deleteTarget.id);
    recordActivity({
      category: 'department-update',
      title: `Removed department ${deleteTarget.code}`,
      detail:
        deleteDeps && !deleteDeps.canDeleteSafely
          ? `Reassigned ${deleteDeps.totalDependencies} dependencies before deletion`
          : 'Zero dependent records existed',
      actor: user?.name,
      status: 'warning',
      targetRoute: '/departments',
    });
    pushToast({ title: `Deleted ${deleteTarget.code}`, variant: 'info' });
    if (detailDept?.id === deleteTarget.id) setDetailDept(null);
    setDeleteTarget(null);
    setReassignTargetId('');
  };

  const columns: ColumnDef<DeptRow>[] = [
    {
      key: 'id',
      header: 'Dept ID / Code',
      sortable: true,
      sortValue: (d) => d.code,
      render: (d) => (
        <div>
          <span className="font-mono font-bold text-[#13315C]">{d.code}</span>
          <p className="text-[11px] font-mono text-[#64748B]">{d.id}</p>
        </div>
      ),
    },
    {
      key: 'name',
      header: 'Department & Institution',
      sortable: true,
      sortValue: (d) => d.name,
      render: (d) => (
        <div>
          <p className="font-medium text-[#0B2545]">{d.name}</p>
          <p className="text-xs text-[#64748B]">
            {institution.shortName} · {d.buildingBlock}
          </p>
        </div>
      ),
    },
    {
      key: 'hod',
      header: 'Head of Department',
      sortable: true,
      sortValue: (d) => d.headOfDepartment,
      render: (d) => <span className="text-xs text-[#0B2545]">{d.headOfDepartment}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      sortValue: (d) => d.status ?? 'active',
      render: (d) => (
        <span
          className={`text-xs font-semibold capitalize ${
            (d.status ?? 'active') === 'active' ? 'text-[#2E8B57]' : 'text-[#64748B]'
          }`}
        >
          {d.status ?? 'active'}
        </span>
      ),
    },
    {
      key: 'students',
      header: 'Students',
      align: 'right',
      sortable: true,
      sortValue: (d) => d.liveStudents,
      render: (d) => <span className="font-mono text-xs tabular-nums">{d.liveStudents}</span>,
    },
    {
      key: 'courses',
      header: 'Courses',
      align: 'right',
      sortable: true,
      sortValue: (d) => d.liveCourses,
      render: (d) => <span className="font-mono text-xs tabular-nums">{d.liveCourses}</span>,
    },
    {
      key: 'faculty',
      header: 'Faculty',
      align: 'right',
      sortable: true,
      sortValue: (d) => d.liveFaculty,
      render: (d) => <span className="font-mono text-xs tabular-nums">{d.liveFaculty}</span>,
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (d) => (
        <div className="inline-flex items-center justify-end gap-1">
          <button
            type="button"
            onClick={() => setDetailDept(d)}
            aria-label={`View details for ${d.code}`}
            className="p-1.5 text-[#64748B] hover:text-[#13315C] rounded cursor-pointer"
          >
            <Eye className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => {
              editForm.reset({
                code: d.code,
                name: d.name,
                buildingBlock: d.buildingBlock,
                headOfDepartment: d.headOfDepartment,
                status: d.status ?? 'active',
              });
              setEditingDept(d);
              setShowAdd(false);
            }}
            aria-label={`Edit ${d.code}`}
            className="p-1.5 text-[#64748B] hover:text-[#0B2545] rounded cursor-pointer"
          >
            <Edit3 className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => {
              const fallbackTarget = departments.find((other) => other.id !== d.id)?.id ?? '';
              setReassignTargetId(fallbackTarget);
              setDeleteTarget(d);
            }}
            aria-label={`Delete ${d.code}`}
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
            Academic Departments ({departments.length})
          </h1>
          <p className="text-xs text-[#64748B] mt-1">
            {institution.name} · Manage department status, HoDs, dependency-safe deletion, and bulk imports.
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
                'examsync-departments.csv',
                serializeToCsv(rows, [
                  'id',
                  'code',
                  'name',
                  'buildingBlock',
                  'headOfDepartment',
                  'status',
                  'liveStudents',
                  'liveCourses',
                  'liveFaculty',
                ]),
                'text/csv'
              )
            }
            onExportJson={() =>
              downloadTextFile(
                'examsync-departments.json',
                JSON.stringify(rows, null, 2),
                'application/json'
              )
            }
          />
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => {
              setEditingDept(null);
              setShowAdd((v) => !v);
            }}
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Add Department</span>
          </Button>
        </div>
      </div>

      {showAdd && (
        <EntityForm
          title="Register Academic Department"
          subtitle={`Institution: ${institution.name}`}
          onSubmit={form.handleSubmit(handleCreate)}
          onCancel={() => setShowAdd(false)}
          submitLabel="Save Department"
        >
          <Input
            label="Department Code"
            placeholder="AI"
            {...form.register('code')}
            error={form.formState.errors.code?.message}
          />
          <Input
            label="Department Name"
            placeholder="Artificial Intelligence"
            {...form.register('name')}
            error={form.formState.errors.name?.message}
          />
          <Input
            label="Academic Block"
            placeholder="Academic Block D"
            {...form.register('buildingBlock')}
            error={form.formState.errors.buildingBlock?.message}
          />
          <Input
            label="Head of Department"
            placeholder="Prof. K. Subramanian"
            {...form.register('headOfDepartment')}
            error={form.formState.errors.headOfDepartment?.message}
          />
          <Select label="Status" {...form.register('status')}>
            <option value="active">Active</option>
            <option value="archived">Archived</option>
          </Select>
        </EntityForm>
      )}

      {editingDept && (
        <EntityForm
          title={`Edit Department · ${editingDept.code}`}
          subtitle={`Department ID: ${editingDept.id}`}
          onSubmit={editForm.handleSubmit(handleSaveEdit)}
          onCancel={() => setEditingDept(null)}
          submitLabel="Update Department"
        >
          <Input
            label="Department Code"
            {...editForm.register('code')}
            error={editForm.formState.errors.code?.message}
          />
          <Input
            label="Department Name"
            {...editForm.register('name')}
            error={editForm.formState.errors.name?.message}
          />
          <Input
            label="Academic Block"
            {...editForm.register('buildingBlock')}
            error={editForm.formState.errors.buildingBlock?.message}
          />
          <Input
            label="Head of Department"
            {...editForm.register('headOfDepartment')}
            error={editForm.formState.errors.headOfDepartment?.message}
          />
          <Select label="Status" {...editForm.register('status')}>
            <option value="active">Active</option>
            <option value="archived">Archived</option>
          </Select>
        </EntityForm>
      )}

      <div className={detailDept ? 'grid grid-cols-1 lg:grid-cols-3 gap-6 items-start' : ''}>
        <div className={detailDept ? 'lg:col-span-2' : ''}>
          <DataTable
            data={rows}
            columns={columns}
            getRowId={(d) => d.id}
            pageSize={8}
            searchPlaceholder="Search department ID, code, name, or HoD..."
            searchPredicate={(d, q) =>
              d.id.toLowerCase().includes(q) ||
              d.code.toLowerCase().includes(q) ||
              d.name.toLowerCase().includes(q) ||
              d.headOfDepartment.toLowerCase().includes(q)
            }
            toolbarExtra={
              <FilterPanel
                filters={[
                  {
                    id: 'block',
                    label: 'Filter by academic block',
                    value: blockFilter,
                    onChange: setBlockFilter,
                    options: [
                      { label: 'All Blocks', value: 'all' },
                      ...blocks.map((b) => ({ label: b, value: b })),
                    ],
                  },
                  {
                    id: 'status',
                    label: 'Filter by department status',
                    value: statusFilter,
                    onChange: setStatusFilter,
                    options: [
                      { label: 'All Statuses', value: 'all' },
                      { label: 'Active', value: 'active' },
                      { label: 'Archived', value: 'archived' },
                    ],
                  },
                ]}
                onReset={() => {
                  setBlockFilter('all');
                  setStatusFilter('all');
                }}
              />
            }
          />
        </div>

        {detailDept && (
          <aside className="bg-white border border-[#E2E8F0] rounded-lg p-5 space-y-4">
            <div className="flex items-start justify-between gap-2 border-b border-[#E2E8F0] pb-3">
              <div>
                <p className="text-[11px] font-mono text-[#64748B]">{detailDept.id}</p>
                <h2 className="text-base font-semibold text-[#0B2545]">
                  {detailDept.code} · {detailDept.name}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setDetailDept(null)}
                aria-label="Close department details"
                className="p-1 text-[#64748B] hover:text-[#0B2545] cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <dl className="space-y-2 text-xs">
              <div className="flex justify-between">
                <dt className="text-[#64748B]">Institution</dt>
                <dd className="font-medium text-[#0B2545]">{institution.shortName}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[#64748B]">Academic Block</dt>
                <dd className="font-medium text-[#0B2545]">{detailDept.buildingBlock}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[#64748B]">Head of Department</dt>
                <dd className="font-medium text-[#0B2545]">{detailDept.headOfDepartment}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[#64748B]">Status</dt>
                <dd className="font-semibold capitalize text-[#0B2545]">
                  {detailDept.status ?? 'active'}
                </dd>
              </div>
            </dl>
            <div className="grid grid-cols-2 gap-2 pt-3 border-t border-[#E2E8F0] text-xs tabular-nums">
              <div className="p-2.5 bg-[#F4F6F9] rounded">
                <p className="text-[#64748B]">Students</p>
                <p className="font-mono font-bold text-sm text-[#0B2545]">{detailDept.liveStudents}</p>
              </div>
              <div className="p-2.5 bg-[#F4F6F9] rounded">
                <p className="text-[#64748B]">Courses</p>
                <p className="font-mono font-bold text-sm text-[#0B2545]">{detailDept.liveCourses}</p>
              </div>
              <div className="p-2.5 bg-[#F4F6F9] rounded">
                <p className="text-[#64748B]">Faculty</p>
                <p className="font-mono font-bold text-sm text-[#0B2545]">{detailDept.liveFaculty}</p>
              </div>
              <div className="p-2.5 bg-[#F4F6F9] rounded">
                <p className="text-[#64748B]">Teaching Assistants</p>
                <p className="font-mono font-bold text-sm text-[#0B2545]">{detailDept.liveTas}</p>
              </div>
            </div>
          </aside>
        )}
      </div>

      <ConfirmationDialog
        isOpen={Boolean(deleteTarget)}
        title={
          deleteDeps && !deleteDeps.canDeleteSafely
            ? `Cannot Delete ${deleteTarget?.code ?? ''} Directly — Dependent Records Exist`
            : `Delete Department ${deleteTarget?.code ?? ''}?`
        }
        description={
          deleteDeps && !deleteDeps.canDeleteSafely
            ? `${deleteTarget?.name} currently owns ${deleteDeps.studentsCount} students, ${deleteDeps.coursesCount} courses, ${deleteDeps.facultyCount} faculty, and ${deleteDeps.tasCount} teaching assistants. Archive it safely or reassign all dependencies before deletion.`
            : `${deleteTarget?.name} has zero dependent records and can be permanently removed.`
        }
        confirmLabel={
          deleteDeps && !deleteDeps.canDeleteSafely
            ? 'Reassign & Delete'
            : 'Delete Department'
        }
        destructive
        onConfirm={handleReassignAndDelete}
        onCancel={() => setDeleteTarget(null)}
      >
        {deleteDeps && !deleteDeps.canDeleteSafely && (
          <div className="space-y-3 p-3.5 bg-[#F8FAFC] border border-[#E2E8F0] rounded-md">
            <Select
              label="Reassign all dependent records to:"
              value={reassignTargetId}
              onChange={(e) => setReassignTargetId(e.target.value)}
            >
              {departments
                .filter((d) => d.id !== deleteTarget?.id)
                .map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} · {d.name}
                  </option>
                ))}
            </Select>
            <div className="flex items-center justify-between pt-2 border-t border-[#E2E8F0]">
              <span className="text-xs text-[#64748B]">Prefer preserving records?</span>
              <Button type="button" variant="outline" size="sm" onClick={handleArchiveInstead}>
                <Archive className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Archive Instead</span>
              </Button>
            </div>
          </div>
        )}
      </ConfirmationDialog>

      <ImportWizard
        isOpen={importOpen}
        onClose={() => setImportOpen(false)}
        defaultEntity="departments"
      />
    </div>
  );
}

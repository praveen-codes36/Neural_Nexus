import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { CalendarDays, Edit3, Plus, Upload } from 'lucide-react';
import { DataTable, type ColumnDef } from '../../components/data-display/DataTable';
import { ExportMenu } from '../../components/data-display/ExportMenu';
import { FilterPanel } from '../../components/data-display/FilterPanel';
import { EntityForm } from '../../components/forms/EntityForm';
import { ImportWizard } from '../../components/forms/ImportWizard';
import { Button } from '../../components/ui/Button';
import { Panel } from '../../components/ui/Card';
import { Input, Select } from '../../components/ui/Input';
import { apiClient } from '../../services/apiClient';
import { useActivityStore } from '../../store/useActivityStore';
import { useAuthStore } from '../../store/useAuthStore';
import { useExaminationStore } from '../../store/useExaminationStore';
import { useInstitutionalStore } from '../../store/useInstitutionalStore';
import { useResourceStore } from '../../store/useResourceStore';
import { useSchedulingStore } from '../../store/useSchedulingStore';
import { useUiStore } from '../../store/useUiStore';
import type { Faculty } from '../../types/domain';
import { serializeToCsv } from '../../utils/csvJsonIO';
import { downloadTextFile } from '../../utils/downloadFile';

const facultySchema = z.object({
  employeeCode: z.string().min(4).toUpperCase(),
  name: z.string().min(3),
  email: z.string().email(),
  phone: z.string().optional(),
  departmentId: z.string().min(1),
  designation: z.enum(['Professor', 'Associate Professor', 'Assistant Professor']),
  maxInvigilationDuties: z.coerce.number().min(1).max(20),
  eligibleForInvigilation: z.boolean(),
});

type FacultyForm = z.infer<typeof facultySchema>;

export function FacultyPage() {
  const {
    faculty,
    students,
    courses,
    rooms,
    addFaculty,
    updateFaculty,
    toggleFacultyAvailability,
  } = useResourceStore();
  const { departments } = useInstitutionalStore();
  const slots = useExaminationStore((s) => s.slots);
  const facultyAssignments = useSchedulingStore((s) => s.facultyAssignments);
  const user = useAuthStore((s) => s.user);
  const { recordActivity, ensureBaselineCaptured } = useActivityStore();
  const pushToast = useUiStore((s) => s.pushToast);

  const [showAdd, setShowAdd] = useState(false);
  const [editingFaculty, setEditingFaculty] = useState<Faculty | null>(null);
  const [selectedFacultyId, setSelectedFacultyId] = useState<string>(faculty[0]?.id ?? '');
  const [deptFilter, setDeptFilter] = useState('all');
  const [eligFilter, setEligFilter] = useState('all');
  const [importOpen, setImportOpen] = useState(false);

  const deptMap = useMemo(() => new Map(departments.map((d) => [d.id, d])), [departments]);
  const slotMap = useMemo(() => new Map(slots.map((sl) => [sl.id, sl])), [slots]);
  const roomMap = useMemo(() => new Map(rooms.map((r) => [r.id, r])), [rooms]);

  const examDates = useMemo(() => {
    const map = new Map<string, string>();
    for (const sl of slots) {
      if (!map.has(sl.date)) {
        map.set(sl.date, `Day ${sl.dayIndex}`);
      }
    }
    return Array.from(map.entries()).map(([date, dayLabel]) => ({ date, dayLabel }));
  }, [slots]);

  const dutyCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const fa of facultyAssignments) {
      m.set(fa.facultyId, (m.get(fa.facultyId) ?? 0) + 1);
    }
    return m;
  }, [facultyAssignments]);

  const filteredFaculty = useMemo(() => {
    return faculty.filter((f) => {
      if (deptFilter !== 'all' && f.departmentId !== deptFilter) return false;
      const eligible = f.eligibleForInvigilation ?? true;
      if (eligFilter === 'eligible' && !eligible) return false;
      if (eligFilter === 'exempt' && eligible) return false;
      return true;
    });
  }, [faculty, deptFilter, eligFilter]);

  const selectedFaculty = useMemo(
    () => faculty.find((f) => f.id === selectedFacultyId) ?? faculty[0] ?? null,
    [faculty, selectedFacultyId]
  );

  const selectedDutyHistory = useMemo(() => {
    if (!selectedFaculty) return [];
    return facultyAssignments
      .filter((fa) => fa.facultyId === selectedFaculty.id)
      .map((fa) => ({
        assignment: fa,
        slot: slotMap.get(fa.slotId),
        room: roomMap.get(fa.roomId),
      }))
      .sort((a, b) => (a.slot?.date ?? '').localeCompare(b.slot?.date ?? ''));
  }, [selectedFaculty, facultyAssignments, slotMap, roomMap]);

  const form = useForm<FacultyForm>({
    resolver: zodResolver(facultySchema) as never,
    defaultValues: {
      employeeCode: '',
      name: '',
      email: '',
      phone: '',
      departmentId: departments[0]?.id ?? 'dept-cse',
      designation: 'Assistant Professor',
      maxInvigilationDuties: 6,
      eligibleForInvigilation: true,
    },
  });

  const editForm = useForm<FacultyForm>({
    resolver: zodResolver(facultySchema) as never,
    defaultValues: {
      employeeCode: '',
      name: '',
      email: '',
      phone: '',
      departmentId: departments[0]?.id ?? 'dept-cse',
      designation: 'Assistant Professor',
      maxInvigilationDuties: 6,
      eligibleForInvigilation: true,
    },
  });

  const handleCreate = (data: FacultyForm) => {
    ensureBaselineCaptured({
      studentCount: students.length,
      courseCount: courses.length,
      roomCount: rooms.length,
      availableFacultyCount: faculty.filter((f) => f.available).length,
    });
    const newMember: Faculty = {
      id: `fac-${Date.now()}`,
      employeeCode: data.employeeCode.toUpperCase(),
      name: data.name,
      email: data.email,
      phone: data.phone,
      departmentId: data.departmentId,
      designation: data.designation,
      maxInvigilationDuties: data.maxInvigilationDuties,
      eligibleForInvigilation: data.eligibleForInvigilation,
      available: true,
      unavailableDates: [],
      leaveDates: [],
    };
    addFaculty(newMember);
    setSelectedFacultyId(newMember.id);
    recordActivity({
      category: 'faculty-change',
      title: `Added faculty ${data.name}`,
      detail: `${data.employeeCode} · ${data.designation}`,
      actor: user?.name,
      targetRoute: '/faculty',
    });
    form.reset();
    setShowAdd(false);
    pushToast({ title: `Added faculty ${data.name}`, variant: 'success' });
  };

  const handleSaveEdit = async (data: FacultyForm) => {
    if (!editingFaculty) return;
    await apiClient.updateFaculty(editingFaculty.id, data);
    updateFaculty(editingFaculty.id, {
      employeeCode: data.employeeCode.toUpperCase(),
      name: data.name,
      email: data.email,
      phone: data.phone,
      departmentId: data.departmentId,
      designation: data.designation,
      maxInvigilationDuties: data.maxInvigilationDuties,
      eligibleForInvigilation: data.eligibleForInvigilation,
    });
    setEditingFaculty(null);
    pushToast({ title: `Updated ${data.name}`, variant: 'success' });
  };

  const cycleDateStatus = async (member: Faculty, date: string) => {
    const unavailable = new Set(member.unavailableDates ?? []);
    const leave = new Set(member.leaveDates ?? []);

    let nextState: 'Available' | 'Unavailable' | 'On Leave' = 'Available';
    if (!unavailable.has(date) && !leave.has(date)) {
      unavailable.add(date);
      nextState = 'Unavailable';
    } else if (unavailable.has(date)) {
      unavailable.delete(date);
      leave.add(date);
      nextState = 'On Leave';
    } else {
      leave.delete(date);
      nextState = 'Available';
    }

    const patch = {
      unavailableDates: Array.from(unavailable),
      leaveDates: Array.from(leave),
    };
    await apiClient.updateFaculty(member.id, patch);
    updateFaculty(member.id, patch);
    recordActivity({
      category: 'faculty-change',
      title: `${member.name} date ${date} set to ${nextState}`,
      detail: `${member.employeeCode} availability calendar updated`,
      actor: user?.name,
      status: nextState === 'Available' ? 'completed' : 'warning',
      targetRoute: '/faculty',
    });
  };

  const columns: ColumnDef<Faculty>[] = [
    {
      key: 'code',
      header: 'Faculty ID / Code',
      sortable: true,
      sortValue: (f) => f.employeeCode,
      render: (f) => (
        <div>
          <span className="font-mono text-xs font-semibold text-[#13315C]">{f.employeeCode}</span>
          <p className="text-[11px] font-mono text-[#64748B]">{f.id}</p>
        </div>
      ),
    },
    {
      key: 'name',
      header: 'Faculty & Contact',
      sortable: true,
      sortValue: (f) => f.name,
      render: (f) => (
        <div>
          <p className="font-medium text-[#0B2545]">{f.name}</p>
          <p className="text-xs text-[#64748B]">
            {f.designation} · {f.email}
            {f.phone ? ` · ${f.phone}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'dept',
      header: 'Dept',
      render: (f) => <span className="font-mono text-xs">{deptMap.get(f.departmentId)?.code}</span>,
    },
    {
      key: 'eligibility',
      header: 'Eligibility',
      render: (f) => (
        <button
          type="button"
          onClick={() =>
            updateFaculty(f.id, {
              eligibleForInvigilation: !(f.eligibleForInvigilation ?? true),
            })
          }
          className={`text-xs font-medium cursor-pointer ${
            (f.eligibleForInvigilation ?? true) ? 'text-[#2E8B57]' : 'text-[#64748B]'
          }`}
        >
          {(f.eligibleForInvigilation ?? true) ? 'Eligible' : 'Exempt'}
        </button>
      ),
    },
    {
      key: 'duties',
      header: 'Duties',
      align: 'right',
      render: (f) => (
        <span className="font-mono text-xs">
          {dutyCounts.get(f.id) ?? 0} / {f.maxInvigilationDuties}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Availability / Actions',
      align: 'right',
      render: (f) => (
        <div className="inline-flex items-center justify-end gap-1.5">
          <button
            type="button"
            onClick={() => {
              ensureBaselineCaptured({
                studentCount: students.length,
                courseCount: courses.length,
                roomCount: rooms.length,
                availableFacultyCount: faculty.filter((fac) => fac.available).length,
              });
              toggleFacultyAvailability(f.id);
              recordActivity({
                category: 'faculty-change',
                title: `${f.name} marked ${f.available ? 'On Leave' : 'Available'}`,
                detail: `${f.employeeCode} invigilation status toggled`,
                actor: user?.name,
                status: f.available ? 'warning' : 'completed',
                targetRoute: '/faculty',
              });
            }}
            className={`px-2 py-1 text-xs font-medium rounded border cursor-pointer ${
              f.available
                ? 'bg-[#2E8B57]/10 text-[#2E8B57] border-[#2E8B57]/30'
                : 'bg-slate-100 text-[#64748B] border-[#E2E8F0]'
            }`}
          >
            {f.available ? 'Available' : 'On Leave'}
          </button>
          <button
            type="button"
            onClick={() => setSelectedFacultyId(f.id)}
            aria-label={`Open calendar for ${f.name}`}
            className={`p-1.5 rounded cursor-pointer ${
              selectedFaculty?.id === f.id
                ? 'bg-[#0B2545] text-white'
                : 'text-[#64748B] hover:text-[#0B2545]'
            }`}
          >
            <CalendarDays className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => {
              editForm.reset({
                employeeCode: f.employeeCode,
                name: f.name,
                email: f.email,
                phone: f.phone ?? '',
                departmentId: f.departmentId,
                designation: f.designation,
                maxInvigilationDuties: f.maxInvigilationDuties,
                eligibleForInvigilation: f.eligibleForInvigilation ?? true,
              });
              setEditingFaculty(f);
              setShowAdd(false);
            }}
            aria-label={`Edit ${f.name}`}
            className="p-1.5 text-[#64748B] hover:text-[#0B2545] cursor-pointer"
          >
            <Edit3 className="w-4 h-4" aria-hidden="true" />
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
            Faculty Invigilators ({faculty.length})
          </h1>
          <p className="text-xs text-[#64748B] mt-1">
            Manage faculty eligibility, contact details, visual availability calendar, and duty assignments.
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
                'examsync-faculty.csv',
                serializeToCsv(filteredFaculty, [
                  'id',
                  'employeeCode',
                  'name',
                  'email',
                  'phone',
                  'departmentId',
                  'designation',
                  'maxInvigilationDuties',
                  'available',
                ]),
                'text/csv'
              )
            }
          />
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => {
              setEditingFaculty(null);
              setShowAdd((v) => !v);
            }}
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Add Faculty</span>
          </Button>
        </div>
      </div>

      {showAdd && (
        <EntityForm
          title="Add Faculty Member"
          onSubmit={form.handleSubmit(handleCreate)}
          onCancel={() => setShowAdd(false)}
          submitLabel="Save Faculty"
        >
          <Input
            label="Employee Code"
            placeholder="FAC-CSE-99"
            {...form.register('employeeCode')}
            error={form.formState.errors.employeeCode?.message}
          />
          <Input
            label="Full Name"
            placeholder="Dr. Meera Iyer"
            {...form.register('name')}
            error={form.formState.errors.name?.message}
          />
          <Input
            label="Email"
            type="email"
            placeholder="meera@sample.edu.in"
            {...form.register('email')}
            error={form.formState.errors.email?.message}
          />
          <Input label="Contact Phone" placeholder="+91 98401 22019" {...form.register('phone')} />
          <Select label="Department" {...form.register('departmentId')}>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.code} · {d.name}
              </option>
            ))}
          </Select>
          <Select label="Designation" {...form.register('designation')}>
            <option value="Professor">Professor</option>
            <option value="Associate Professor">Associate Professor</option>
            <option value="Assistant Professor">Assistant Professor</option>
          </Select>
          <Input
            label="Max Invigilation Duties"
            type="number"
            {...form.register('maxInvigilationDuties')}
          />
          <label className="flex items-center gap-2 text-xs font-medium text-[#0B2545] pt-5 cursor-pointer">
            <input
              type="checkbox"
              {...form.register('eligibleForInvigilation')}
              className="accent-[#0B2545]"
            />
            <span>Eligible for Invigilation</span>
          </label>
        </EntityForm>
      )}

      {editingFaculty && (
        <EntityForm
          title={`Edit Faculty · ${editingFaculty.name}`}
          subtitle={`Employee Code: ${editingFaculty.employeeCode}`}
          onSubmit={editForm.handleSubmit(handleSaveEdit)}
          onCancel={() => setEditingFaculty(null)}
          submitLabel="Update Faculty"
        >
          <Input label="Employee Code" {...editForm.register('employeeCode')} />
          <Input label="Full Name" {...editForm.register('name')} />
          <Input label="Email" type="email" {...editForm.register('email')} />
          <Input label="Contact Phone" {...editForm.register('phone')} />
          <Select label="Department" {...editForm.register('departmentId')}>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.code} · {d.name}
              </option>
            ))}
          </Select>
          <Select label="Designation" {...editForm.register('designation')}>
            <option value="Professor">Professor</option>
            <option value="Associate Professor">Associate Professor</option>
            <option value="Assistant Professor">Assistant Professor</option>
          </Select>
          <Input
            label="Max Invigilation Duties"
            type="number"
            {...editForm.register('maxInvigilationDuties')}
          />
          <label className="flex items-center gap-2 text-xs font-medium text-[#0B2545] pt-5 cursor-pointer">
            <input
              type="checkbox"
              {...editForm.register('eligibleForInvigilation')}
              className="accent-[#0B2545]"
            />
            <span>Eligible for Invigilation</span>
          </label>
        </EntityForm>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-start">
        <div className="xl:col-span-2">
          <DataTable
            data={filteredFaculty}
            columns={columns}
            getRowId={(f) => f.id}
            pageSize={8}
            searchPlaceholder="Search faculty by name, ID, or code..."
            searchPredicate={(f, q) =>
              f.name.toLowerCase().includes(q) ||
              f.employeeCode.toLowerCase().includes(q) ||
              f.id.toLowerCase().includes(q)
            }
            toolbarExtra={
              <FilterPanel
                filters={[
                  {
                    id: 'fac-dept',
                    label: 'Filter faculty by department',
                    value: deptFilter,
                    onChange: setDeptFilter,
                    options: [
                      { label: 'All Departments', value: 'all' },
                      ...departments.map((d) => ({ label: d.code, value: d.id })),
                    ],
                  },
                  {
                    id: 'fac-elig',
                    label: 'Filter by eligibility',
                    value: eligFilter,
                    onChange: setEligFilter,
                    options: [
                      { label: 'All Eligibility', value: 'all' },
                      { label: 'Eligible Only', value: 'eligible' },
                      { label: 'Exempt Only', value: 'exempt' },
                    ],
                  },
                ]}
                onReset={() => {
                  setDeptFilter('all');
                  setEligFilter('all');
                }}
              />
            }
          />
        </div>

        {/* Visual Availability Calendar & Duty History */}
        {selectedFaculty && (
          <Panel
            title={`Availability Calendar · ${selectedFaculty.name}`}
            subtitle={`${selectedFaculty.employeeCode} · Click any exam date to cycle Available / Unavailable / On Leave`}
          >
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#64748B]">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#2E8B57]/20 border border-[#2E8B57]" />
                  Available
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#F28C28]/20 border border-[#F28C28]" />
                  Unavailable
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#C0392B]/20 border border-[#C0392B]" />
                  On Leave
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#0B2545]" />
                  Assigned Duty
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-2 gap-2">
                {examDates.map(({ date, dayLabel }) => {
                  const isUnavailable = (selectedFaculty.unavailableDates ?? []).includes(date);
                  const isLeave = (selectedFaculty.leaveDates ?? []).includes(date);
                  const dayDuties = selectedDutyHistory.filter((d) => d.slot?.date === date);
                  const hasDuty = dayDuties.length > 0;

                  const statusLabel = isLeave
                    ? 'On Leave'
                    : isUnavailable
                      ? 'Unavailable'
                      : 'Available';

                  return (
                    <button
                      key={date}
                      type="button"
                      onClick={() => cycleDateStatus(selectedFaculty, date)}
                      aria-label={`Toggle availability for ${date} (currently ${statusLabel})`}
                      className={`p-2.5 text-left rounded border text-xs transition-colors cursor-pointer ${
                        isLeave
                          ? 'bg-[#C0392B]/10 border-[#C0392B]/50 text-[#C0392B]'
                          : isUnavailable
                            ? 'bg-[#F28C28]/10 border-[#F28C28]/50 text-[#B45309]'
                            : hasDuty
                              ? 'bg-[#0B2545] border-[#0B2545] text-white'
                              : 'bg-[#2E8B57]/5 border-[#2E8B57]/30 text-[#0B2545] hover:bg-[#2E8B57]/10'
                      }`}
                    >
                      <div className="flex items-center justify-between font-mono text-[11px]">
                        <span>{date.slice(5)}</span>
                        <span>{dayLabel}</span>
                      </div>
                      <p className="font-semibold mt-1 text-[11px]">
                        {hasDuty && !isLeave && !isUnavailable
                          ? `${dayDuties.length} Duty (${dayDuties.map((d) => d.slot?.session).join('/')})`
                          : statusLabel}
                      </p>
                    </button>
                  );
                })}
              </div>

              <div className="pt-3 border-t border-[#E2E8F0] space-y-2">
                <p className="text-xs font-semibold text-[#0B2545]">
                  Assignment & Duty History ({selectedDutyHistory.length})
                </p>
                {selectedDutyHistory.length === 0 ? (
                  <p className="text-xs text-[#64748B]">No scheduled invigilation duties assigned yet.</p>
                ) : (
                  <ul className="max-h-52 overflow-y-auto divide-y divide-[#E2E8F0] border border-[#E2E8F0] rounded-md text-xs">
                    {selectedDutyHistory.map(({ assignment, slot, room }) => (
                      <li
                        key={assignment.id}
                        className="px-3 py-2 flex items-center justify-between gap-2"
                      >
                        <div>
                          <span className="font-mono font-semibold text-[#13315C]">
                            {slot?.date ?? assignment.slotId} {slot?.session ?? ''}
                          </span>
                          <span className="text-[#64748B] ml-2">
                            {room?.code ?? assignment.roomId}
                          </span>
                        </div>
                        <span className="text-[11px] font-medium text-[#0B2545]">
                          {assignment.role}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </Panel>
        )}
      </div>

      <ImportWizard
        isOpen={importOpen}
        onClose={() => setImportOpen(false)}
        defaultEntity="faculty"
      />
    </div>
  );
}

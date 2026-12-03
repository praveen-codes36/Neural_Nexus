import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { CalendarDays, Edit3, Plus } from 'lucide-react';
import { DataTable, type ColumnDef } from '../../components/data-display/DataTable';
import { ExportMenu } from '../../components/data-display/ExportMenu';
import { FilterPanel } from '../../components/data-display/FilterPanel';
import { EntityForm } from '../../components/forms/EntityForm';
import { Button } from '../../components/ui/Button';
import { Panel } from '../../components/ui/Card';
import { Input, Select } from '../../components/ui/Input';
import { apiClient } from '../../services/apiClient';
import { useExaminationStore } from '../../store/useExaminationStore';
import { useInstitutionalStore } from '../../store/useInstitutionalStore';
import { useResourceStore } from '../../store/useResourceStore';
import { useSchedulingStore } from '../../store/useSchedulingStore';
import { useUiStore } from '../../store/useUiStore';
import type { TeachingAssistant } from '../../types/domain';
import { serializeToCsv } from '../../utils/csvJsonIO';
import { downloadTextFile } from '../../utils/downloadFile';

const taSchema = z.object({
  rollCode: z.string().min(4).toUpperCase(),
  name: z.string().min(2),
  email: z.string().email(),
  departmentId: z.string().min(1),
  program: z.enum(['PhD', 'MTech']),
  maxDuties: z.coerce.number().min(1).max(20),
  eligible: z.boolean(),
});

type TaForm = z.infer<typeof taSchema>;

export function AssistantsPage() {
  const {
    teachingAssistants,
    rooms,
    addTeachingAssistant,
    updateTeachingAssistant,
    toggleTaAvailability,
  } = useResourceStore();
  const { departments } = useInstitutionalStore();
  const slots = useExaminationStore((s) => s.slots);
  const taAssignments = useSchedulingStore((s) => s.taAssignments);
  const pushToast = useUiStore((s) => s.pushToast);

  const [showAdd, setShowAdd] = useState(false);
  const [editingTa, setEditingTa] = useState<TeachingAssistant | null>(null);
  const [selectedTaId, setSelectedTaId] = useState<string>(teachingAssistants[0]?.id ?? '');
  const [deptFilter, setDeptFilter] = useState('all');
  const [availFilter, setAvailFilter] = useState('all');

  const deptMap = useMemo(() => new Map(departments.map((d) => [d.id, d])), [departments]);
  const slotMap = useMemo(() => new Map(slots.map((sl) => [sl.id, sl])), [slots]);
  const roomMap = useMemo(() => new Map(rooms.map((r) => [r.id, r])), [rooms]);

  const examDates = useMemo(() => {
    const map = new Map<string, string>();
    for (const sl of slots) {
      if (!map.has(sl.date)) map.set(sl.date, `Day ${sl.dayIndex}`);
    }
    return Array.from(map.entries()).map(([date, dayLabel]) => ({ date, dayLabel }));
  }, [slots]);

  const dutyCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const ta of taAssignments) {
      m.set(ta.taId, (m.get(ta.taId) ?? 0) + 1);
    }
    return m;
  }, [taAssignments]);

  const filteredTas = useMemo(() => {
    return teachingAssistants.filter((t) => {
      if (deptFilter !== 'all' && t.departmentId !== deptFilter) return false;
      if (availFilter === 'available' && !t.available) return false;
      if (availFilter === 'unavailable' && t.available) return false;
      return true;
    });
  }, [teachingAssistants, deptFilter, availFilter]);

  const selectedTa = useMemo(
    () => teachingAssistants.find((t) => t.id === selectedTaId) ?? teachingAssistants[0] ?? null,
    [teachingAssistants, selectedTaId]
  );

  const selectedDutyHistory = useMemo(() => {
    if (!selectedTa) return [];
    return taAssignments
      .filter((ta) => ta.taId === selectedTa.id)
      .map((ta) => ({
        assignment: ta,
        slot: slotMap.get(ta.slotId),
        room: roomMap.get(ta.roomId),
      }))
      .sort((a, b) => (a.slot?.date ?? '').localeCompare(b.slot?.date ?? ''));
  }, [selectedTa, taAssignments, slotMap, roomMap]);

  const form = useForm<TaForm>({
    resolver: zodResolver(taSchema) as never,
    defaultValues: {
      rollCode: '',
      name: '',
      email: '',
      departmentId: departments[0]?.id ?? 'dept-cse',
      program: 'PhD',
      maxDuties: 8,
      eligible: true,
    },
  });

  const editForm = useForm<TaForm>({
    resolver: zodResolver(taSchema) as never,
    defaultValues: {
      rollCode: '',
      name: '',
      email: '',
      departmentId: departments[0]?.id ?? 'dept-cse',
      program: 'PhD',
      maxDuties: 8,
      eligible: true,
    },
  });

  const handleCreate = (data: TaForm) => {
    const newTa: TeachingAssistant = {
      id: `ta-${Date.now()}`,
      rollCode: data.rollCode.toUpperCase(),
      name: data.name,
      email: data.email,
      departmentId: data.departmentId,
      program: data.program,
      maxDuties: data.maxDuties,
      eligible: data.eligible,
      available: true,
      unavailableDates: [],
    };
    addTeachingAssistant(newTa);
    setSelectedTaId(newTa.id);
    form.reset();
    setShowAdd(false);
    pushToast({ title: `Added Teaching Assistant ${data.name}`, variant: 'success' });
  };

  const handleSaveEdit = async (data: TaForm) => {
    if (!editingTa) return;
    await apiClient.updateTeachingAssistant(editingTa.id, data);
    updateTeachingAssistant(editingTa.id, data);
    setEditingTa(null);
    pushToast({ title: `Updated ${data.name}`, variant: 'success' });
  };

  const toggleDateUnavailability = async (ta: TeachingAssistant, date: string) => {
    const current = new Set(ta.unavailableDates ?? []);
    if (current.has(date)) current.delete(date);
    else current.add(date);
    const patch = { unavailableDates: Array.from(current) };
    await apiClient.updateTeachingAssistant(ta.id, patch);
    updateTeachingAssistant(ta.id, patch);
  };

  const columns: ColumnDef<TeachingAssistant>[] = [
    {
      key: 'code',
      header: 'TA ID / Code',
      sortable: true,
      sortValue: (t) => t.rollCode,
      render: (t) => (
        <div>
          <span className="font-mono text-xs font-semibold text-[#13315C]">{t.rollCode}</span>
          <p className="text-[11px] font-mono text-[#64748B]">{t.id}</p>
        </div>
      ),
    },
    {
      key: 'name',
      header: 'Scholar Name',
      sortable: true,
      sortValue: (t) => t.name,
      render: (t) => (
        <div>
          <p className="font-medium text-[#0B2545]">{t.name}</p>
          <p className="text-xs text-[#64748B]">
            {t.program} · {t.email}
          </p>
        </div>
      ),
    },
    {
      key: 'dept',
      header: 'Dept',
      render: (t) => <span className="font-mono text-xs">{deptMap.get(t.departmentId)?.code}</span>,
    },
    {
      key: 'eligible',
      header: 'Eligibility',
      render: (t) => (
        <button
          type="button"
          onClick={() => updateTeachingAssistant(t.id, { eligible: !(t.eligible ?? true) })}
          className={`text-xs font-medium cursor-pointer ${
            (t.eligible ?? true) ? 'text-[#2E8B57]' : 'text-[#64748B]'
          }`}
        >
          {(t.eligible ?? true) ? 'Eligible' : 'Exempt'}
        </button>
      ),
    },
    {
      key: 'duties',
      header: 'Workload',
      align: 'right',
      render: (t) => {
        const assigned = dutyCounts.get(t.id) ?? 0;
        const pct = Math.min(100, Math.round((assigned / Math.max(1, t.maxDuties)) * 100));
        return (
          <div className="inline-flex flex-col items-end gap-1">
            <span className="font-mono text-xs tabular-nums">
              {assigned} / {t.maxDuties}
            </span>
            <div className="w-16 h-1.5 bg-slate-200 rounded-full overflow-hidden">
              <div
                className={`h-full ${pct >= 90 ? 'bg-[#F28C28]' : 'bg-[#13315C]'}`}
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        );
      },
    },
    {
      key: 'status',
      header: 'Actions',
      align: 'right',
      render: (t) => (
        <div className="inline-flex items-center justify-end gap-1.5">
          <button
            type="button"
            onClick={() => toggleTaAvailability(t.id)}
            className={`px-2 py-1 text-xs font-medium rounded border cursor-pointer ${
              t.available
                ? 'bg-[#2E8B57]/10 text-[#2E8B57] border-[#2E8B57]/30'
                : 'bg-slate-100 text-[#64748B] border-[#E2E8F0]'
            }`}
          >
            {t.available ? 'Available' : 'Unavailable'}
          </button>
          <button
            type="button"
            onClick={() => setSelectedTaId(t.id)}
            aria-label={`Inspect workload and calendar for ${t.name}`}
            className={`p-1.5 rounded cursor-pointer ${
              selectedTa?.id === t.id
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
                rollCode: t.rollCode,
                name: t.name,
                email: t.email,
                departmentId: t.departmentId,
                program: t.program,
                maxDuties: t.maxDuties,
                eligible: t.eligible ?? true,
              });
              setEditingTa(t);
              setShowAdd(false);
            }}
            aria-label={`Edit ${t.name}`}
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
            Teaching Assistants ({teachingAssistants.length})
          </h1>
          <p className="text-xs text-[#64748B] mt-1">
            Manage PhD/MTech scholar availability, maximum workload limits, eligibility, and duty histories.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <ExportMenu
            onExportCsv={() =>
              downloadTextFile(
                'examsync-teaching-assistants.csv',
                serializeToCsv(filteredTas, [
                  'id',
                  'rollCode',
                  'name',
                  'email',
                  'departmentId',
                  'program',
                  'maxDuties',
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
              setEditingTa(null);
              setShowAdd((v) => !v);
            }}
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Add Teaching Assistant</span>
          </Button>
        </div>
      </div>

      {showAdd && (
        <EntityForm
          title="Register Teaching Assistant"
          onSubmit={form.handleSubmit(handleCreate)}
          onCancel={() => setShowAdd(false)}
          submitLabel="Save TA"
        >
          <Input
            label="TA Code"
            placeholder="TA-CSE-99"
            {...form.register('rollCode')}
            error={form.formState.errors.rollCode?.message}
          />
          <Input
            label="Name"
            placeholder="Siddharth Rao"
            {...form.register('name')}
            error={form.formState.errors.name?.message}
          />
          <Input
            label="Email"
            type="email"
            placeholder="ta.rao@sample.edu.in"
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
          <Select label="Program" {...form.register('program')}>
            <option value="PhD">PhD</option>
            <option value="MTech">MTech</option>
          </Select>
          <Input label="Max Workload Duties" type="number" {...form.register('maxDuties')} />
          <label className="flex items-center gap-2 text-xs font-medium text-[#0B2545] pt-5 cursor-pointer">
            <input type="checkbox" {...form.register('eligible')} className="accent-[#0B2545]" />
            <span>Eligible for Hall & Escort Duty</span>
          </label>
        </EntityForm>
      )}

      {editingTa && (
        <EntityForm
          title={`Edit TA · ${editingTa.name}`}
          subtitle={`TA Code: ${editingTa.rollCode}`}
          onSubmit={editForm.handleSubmit(handleSaveEdit)}
          onCancel={() => setEditingTa(null)}
          submitLabel="Update TA"
        >
          <Input label="TA Code" {...editForm.register('rollCode')} />
          <Input label="Name" {...editForm.register('name')} />
          <Input label="Email" type="email" {...editForm.register('email')} />
          <Select label="Department" {...editForm.register('departmentId')}>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.code} · {d.name}
              </option>
            ))}
          </Select>
          <Select label="Program" {...editForm.register('program')}>
            <option value="PhD">PhD</option>
            <option value="MTech">MTech</option>
          </Select>
          <Input label="Max Workload Duties" type="number" {...editForm.register('maxDuties')} />
          <label className="flex items-center gap-2 text-xs font-medium text-[#0B2545] pt-5 cursor-pointer">
            <input type="checkbox" {...editForm.register('eligible')} className="accent-[#0B2545]" />
            <span>Eligible for Hall & Escort Duty</span>
          </label>
        </EntityForm>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-start">
        <div className="xl:col-span-2">
          <DataTable
            data={filteredTas}
            columns={columns}
            getRowId={(t) => t.id}
            pageSize={8}
            searchPlaceholder="Search teaching assistants..."
            searchPredicate={(t, q) =>
              t.name.toLowerCase().includes(q) ||
              t.rollCode.toLowerCase().includes(q) ||
              t.id.toLowerCase().includes(q)
            }
            toolbarExtra={
              <FilterPanel
                filters={[
                  {
                    id: 'ta-dept',
                    label: 'Filter TAs by department',
                    value: deptFilter,
                    onChange: setDeptFilter,
                    options: [
                      { label: 'All Departments', value: 'all' },
                      ...departments.map((d) => ({ label: d.code, value: d.id })),
                    ],
                  },
                  {
                    id: 'ta-avail',
                    label: 'Filter TAs by availability',
                    value: availFilter,
                    onChange: setAvailFilter,
                    options: [
                      { label: 'All Availability', value: 'all' },
                      { label: 'Available', value: 'available' },
                      { label: 'Unavailable', value: 'unavailable' },
                    ],
                  },
                ]}
                onReset={() => {
                  setDeptFilter('all');
                  setAvailFilter('all');
                }}
              />
            }
          />
        </div>

        {selectedTa && (
          <Panel
            title={`Availability & Duties · ${selectedTa.name}`}
            subtitle={`${selectedTa.rollCode} · Workload Cap ${selectedTa.maxDuties} duties`}
          >
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-2 gap-2">
                {examDates.map(({ date, dayLabel }) => {
                  const isUnavailable = (selectedTa.unavailableDates ?? []).includes(date);
                  const dayDuties = selectedDutyHistory.filter((d) => d.slot?.date === date);
                  return (
                    <button
                      key={date}
                      type="button"
                      onClick={() => toggleDateUnavailability(selectedTa, date)}
                      className={`p-2 text-left rounded border text-xs cursor-pointer ${
                        isUnavailable
                          ? 'bg-[#F28C28]/10 border-[#F28C28]/50 text-[#B45309]'
                          : dayDuties.length > 0
                            ? 'bg-[#0B2545] border-[#0B2545] text-white'
                            : 'bg-[#2E8B57]/5 border-[#2E8B57]/30 text-[#0B2545]'
                      }`}
                    >
                      <div className="flex justify-between font-mono text-[11px]">
                        <span>{date.slice(5)}</span>
                        <span>{dayLabel}</span>
                      </div>
                      <p className="font-semibold mt-0.5 text-[11px]">
                        {isUnavailable
                          ? 'Unavailable'
                          : dayDuties.length > 0
                            ? `${dayDuties.length} Duty`
                            : 'Available'}
                      </p>
                    </button>
                  );
                })}
              </div>

              <div className="pt-3 border-t border-[#E2E8F0] space-y-2">
                <p className="text-xs font-semibold text-[#0B2545]">
                  Duty History ({selectedDutyHistory.length})
                </p>
                {selectedDutyHistory.length === 0 ? (
                  <p className="text-xs text-[#64748B]">No hall support duties assigned yet.</p>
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
    </div>
  );
}

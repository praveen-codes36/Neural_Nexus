import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Panel } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input, Select } from '../../components/ui/Input';
import { useInstitutionalStore } from '../../store/useInstitutionalStore';
import { useUiStore } from '../../store/useUiStore';

const institutionSchema = z.object({
  name: z.string().min(4, 'Institution name is required'),
  shortName: z.string().min(2),
  code: z.string().min(3),
  type: z.enum(['NIT', 'IIT', 'Central University', 'State University']),
  city: z.string().min(2),
  state: z.string().min(2),
  academicSession: z.string().min(4),
  examinationCycle: z.string().min(4),
  controllerOfExaminations: z.string().min(3),
  contactEmail: z.string().email(),
});

type InstitutionForm = z.infer<typeof institutionSchema>;

const deptSchema = z.object({
  code: z.string().min(2).max(6).toUpperCase(),
  name: z.string().min(4),
  buildingBlock: z.string().min(3),
  headOfDepartment: z.string().min(3),
});

type DeptForm = z.infer<typeof deptSchema>;

export function InstitutionPage() {
  const { institution, departments, semesters, updateInstitution, addDepartment, toggleSemesterActive } =
    useInstitutionalStore();
  const pushToast = useUiStore((s) => s.pushToast);

  const instForm = useForm<InstitutionForm>({
    resolver: zodResolver(institutionSchema),
    defaultValues: {
      name: institution.name,
      shortName: institution.shortName,
      code: institution.code,
      type: institution.type,
      city: institution.city,
      state: institution.state,
      academicSession: institution.academicSession,
      examinationCycle: institution.examinationCycle,
      controllerOfExaminations: institution.controllerOfExaminations,
      contactEmail: institution.contactEmail,
    },
  });

  const deptForm = useForm<DeptForm>({
    resolver: zodResolver(deptSchema),
    defaultValues: { code: '', name: '', buildingBlock: '', headOfDepartment: '' },
  });

  const onSaveInstitution = (data: InstitutionForm) => {
    updateInstitution(data);
    pushToast({
      title: 'Institution profile updated',
      description: `${data.shortName} · ${data.academicSession}`,
      variant: 'success',
    });
  };

  const onAddDepartment = (data: DeptForm) => {
    if (departments.some((d) => d.code.toLowerCase() === data.code.toLowerCase())) {
      pushToast({
        title: 'Duplicate department code',
        description: `Department ${data.code} already exists.`,
        variant: 'error',
      });
      return;
    }
    addDepartment({
      id: `dept-${data.code.toLowerCase()}`,
      code: data.code.toUpperCase(),
      name: data.name,
      buildingBlock: data.buildingBlock,
      headOfDepartment: data.headOfDepartment,
      studentCount: 0,
    });
    deptForm.reset();
    pushToast({ title: `Added department ${data.code}`, variant: 'success' });
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-display font-bold text-[#0B2545]">
          Institution Profile & Academic Structure
        </h1>
        <p className="text-xs text-[#64748B] mt-1">
          Configure university identity, examination cycle metadata, departments, and active semesters.
        </p>
      </div>

      <Panel title="Institutional Metadata" subtitle="Displayed across official timetables and student hall tickets">
        <form onSubmit={instForm.handleSubmit(onSaveInstitution)} className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Input label="Full Institution Name" {...instForm.register('name')} error={instForm.formState.errors.name?.message} />
          <Input label="Short Name" {...instForm.register('shortName')} error={instForm.formState.errors.shortName?.message} />
          <Input label="Institution Code" {...instForm.register('code')} error={instForm.formState.errors.code?.message} />
          <Select label="Institution Category" {...instForm.register('type')}>
            <option value="NIT">NIT</option>
            <option value="IIT">IIT</option>
            <option value="Central University">Central University</option>
            <option value="State University">State University</option>
          </Select>
          <Input label="City" {...instForm.register('city')} error={instForm.formState.errors.city?.message} />
          <Input label="State" {...instForm.register('state')} error={instForm.formState.errors.state?.message} />
          <Input label="Academic Session" {...instForm.register('academicSession')} error={instForm.formState.errors.academicSession?.message} />
          <Input label="Examination Cycle" {...instForm.register('examinationCycle')} error={instForm.formState.errors.examinationCycle?.message} />
          <Input label="Controller of Examinations" {...instForm.register('controllerOfExaminations')} error={instForm.formState.errors.controllerOfExaminations?.message} />
          <Input label="Official Contact Email" type="email" {...instForm.register('contactEmail')} error={instForm.formState.errors.contactEmail?.message} />
          <div className="md:col-span-2 flex justify-end pt-2">
            <Button type="submit" variant="primary">Save Institution Profile</Button>
          </div>
        </form>
      </Panel>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Panel title={`Departments (${departments.length})`} className="lg:col-span-2" noPadding>
          <div className="divide-y divide-[#E2E8F0]">
            {departments.map((d) => (
              <div key={d.id} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-2 text-sm">
                <div>
                  <span className="font-mono font-bold text-[#13315C] mr-2">{d.code}</span>
                  <span className="font-semibold text-[#0B2545]">{d.name}</span>
                  <p className="text-xs text-[#64748B] mt-0.5">
                    {d.buildingBlock} · HoD: {d.headOfDepartment}
                  </p>
                </div>
                <span className="text-xs font-mono text-[#64748B] tabular-nums">
                  {d.studentCount ?? 0} students
                </span>
              </div>
            ))}
          </div>
        </Panel>

        <div className="space-y-6">
          <Panel title="Add Department">
            <form onSubmit={deptForm.handleSubmit(onAddDepartment)} className="space-y-3">
              <Input label="Code (e.g. AI)" {...deptForm.register('code')} error={deptForm.formState.errors.code?.message} />
              <Input label="Department Name" {...deptForm.register('name')} error={deptForm.formState.errors.name?.message} />
              <Input label="Building Block" {...deptForm.register('buildingBlock')} error={deptForm.formState.errors.buildingBlock?.message} />
              <Input label="Head of Department" {...deptForm.register('headOfDepartment')} error={deptForm.formState.errors.headOfDepartment?.message} />
              <Button type="submit" variant="outline" className="w-full">Add Department</Button>
            </form>
          </Panel>

          <Panel title={`Semesters (${semesters.length})`} noPadding>
            <div className="divide-y divide-[#E2E8F0]">
              {semesters.map((sem) => (
                <div key={sem.id} className="px-4 py-3 flex items-center justify-between text-xs">
                  <div>
                    <p className="font-semibold text-[#0B2545]">{sem.name}</p>
                    <p className="text-[#64748B] font-mono">{sem.code}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => toggleSemesterActive(sem.id)}
                    className={`px-2.5 py-1 rounded border text-xs font-medium cursor-pointer ${
                      sem.isActive
                        ? 'bg-[#2E8B57]/10 text-[#2E8B57] border-[#2E8B57]/30'
                        : 'bg-slate-100 text-[#64748B] border-[#E2E8F0]'
                    }`}
                  >
                    {sem.isActive ? 'Active' : 'Inactive'}
                  </button>
                </div>
              ))}
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}

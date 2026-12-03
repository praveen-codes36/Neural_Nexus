import { AlertCircle, Plus, Trash2, Eraser } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Panel } from '../../components/ui/Card';
import type { Faculty, FacultyDesignationQuota, Policy } from '../../types/domain';

interface FacultyQuotasSectionProps {
  policy: Policy;
  faculty: Faculty[];
  onChange: (next: Policy) => void;
}

export function FacultyQuotasSection({
  policy,
  faculty,
  onChange,
}: FacultyQuotasSectionProps) {
  const updateQuotaRow = (id: string, patch: Partial<FacultyDesignationQuota>) => {
    onChange({
      ...policy,
      facultyQuotas: policy.facultyQuotas.map((row) =>
        row.id === id ? { ...row, ...patch } : row
      ),
    });
  };

  const handleAddDesignation = () => {
    const newRow: FacultyDesignationQuota = {
      id: `fq-${Date.now()}`,
      designation: 'Visiting / Ad-Hoc Faculty',
      regularDutyQuota: null,
      reserveDutyQuota: null,
      eligible: false,
      active: false,
      defaultOrigin: 'Institutional Policy Entry — Unverified until Senate Approval',
    };
    onChange({
      ...policy,
      facultyQuotas: [...policy.facultyQuotas, newRow],
    });
  };

  const handleClearSeedValues = () => {
    onChange({
      ...policy,
      facultyQuotas: policy.facultyQuotas.map((row) => ({
        ...row,
        regularDutyQuota: null,
        reserveDutyQuota: null,
        defaultOrigin: 'Cleared — Enter institution-verified quota values before publishing',
      })),
    });
  };

  const countFacultyForDesignation = (designation: string) =>
    faculty.filter(
      (f) => f.designation.trim().toLowerCase() === designation.trim().toLowerCase()
    ).length;

  return (
    <div className="space-y-6">
      <div className="border border-[#F28C28]/50 bg-amber-50/70 rounded-lg p-4 flex items-start gap-3">
        <AlertCircle className="w-4 h-4 text-[#B45309] mt-0.5 shrink-0" aria-hidden="true" />
        <div className="text-xs text-[#0B2545] leading-relaxed">
          <p className="font-semibold">
            Institution-Specific Faculty Quotas — No Universal Rule Assumption
          </p>
          <p className="text-[#64748B] mt-0.5">
            Pre-populated rows come strictly from the campus development seed ({policy.sourceAttribution}). Active eligible designations require explicitly verified regular and reserve duty quotas before publication.
          </p>
        </div>
      </div>

      <Panel
        title="Designation-Based Invigilation Quota Matrix"
        subtitle="Configure regular and reserve duty ceilings, eligibility, and active enforcement status per academic rank"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={handleClearSeedValues}>
              <Eraser className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Clear Quotas to Unverified</span>
            </Button>
            <Button type="button" variant="primary" size="sm" onClick={handleAddDesignation}>
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Add Designation</span>
            </Button>
          </div>
        }
        noPadding
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#F4F6F9] text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">
                <th className="py-3 px-4">Designation</th>
                <th className="py-3 px-4">Registry Count</th>
                <th className="py-3 px-4">Regular Duty Quota</th>
                <th className="py-3 px-4">Reserve Duty Quota</th>
                <th className="py-3 px-4">Eligibility</th>
                <th className="py-3 px-4">Active Status</th>
                <th className="py-3 px-4">Origin / Traceability</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0] text-xs">
              {policy.facultyQuotas.map((row) => {
                const count = countFacultyForDesignation(row.designation);
                const missingRequired =
                  row.active &&
                  row.eligible &&
                  (row.regularDutyQuota === null || row.reserveDutyQuota === null);

                return (
                  <tr
                    key={row.id}
                    className={missingRequired ? 'bg-red-50/40' : 'bg-white hover:bg-[#F8FAFC]'}
                  >
                    <td className="py-3 px-4 min-w-[180px]">
                      <input
                        type="text"
                        aria-label={`Designation name for ${row.id}`}
                        value={row.designation}
                        onChange={(e) =>
                          updateQuotaRow(row.id, { designation: e.target.value })
                        }
                        className="w-full px-2.5 py-1.5 text-xs font-semibold text-[#0B2545] bg-white border border-[#E2E8F0] rounded focus:outline-none focus:border-[#13315C]"
                      />
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-[#64748B]">
                      {count} faculty
                    </td>
                    <td className="py-3 px-4 w-36">
                      <input
                        type="number"
                        min={0}
                        max={30}
                        placeholder="Unverified"
                        aria-label={`Regular duty quota for ${row.designation}`}
                        value={row.regularDutyQuota ?? ''}
                        onChange={(e) =>
                          updateQuotaRow(row.id, {
                            regularDutyQuota:
                              e.target.value === '' ? null : Math.max(0, Number(e.target.value)),
                            defaultOrigin: 'Modified by Examination Coordinator',
                          })
                        }
                        className={`w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border rounded focus:outline-none ${
                          row.active && row.eligible && row.regularDutyQuota === null
                            ? 'border-[#C0392B]'
                            : 'border-[#E2E8F0] focus:border-[#13315C]'
                        }`}
                      />
                    </td>
                    <td className="py-3 px-4 w-36">
                      <input
                        type="number"
                        min={0}
                        max={20}
                        placeholder="Unverified"
                        aria-label={`Reserve duty quota for ${row.designation}`}
                        value={row.reserveDutyQuota ?? ''}
                        onChange={(e) =>
                          updateQuotaRow(row.id, {
                            reserveDutyQuota:
                              e.target.value === '' ? null : Math.max(0, Number(e.target.value)),
                            defaultOrigin: 'Modified by Examination Coordinator',
                          })
                        }
                        className={`w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border rounded focus:outline-none ${
                          row.active && row.eligible && row.reserveDutyQuota === null
                            ? 'border-[#C0392B]'
                            : 'border-[#E2E8F0] focus:border-[#13315C]'
                        }`}
                      />
                    </td>
                    <td className="py-3 px-4">
                      <label className="inline-flex items-center gap-2 cursor-pointer text-[#0B2545]">
                        <input
                          type="checkbox"
                          checked={row.eligible}
                          onChange={(e) =>
                            updateQuotaRow(row.id, { eligible: e.target.checked })
                          }
                          className="accent-[#0B2545]"
                        />
                        <span>{row.eligible ? 'Eligible' : 'Exempt'}</span>
                      </label>
                    </td>
                    <td className="py-3 px-4">
                      <label className="inline-flex items-center gap-2 cursor-pointer text-[#0B2545]">
                        <input
                          type="checkbox"
                          checked={row.active}
                          onChange={(e) =>
                            updateQuotaRow(row.id, { active: e.target.checked })
                          }
                          className="accent-[#0B2545]"
                        />
                        <span
                          className={
                            row.active
                              ? 'font-semibold text-[#2E8B57]'
                              : 'text-[#64748B]'
                          }
                        >
                          {row.active ? 'Active' : 'Inactive'}
                        </span>
                      </label>
                    </td>
                    <td className="py-3 px-4 text-[11px] text-[#64748B] max-w-[240px]">
                      {row.defaultOrigin}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        aria-label={`Delete quota row ${row.designation}`}
                        onClick={() =>
                          onChange({
                            ...policy,
                            facultyQuotas: policy.facultyQuotas.filter((q) => q.id !== row.id),
                          })
                        }
                        className="text-[#C0392B] hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Remove</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}

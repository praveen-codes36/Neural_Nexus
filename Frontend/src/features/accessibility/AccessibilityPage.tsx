import { useMemo, useState } from 'react';
import {
  Accessibility,
  AlertTriangle,
  Building2,
  CheckCircle2,
  HeartPulse,
  ShieldCheck,
} from 'lucide-react';
import { DataTable, type ColumnDef } from '../../components/data-display/DataTable';
import { Panel } from '../../components/ui/Card';
import { useAuthStore } from '../../store/useAuthStore';
import { useExaminationStore } from '../../store/useExaminationStore';
import { useInstitutionalStore } from '../../store/useInstitutionalStore';
import { useResourceStore } from '../../store/useResourceStore';
import { useSchedulingStore } from '../../store/useSchedulingStore';
import { useUiStore } from '../../store/useUiStore';
import type { AccessibilityRequirement } from '../../types/domain';
import {
  buildAccessibilityOverview,
  buildAccessibleRoomRoute,
  type AccessibleCandidateRecord,
} from '../../utils/accessibilityLogic';
import { AccessibleBuildingRouteSvg } from './AccessibleBuildingRouteSvg';

export function AccessibilityPage() {
  const user = useAuthStore((s) => s.user);
  const isViewer = user?.role === 'viewer';
  const canEdit = user?.role === 'admin' || user?.role === 'coordinator';
  const reduceMotion = useUiStore((s) => s.reduceMotion);
  const pushToast = useUiStore((s) => s.pushToast);

  const students = useResourceStore((s) => s.students);
  const rooms = useResourceStore((s) => s.rooms);
  const seats = useResourceStore((s) => s.seats);
  const faculty = useResourceStore((s) => s.faculty);
  const teachingAssistants = useResourceStore((s) => s.teachingAssistants);
  const updateStudent = useResourceStore((s) => s.updateStudent);
  const departments = useInstitutionalStore((s) => s.departments);
  const slots = useExaminationStore((s) => s.slots);
  const policy = useExaminationStore((s) => s.policy);
  const seatAllocations = useSchedulingStore((s) => s.seatAllocations);
  const roomAllocations = useSchedulingStore((s) => s.roomAllocations);
  const facultyAssignments = useSchedulingStore((s) => s.facultyAssignments);
  const taAssignments = useSchedulingStore((s) => s.taAssignments);

  const activeSlots = useMemo(() => {
    const ids = new Set(roomAllocations.map((ra) => ra.slotId));
    const filtered = slots.filter((sl) => ids.has(sl.id));
    return filtered.length > 0 ? filtered : slots;
  }, [slots, roomAllocations]);

  const [selectedSlotId, setSelectedSlotId] = useState<string>(
    activeSlots[0]?.id ?? slots[0]?.id ?? ''
  );

  const overview = useMemo(
    () =>
      buildAccessibilityOverview({
        students,
        departments,
        rooms,
        seats,
        seatAllocations,
        facultyAssignments,
        taAssignments,
        faculty,
        teachingAssistants,
        slots,
        policy,
        slotId: selectedSlotId,
      }),
    [
      students,
      departments,
      rooms,
      seats,
      seatAllocations,
      facultyAssignments,
      taAssignments,
      faculty,
      teachingAssistants,
      slots,
      policy,
      selectedSlotId,
    ]
  );

  const accessibleAndSickRooms = useMemo(
    () =>
      overview.roomAllocSummaries.filter(
        (r) => r.room.accessible || r.room.isSickRoom
      ),
    [overview.roomAllocSummaries]
  );

  const [selectedRoomId, setSelectedRoomId] = useState<string>(
    accessibleAndSickRooms[0]?.room.id ?? rooms[0]?.id ?? ''
  );

  const activeRouteRoom = useMemo(
    () => rooms.find((r) => r.id === selectedRoomId) ?? accessibleAndSickRooms[0]?.room ?? rooms[0],
    [rooms, selectedRoomId, accessibleAndSickRooms]
  );

  const route = useMemo(
    () => (activeRouteRoom ? buildAccessibleRoomRoute(activeRouteRoom) : null),
    [activeRouteRoom]
  );

  const maskName = (name: string, index: number) =>
    isViewer ? `Candidate #${index + 1} (Redacted)` : name;
  const maskRoll = (roll: string) =>
    isViewer ? `${roll.slice(0, 4)}••••` : roll;

  const candidateColumns: ColumnDef<AccessibleCandidateRecord>[] = [
    {
      key: 'roll',
      header: 'Candidate ID',
      sortable: true,
      sortValue: (r) => r.student.rollNumber,
      render: (r) => (
        <span className="font-mono text-xs font-semibold text-[#13315C]">
          {maskRoll(r.student.rollNumber)}
        </span>
      ),
    },
    {
      key: 'name',
      header: 'Candidate',
      render: (r) => {
        const idx = overview.candidateRecords.findIndex(
          (c) => c.student.id === r.student.id
        );
        return (
          <div>
            <p className="font-medium text-xs text-[#0B2545]">
              {maskName(r.student.name, Math.max(0, idx))}
            </p>
            <p className="text-[11px] text-[#64748B]">{r.deptCode}</p>
          </div>
        );
      },
    },
    {
      key: 'accommodation',
      header: 'Accommodation Requirement',
      render: (r) =>
        canEdit ? (
          <select
            aria-label={`Accommodation for ${r.student.rollNumber}`}
            value={r.student.accessibilityNeed}
            onChange={(e) => {
              const next = e.target.value as AccessibilityRequirement;
              updateStudent(r.student.id, { accessibilityNeed: next });
              pushToast({
                title: 'Accommodation Updated',
                description: `${r.student.rollNumber} updated to ${next}.`,
                variant: 'success',
              });
            }}
            className="px-2 py-1 text-xs bg-white border border-[#E2E8F0] rounded text-[#0B2545]"
          >
            <option value="wheelchair-ground-floor">wheelchair-ground-floor</option>
            <option value="extra-time-30m">extra-time-30m</option>
            <option value="scribe-required">scribe-required</option>
            <option value="large-print">large-print</option>
            <option value="medical-isolation">medical-isolation</option>
            <option value="none">none (clear)</option>
          </select>
        ) : (
          <span className="font-mono text-xs text-[#0B2545]">
            {r.student.accessibilityNeed}
          </span>
        ),
    },
    {
      key: 'rooms',
      header: 'Assigned Rooms & Seats',
      render: (r) => (
        <span className="font-mono text-[11px] text-[#0B2545]">
          {r.assignedRooms.length > 0
            ? r.assignedRooms
                .map((ar) => `${ar.roomCode} (${ar.seatLabel} · F${ar.floor})`)
                .join(' · ')
            : 'No seat assigned'}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Placement Verification',
      render: (r) => (
        <span
          className={`inline-flex items-center gap-1 text-xs font-semibold ${
            r.policyCompliant ? 'text-[#2E8B57]' : 'text-[#C0392B]'
          }`}
        >
          {r.policyCompliant ? (
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          )}
          <span>{r.policyCompliant ? 'Verified' : r.complianceReason}</span>
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header & Slot Selector */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <Accessibility
            className="w-6 h-6 text-teal-700 mt-1 shrink-0"
            aria-hidden="true"
          />
          <div>
            <h1 className="text-2xl font-display font-bold text-[#0B2545]">
              Accessibility & Examination Support Centre
            </h1>
            <p className="text-xs text-[#64748B] mt-1">
              Authorized oversight of accessible examination halls, step-free building routing, sick-room readiness, and invigilation support escorts.
            </p>
          </div>
        </div>

        <select
          aria-label="Filter accessibility arrangements by slot"
          value={selectedSlotId}
          onChange={(e) => setSelectedSlotId(e.target.value)}
          className="px-3 py-2 text-xs bg-white border border-[#E2E8F0] rounded-md text-[#0B2545]"
        >
          {activeSlots.map((sl) => (
            <option key={sl.id} value={sl.id}>
              {sl.label}
            </option>
          ))}
        </select>
      </div>

      {/* Role-Aware Privacy Banner for Viewer */}
      {isViewer && (
        <div
          role="status"
          className="bg-blue-50 border border-blue-200 rounded-lg px-4 py-3 flex items-center gap-2.5 text-xs text-[#1E3A8A]"
        >
          <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>
            Viewer role privacy protection active: candidate names and full roll numbers are masked while hall capacity, accessibility counts, and route verification remain visible.
          </span>
        </div>
      )}

      {/* Overview KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-3.5 tabular-nums">
          <p className="text-[11px] font-medium text-[#64748B]">
            Accommodation Candidates
          </p>
          <p className="text-xl font-bold font-mono text-[#0B2545] mt-1">
            {overview.totalCandidatesRequiringAccommodations}
          </p>
        </div>
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-3.5 tabular-nums">
          <p className="text-[11px] font-medium text-[#64748B]">Accessible Halls</p>
          <p className="text-xl font-bold font-mono text-teal-700 mt-1">
            {overview.accessibleRoomsCount}
          </p>
        </div>
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-3.5 tabular-nums">
          <p className="text-[11px] font-medium text-[#64748B]">
            Ground-Floor Capacity
          </p>
          <p className="text-xl font-bold font-mono text-[#0B2545] mt-1">
            {overview.groundFloorCapacity} seats
          </p>
        </div>
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-3.5 tabular-nums">
          <p className="text-[11px] font-medium text-[#64748B]">
            Accessible Seats (Slot)
          </p>
          <p className="text-xl font-bold font-mono text-[#13315C] mt-1">
            {overview.assignedAccessibleSeatsCount}
          </p>
        </div>
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-3.5">
          <p className="text-[11px] font-medium text-[#64748B]">Sick-Room Readiness</p>
          <p
            className={`text-sm font-semibold mt-1.5 inline-flex items-center gap-1.5 ${
              overview.sickRoomAvailable ? 'text-[#2E8B57]' : 'text-[#C0392B]'
            }`}
          >
            <HeartPulse className="w-4 h-4" aria-hidden="true" />
            <span>
              {overview.sickRoomAvailable
                ? `${overview.sickRoomsCount} Room Ready`
                : 'Unavailable'}
            </span>
          </p>
        </div>
      </div>

      {/* Accessible Room Allocation Cards */}
      <Panel
        title="Accessible & Medical Room Allocations"
        subtitle={`Policy setting: Ground-floor priority for accessibility is ${
          policy.prioritizeGroundFloorForAccessibility ? 'ENFORCED' : 'OPTIONAL'
        }. Select any room to inspect its step-free entrance route.`}
      >
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
          {overview.roomAllocSummaries.map((item) => {
            const { room } = item;
            const isSelected = room.id === activeRouteRoom?.id;
            return (
              <button
                key={room.id}
                type="button"
                onClick={() => setSelectedRoomId(room.id)}
                className={`text-left border rounded-lg p-4 space-y-2 cursor-pointer transition-colors ${
                  isSelected
                    ? 'border-[#0B2545] bg-[#F8FAFC] ring-1 ring-[#0B2545]'
                    : 'border-[#E2E8F0] bg-white hover:border-[#13315C]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5 text-[#13315C] shrink-0" aria-hidden="true" />
                      <span className="font-mono text-sm font-bold text-[#0B2545] whitespace-nowrap">
                        {room.code}
                      </span>
                      <span className="font-mono text-[11px] text-[#64748B] whitespace-nowrap">
                        · F{room.floor} ({room.wing})
                      </span>
                    </div>
                    <p className="text-xs font-medium text-[#0B2545] mt-0.5">{room.name}</p>
                  </div>

                  {room.isSickRoom ? (
                    <span className="text-[11px] font-semibold text-[#B45309]">
                      Sick Room
                    </span>
                  ) : room.accessible ? (
                    <span className="text-[11px] font-semibold text-teal-700">
                      Accessible
                    </span>
                  ) : (
                    <span className="text-[11px] text-[#64748B]">Lift Required</span>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2 text-[11px] font-mono bg-[#F8FAFC] p-2 rounded border border-[#E2E8F0] tabular-nums">
                  <div>
                    <span className="text-[#64748B]">Total Seated: </span>
                    <span className="font-semibold text-[#0B2545]">
                      {item.totalAssignedInSlot}/{room.capacity}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#64748B]">A11y Seats: </span>
                    <span className="font-semibold text-teal-700">
                      {item.accessibleSeatsTotal}
                    </span>
                  </div>
                </div>

                <div className="text-[11px] text-[#64748B] space-y-0.5 pt-1 border-t border-[#E2E8F0]">
                  <p className="truncate">
                    <span className="font-medium text-[#0B2545]">Faculty: </span>
                    {item.onCallFacultyNames.length > 0
                      ? item.onCallFacultyNames.join(', ')
                      : 'Unassigned in slot'}
                  </p>
                  <p className="truncate">
                    <span className="font-medium text-[#0B2545]">TA Escorts: </span>
                    {item.escortTaNames.length > 0
                      ? item.escortTaNames.join(', ')
                      : 'None assigned'}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </Panel>

      {/* 2D SVG Accessibility Journey */}
      {route && (
        <Panel
          title={`Accessible Building Route · ${route.room.code} (${route.room.name})`}
          subtitle="Architectural pathway from Ground-Level Accessible Entrance derived from hall wing and floor attributes"
        >
          <AccessibleBuildingRouteSvg
            route={route}
            policy={policy}
            reduceMotion={reduceMotion}
          />
        </Panel>
      )}

      {/* Candidate Accommodations & Support Arrangements Table */}
      <Panel
        title={`Candidate Support Arrangements (${overview.candidateRecords.length})`}
        subtitle={
          overview.nonCompliantCount > 0
            ? `${overview.nonCompliantCount} placement mismatch(es) detected against current accessibility policy`
            : 'All scheduled accommodation placements verified against active institutional policy'
        }
      >
        <DataTable
          data={overview.candidateRecords}
          columns={candidateColumns}
          getRowId={(r) => r.student.id}
          searchPlaceholder={
            isViewer
              ? 'Search department or accommodation type...'
              : 'Search candidate roll number, name, or accommodation...'
          }
          searchPredicate={(r, q) =>
            (!isViewer &&
              (r.student.rollNumber.toLowerCase().includes(q) ||
                r.student.name.toLowerCase().includes(q))) ||
            r.deptCode.toLowerCase().includes(q) ||
            r.student.accessibilityNeed.toLowerCase().includes(q)
          }
        />
      </Panel>
    </div>
  );
}

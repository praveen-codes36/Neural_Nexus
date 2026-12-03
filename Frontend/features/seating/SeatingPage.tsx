import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Box,
  Building2,
  CheckCircle2,
  Download,
  Grid,
  Layers,
} from 'lucide-react';
import { EmptyState } from '../../components/feedback/States';
import { Button } from '../../components/ui/Button';
import { Panel } from '../../components/ui/Card';
import { useAuthStore } from '../../store/useAuthStore';
import { useExaminationStore } from '../../store/useExaminationStore';
import { useInstitutionalStore } from '../../store/useInstitutionalStore';
import { useResourceStore } from '../../store/useResourceStore';
import { useSchedulingStore } from '../../store/useSchedulingStore';
import { useUiStore } from '../../store/useUiStore';
import { serializeToCsv } from '../../utils/csvJsonIO';
import { downloadTextFile } from '../../utils/downloadFile';
import {
  buildRoomOverviewSummaries,
  buildSlotAllocationSummary,
  evaluateRoomAdjacency,
} from '../../utils/seatingAnalysisLogic';
import { Campus3DScene } from './Campus3DScene';
import { Classroom3DScene } from './Classroom3DScene';
import { Interactive2DSeatingGrid } from './Interactive2DSeatingGrid';
import { RoomOverviewGrid } from './RoomOverviewGrid';
import { getDeptColorSpec } from './seatingColors';

type SeatingViewMode = '2d-grid' | '3d-classroom' | '3d-campus';

export function SeatingPage() {
  const user = useAuthStore((s) => s.user);
  const canEdit = user?.role === 'admin' || user?.role === 'coordinator';
  const reduceMotion = useUiStore((s) => s.reduceMotion);
  const pushToast = useUiStore((s) => s.pushToast);

  const slots = useExaminationStore((s) => s.slots);
  const policy = useExaminationStore((s) => s.policy);
  const rooms = useResourceStore((s) => s.rooms);
  const seats = useResourceStore((s) => s.seats);
  const students = useResourceStore((s) => s.students);
  const courses = useResourceStore((s) => s.courses);
  const replaceRoomSeats = useResourceStore((s) => s.replaceRoomSeats);
  const departments = useInstitutionalStore((s) => s.departments);
  const seatAllocations = useSchedulingStore((s) => s.seatAllocations);
  const roomAllocations = useSchedulingStore((s) => s.roomAllocations);

  const activeSlots = useMemo(() => {
    const ids = new Set(roomAllocations.map((ra) => ra.slotId));
    const filtered = slots.filter((sl) => ids.has(sl.id));
    return filtered.length > 0 ? filtered : slots;
  }, [slots, roomAllocations]);

  const [selectedSlotId, setSelectedSlotId] = useState<string>(
    activeSlots[0]?.id ?? slots[0]?.id ?? ''
  );
  const [selectedRoomId, setSelectedRoomId] = useState<string>(rooms[0]?.id ?? '');
  const [viewMode, setViewMode] = useState<SeatingViewMode>('2d-grid');
  const [selectedSeatLabel, setSelectedSeatLabel] = useState<string | null>(null);

  const effectiveSlotId = activeSlots.some((s) => s.id === selectedSlotId)
    ? selectedSlotId
    : activeSlots[0]?.id ?? '';

  const currentRoom = useMemo(
    () => rooms.find((r) => r.id === selectedRoomId) ?? rooms[0],
    [rooms, selectedRoomId]
  );

  const roomSummaries = useMemo(
    () =>
      buildRoomOverviewSummaries({
        rooms,
        seats,
        seatAllocations,
        roomAllocations,
        slotId: effectiveSlotId,
        courses,
      }),
    [rooms, seats, seatAllocations, roomAllocations, effectiveSlotId, courses]
  );

  const slotSummary = useMemo(
    () =>
      buildSlotAllocationSummary({
        rooms,
        seatAllocations,
        students,
        departments,
        slotId: effectiveSlotId,
      }),
    [rooms, seatAllocations, students, departments, effectiveSlotId]
  );

  const roomSlotAllocations = useMemo(
    () =>
      seatAllocations.filter(
        (sa) => sa.slotId === effectiveSlotId && sa.roomId === currentRoom?.id
      ),
    [seatAllocations, effectiveSlotId, currentRoom]
  );

  const roomSeats = useMemo(
    () => seats.filter((s) => s.roomId === currentRoom?.id),
    [seats, currentRoom]
  );

  const adjacencyAudit = useMemo(
    () =>
      evaluateRoomAdjacency({
        room: currentRoom,
        seats: roomSeats,
        allocations: roomSlotAllocations,
        departments,
        policy,
      }),
    [currentRoom, roomSeats, roomSlotAllocations, departments, policy]
  );

  const handleToggleSeatUsable = (seatId: string) => {
    if (!canEdit || !currentRoom) return;
    const existing = seats.filter((s) => s.roomId === currentRoom.id);
    if (existing.length === 0) return;
    const updated = existing.map((s) =>
      s.id === seatId ? { ...s, usable: !s.usable } : s
    );
    replaceRoomSeats(currentRoom.id, updated);
    const target = updated.find((s) => s.id === seatId);
    pushToast({
      title: `Seat ${target?.label ?? seatId} updated`,
      description: target?.usable
        ? 'Seat marked usable and added to room capacity.'
        : 'Seat marked blocked/unavailable.',
      variant: 'info',
    });
  };

  const handleExportRoomCsv = () => {
    if (!currentRoom) return;
    const studentMap = new Map(students.map((s) => [s.id, s]));
    const courseMap = new Map(courses.map((c) => [c.id, c]));
    const deptMap = new Map(departments.map((d) => [d.id, d]));

    const rows = roomSlotAllocations.map((sa) => ({
      slotId: effectiveSlotId,
      roomCode: currentRoom.code,
      seatLabel: sa.seatLabel,
      row: sa.row,
      column: sa.column,
      rollNumber: studentMap.get(sa.studentId)?.rollNumber ?? sa.studentId,
      studentName: studentMap.get(sa.studentId)?.name ?? '',
      department: deptMap.get(sa.departmentId)?.code ?? sa.departmentId,
      courseCode: courseMap.get(sa.courseId)?.code ?? sa.courseId,
      accessibleSeat: sa.isAccessibleSeat ? 'Yes' : 'No',
    }));

    downloadTextFile(
      `examsync-seating-${currentRoom.code}-${effectiveSlotId}.csv`,
      serializeToCsv(rows),
      'text/csv'
    );
  };

  if (rooms.length === 0) {
    return (
      <EmptyState
        title="No Examination Rooms Configured"
        description="Add examination halls in Rooms and Infrastructure before inspecting seating layouts."
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Slot Controls */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-[#0B2545]">
            Classroom Allocation & Intelligent Seating Management
          </h1>
          <p className="text-xs text-[#64748B] mt-1">
            Inspect hall capacity utilization, department-interleaved 2D seating, horizontal/vertical adjacency audits, and interactive 3D spatial layouts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Select examination slot"
            value={effectiveSlotId}
            onChange={(e) => {
              setSelectedSlotId(e.target.value);
              setSelectedSeatLabel(null);
            }}
            className="px-3 py-2 text-xs bg-white border border-[#E2E8F0] rounded-md text-[#0B2545]"
          >
            {activeSlots.map((sl) => (
              <option key={sl.id} value={sl.id}>
                {sl.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Select examination room"
            value={currentRoom?.id ?? ''}
            onChange={(e) => {
              setSelectedRoomId(e.target.value);
              setSelectedSeatLabel(null);
            }}
            className="px-3 py-2 text-xs bg-white border border-[#E2E8F0] rounded-md text-[#0B2545]"
          >
            {rooms.map((rm) => (
              <option key={rm.id} value={rm.id}>
                {rm.code} · {rm.name} (F{rm.floor})
              </option>
            ))}
          </select>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={roomSlotAllocations.length === 0}
            onClick={handleExportRoomCsv}
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Export Room Plan</span>
          </Button>
        </div>
      </div>

      {/* Allocation Summary Strip */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-3.5 tabular-nums">
          <p className="text-[11px] font-medium text-[#64748B]">Students Seated (Slot)</p>
          <p className="text-xl font-bold font-mono text-[#0B2545] mt-1">
            {slotSummary.totalStudentsSeated}
          </p>
        </div>
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-3.5 tabular-nums">
          <p className="text-[11px] font-medium text-[#64748B]">Rooms Active</p>
          <p className="text-xl font-bold font-mono text-[#0B2545] mt-1">
            {slotSummary.totalRoomsUsed} / {rooms.length}
          </p>
        </div>
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-3.5 tabular-nums">
          <p className="text-[11px] font-medium text-[#64748B]">Remaining (Used / Campus)</p>
          <p className="text-xl font-bold font-mono text-[#13315C] mt-1">
            {slotSummary.remainingSeatsInUsedRooms} / {slotSummary.remainingSeatsCampusWide}
          </p>
        </div>
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-3.5 tabular-nums">
          <p className="text-[11px] font-medium text-[#64748B]">Accessible / Sick Seats</p>
          <p className="text-xl font-bold font-mono text-teal-700 mt-1">
            {slotSummary.accessibilitySeatsAssigned} / {slotSummary.sickRoomSeatsAssigned}
          </p>
        </div>
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-3.5">
          <p className="text-[11px] font-medium text-[#64748B]">Active Room Audit</p>
          <div className="mt-1.5 flex items-center gap-1.5 text-xs font-semibold">
            {adjacencyAudit.validationStatus === 'valid' ? (
              <span className="inline-flex items-center gap-1 text-[#2E8B57]">
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                <span>0 Adjacency Violations</span>
              </span>
            ) : adjacencyAudit.validationStatus === 'violations-detected' ? (
              <span className="inline-flex items-center gap-1 text-[#C0392B]">
                <AlertTriangle className="w-4 h-4" aria-hidden="true" />
                <span>{adjacencyAudit.allInvalidPairs.length} Pair Conflict(s)</span>
              </span>
            ) : (
              <span className="text-[#64748B] font-mono">
                {adjacencyAudit.validationStatus === 'empty'
                  ? 'No candidates in hall'
                  : 'Mixing rule not active'}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Department Distribution Breakdown */}
      {slotSummary.departmentDistribution.length > 0 && (
        <div className="bg-white border border-[#E2E8F0] rounded-lg px-4 py-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
          <span className="font-semibold text-[#0B2545]">
            Slot Department Distribution:
          </span>
          {slotSummary.departmentDistribution.map((dd) => {
            const spec = getDeptColorSpec(dd.deptCode);
            return (
              <span key={dd.departmentId} className="inline-flex items-center gap-1.5 font-mono">
                <span
                  className="w-2.5 h-2.5 rounded-sm border inline-block"
                  style={{ backgroundColor: spec.fill, borderColor: spec.stroke }}
                  aria-hidden="true"
                />
                <span className="font-semibold text-[#0B2545]">{dd.deptCode}</span>
                <span className="text-[#64748B]">({dd.count})</span>
              </span>
            );
          })}
        </div>
      )}

      {/* Room Overview Cards */}
      <Panel
        title="Examination Hall Utilization Overview"
        subtitle="Click any room card to inspect its 2D seating matrix or 3D spatial layout"
      >
        <RoomOverviewGrid
          summaries={roomSummaries}
          selectedRoomId={currentRoom?.id ?? ''}
          onSelectRoom={(id) => {
            setSelectedRoomId(id);
            setSelectedSeatLabel(null);
          }}
        />
      </Panel>

      {/* Main Visualization Mode Workspace */}
      {currentRoom && (
        <Panel
          title={`${currentRoom.code} · ${currentRoom.name}`}
          subtitle={`${currentRoom.building} · Floor ${currentRoom.floor} (${currentRoom.wing} Wing) · ${roomSlotAllocations.length} / ${currentRoom.capacity} seated in selected slot`}
          actions={
            <div
              role="tablist"
              aria-label="Seating visualization mode"
              className="inline-flex border border-[#E2E8F0] rounded-md bg-[#F8FAFC] p-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === '2d-grid'}
                data-testid="seating-tab-2d"
                onClick={() => setViewMode('2d-grid')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded cursor-pointer ${
                  viewMode === '2d-grid'
                    ? 'bg-[#0B2545] text-white'
                    : 'text-[#0B2545] hover:bg-slate-200/60'
                }`}
              >
                <Grid className="w-3.5 h-3.5" aria-hidden="true" />
                <span>2D SVG Grid</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === '3d-classroom'}
                data-testid="seating-tab-3d-room"
                onClick={() => setViewMode('3d-classroom')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded cursor-pointer ${
                  viewMode === '3d-classroom'
                    ? 'bg-[#0B2545] text-white'
                    : 'text-[#0B2545] hover:bg-slate-200/60'
                }`}
              >
                <Box className="w-3.5 h-3.5" aria-hidden="true" />
                <span>3D Classroom</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === '3d-campus'}
                data-testid="seating-tab-3d-campus"
                onClick={() => setViewMode('3d-campus')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded cursor-pointer ${
                  viewMode === '3d-campus'
                    ? 'bg-[#0B2545] text-white'
                    : 'text-[#0B2545] hover:bg-slate-200/60'
                }`}
              >
                <Building2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>3D Campus View</span>
              </button>
            </div>
          }
        >
          {viewMode === '2d-grid' && (
            <Interactive2DSeatingGrid
              room={currentRoom}
              seats={roomSeats}
              allocations={roomSlotAllocations}
              students={students}
              courses={courses}
              departments={departments}
              adjacencyAudit={adjacencyAudit}
              reduceMotion={reduceMotion}
              canEditSeatAvailability={canEdit}
              selectedSeatLabel={selectedSeatLabel}
              onSelectSeat={setSelectedSeatLabel}
              onToggleSeatUsable={handleToggleSeatUsable}
            />
          )}

          {viewMode === '3d-classroom' && (
            <Classroom3DScene
              room={currentRoom}
              rooms={rooms}
              seats={seats}
              allocations={roomSlotAllocations}
              students={students}
              courses={courses}
              departments={departments}
              selectedSeatLabel={selectedSeatLabel}
              onSelectSeat={setSelectedSeatLabel}
              onSelectRoom={(id) => {
                setSelectedRoomId(id);
                setSelectedSeatLabel(null);
              }}
              onSwitchTo2D={() => setViewMode('2d-grid')}
            />
          )}

          {viewMode === '3d-campus' && (
            <Campus3DScene
              summaries={roomSummaries}
              selectedRoomId={currentRoom.id}
              onSelectRoom={(id) => {
                setSelectedRoomId(id);
                setSelectedSeatLabel(null);
              }}
              onInspectIn2D={(id) => {
                setSelectedRoomId(id);
                setViewMode('2d-grid');
              }}
              onInspectIn3DRoom={(id) => {
                setSelectedRoomId(id);
                setViewMode('3d-classroom');
              }}
            />
          )}

          {seatAllocations.length === 0 && (
            <div className="mt-4 p-3 bg-amber-50 border border-amber-200 rounded text-xs text-amber-900 flex items-center gap-2">
              <Layers className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>
                No seat allocations are present for the active timetable. Run the Schedule Generator to populate candidate seating across halls.
              </span>
            </div>
          )}
        </Panel>
      )}
    </div>
  );
}

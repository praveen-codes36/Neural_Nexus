import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Accessibility, Building2, Grid, HeartPulse, Plus } from 'lucide-react';
import { ExportMenu } from '../../components/data-display/ExportMenu';
import { FilterPanel } from '../../components/data-display/FilterPanel';
import { EntityForm } from '../../components/forms/EntityForm';
import { ErrorState } from '../../components/feedback/States';
import { Button } from '../../components/ui/Button';
import { Input, Select } from '../../components/ui/Input';
import { apiClient } from '../../services/apiClient';
import { useActivityStore } from '../../store/useActivityStore';
import { useAuthStore } from '../../store/useAuthStore';
import { useResourceStore } from '../../store/useResourceStore';
import { useUiStore } from '../../store/useUiStore';
import type { Room, Seat } from '../../types/domain';
import { serializeToCsv } from '../../utils/csvJsonIO';
import { downloadTextFile } from '../../utils/downloadFile';
import { RoomSeatEditor } from './RoomSeatEditor';

const roomSchema = z.object({
  code: z.string().min(3).toUpperCase(),
  name: z.string().optional(),
  building: z.string().min(3),
  floor: z.coerce.number().min(1).max(6),
  wing: z.enum(['West', 'Center', 'East']).optional(),
  rows: z.coerce.number().min(2).max(20),
  columns: z.coerce.number().min(2).max(20),
  accessible: z.boolean(),
  isSickRoom: z.boolean(),
});

type RoomForm = z.infer<typeof roomSchema>;

export function InfrastructurePage() {
  const {
    rooms,
    seats,
    students,
    courses,
    faculty,
    addRoom,
    updateRoom,
    replaceRoomSeats,
  } = useResourceStore();
  const user = useAuthStore((s) => s.user);
  const dataMode = useAuthStore((s) => s.dataMode);
  const { recordActivity, ensureBaselineCaptured } = useActivityStore();
  const pushToast = useUiStore((s) => s.pushToast);

  const [showAdd, setShowAdd] = useState(false);
  const [editingRoomId, setEditingRoomId] = useState<string | null>(null);
  const [buildingFilter, setBuildingFilter] = useState('all');
  const [accessFilter, setAccessFilter] = useState('all');
  const [roomsLoadError, setRoomsLoadError] = useState<string | null>(null);
  const [layoutLoadError, setLayoutLoadError] = useState<string | null>(null);
  const [layoutSaveError, setLayoutSaveError] = useState<string | null>(null);
  const [isLoadingRooms, setIsLoadingRooms] = useState(false);
  const [isLoadingLayout, setIsLoadingLayout] = useState(false);
  const [roomsRefreshKey, setRoomsRefreshKey] = useState(0);
  const [layoutRefreshKey, setLayoutRefreshKey] = useState(0);
  const [liveRooms, setLiveRooms] = useState<Room[]>([]);
  const [liveSeats, setLiveSeats] = useState<Seat[]>([]);

  const currentRooms = dataMode === 'live-api' ? liveRooms : rooms;
  const currentSeats = dataMode === 'live-api' ? liveSeats : seats;

  useEffect(() => {
    if (dataMode !== 'live-api') return;
    const controller = new AbortController();
    setIsLoadingRooms(true);
    setRoomsLoadError(null);
    setEditingRoomId(null);
    void apiClient.fetchRooms(undefined, controller.signal)
      .then(setLiveRooms)
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setLiveRooms([]);
          setRoomsLoadError(error instanceof Error ? error.message : 'Unable to load rooms.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoadingRooms(false);
      });
    return () => controller.abort();
  }, [dataMode, roomsRefreshKey]);

  const regularCount = currentRooms.filter((r) => !r.isSickRoom && (r.available ?? true)).length;
  const sickCount = currentRooms.filter((r) => r.isSickRoom).length;
  const totalRegularCap = currentRooms
    .filter((r) => !r.isSickRoom && (r.available ?? true))
    .reduce((sum, r) => sum + r.capacity, 0);

  const buildings = useMemo(
    () => Array.from(new Set(currentRooms.map((r) => r.building))),
    [currentRooms]
  );

  const filteredRooms = useMemo(() => {
    return currentRooms.filter((r) => {
      if (buildingFilter !== 'all' && r.building !== buildingFilter) return false;
      if (accessFilter === 'accessible' && !r.accessible) return false;
      if (accessFilter === 'sick' && !r.isSickRoom) return false;
      if (accessFilter === 'available' && !(r.available ?? true)) return false;
      return true;
    });
  }, [currentRooms, buildingFilter, accessFilter]);

  const activeEditorRoom = useMemo(
    () => currentRooms.find((r) => r.id === editingRoomId) ?? null,
    [currentRooms, editingRoomId]
  );

  useEffect(() => {
    if (dataMode !== 'live-api' || !activeEditorRoom) return;
    const controller = new AbortController();
    setIsLoadingLayout(true);
    setLayoutLoadError(null);
    void apiClient.fetchRoomLayout(activeEditorRoom.id, controller.signal)
      .then((layout) => {
        setLiveSeats((existing) => [
          ...existing.filter((seat) => seat.roomId !== activeEditorRoom.id),
          ...layout.seats,
        ]);
        setLiveRooms((existing) => existing.map((room) =>
          room.id === activeEditorRoom.id
            ? {
                ...room,
                rows: layout.rows,
                columns: layout.columns,
                capacity: layout.capacity,
                layoutConfigured: layout.configured,
              }
            : room
        ));
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setLayoutLoadError(error instanceof Error ? error.message : 'Unable to load the room layout.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoadingLayout(false);
      });
    return () => controller.abort();
  }, [activeEditorRoom?.id, dataMode, layoutRefreshKey]);

  const activeEditorSeats = useMemo(
    () => (activeEditorRoom ? currentSeats.filter((s) => s.roomId === activeEditorRoom.id) : []),
    [currentSeats, activeEditorRoom]
  );

  const form = useForm<RoomForm>({
    resolver: zodResolver(roomSchema) as never,
    defaultValues: {
      code: '',
      name: '',
      building: 'Central Examination Complex',
      floor: 1,
      wing: 'West',
      rows: 6,
      columns: 10,
      accessible: false,
      isSickRoom: false,
    },
  });

  const handleCreate = async (data: RoomForm) => {
    if (currentRooms.some((r) => r.code.toLowerCase() === data.code.toLowerCase())) {
      form.setError('code', { message: 'Room code already exists' });
      return;
    }
    ensureBaselineCaptured({
      studentCount: students.length,
      courseCount: courses.length,
      roomCount: currentRooms.length,
      availableFacultyCount: faculty.filter((f) => f.available).length,
    });
    const seedRoom: Room = {
      id: `room-${Date.now()}`,
      code: data.code.toUpperCase(),
      name: data.name ?? data.code,
      building: data.building,
      floor: data.floor - 1,
      wing: data.wing,
      rows: data.rows,
      columns: data.columns,
      capacity: data.rows * data.columns,
      accessible: data.accessible,
      isSickRoom: data.isSickRoom,
      available: true,
      hasPowerBackup: true,
      hasCctv: !data.isSickRoom,
    };
    try {
      let newRoom = seedRoom;
      if (dataMode === 'live-api') {
        newRoom = await apiClient.createRoom({
          code: data.code.toUpperCase(),
          building: data.building,
          floor: data.floor,
          rows: data.rows,
          cols: data.columns,
          regular_capacity: data.rows * data.columns,
          is_ground_floor: data.floor === 1,
          is_accessible: data.accessible,
          is_sick_room: data.isSickRoom,
        });
        setLiveRooms((existing) => [...existing, newRoom]);
      } else {
        addRoom(newRoom);
      }
      recordActivity({
        category: 'room-update',
        title: `Added examination room ${newRoom.code}`,
        detail: `${newRoom.name ?? newRoom.code} · ${newRoom.building} · Floor ${newRoom.floor} · ${newRoom.capacity} seats`,
        actor: user?.name,
        targetRoute: '/infrastructure',
      });
      form.reset();
      setShowAdd(false);
      setEditingRoomId(newRoom.id);
      pushToast({ title: `Added room ${newRoom.code}`, variant: 'success' });
    } catch (error) {
      pushToast({
        title: 'Unable to create room',
        description: error instanceof Error ? error.message : 'The room was not saved.',
        variant: 'error',
      });
    }
  };

  const handleSaveSeatLayout = async (
    roomId: string,
    nextRows: number,
    nextCols: number,
    nextSeats: Seat[]
  ) => {
    try {
      const layout = await apiClient.updateRoomLayout(roomId, nextRows, nextCols, nextSeats);
      if (dataMode === 'live-api') {
        setLiveRooms((existing) => existing.map((room) =>
          room.id === roomId
            ? {
                ...room,
                rows: layout.rows,
                columns: layout.columns,
                capacity: layout.capacity,
                layoutConfigured: layout.configured,
              }
            : room
        ));
        setLiveSeats((existing) => [
          ...existing.filter((seat) => seat.roomId !== roomId),
          ...layout.seats,
        ]);
      } else {
        updateRoom(roomId, {
          rows: layout.rows,
          columns: layout.columns,
          capacity: layout.capacity,
          layoutConfigured: layout.configured,
        });
        replaceRoomSeats(roomId, layout.seats);
      }
      setLayoutSaveError(null);
      const usable = layout.capacity;
      recordActivity({
        category: 'room-update',
        title: `Updated seat layout for ${activeEditorRoom?.code ?? roomId}`,
        detail: `${nextRows}×${nextCols} grid · ${usable} usable seats`,
        actor: user?.name,
        targetRoute: '/infrastructure',
      });
    } catch (error) {
      setLayoutSaveError(error instanceof Error ? error.message : 'Unable to save the room layout.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-[#0B2545]">
            Examination Infrastructure ({currentRooms.length} Rooms)
          </h1>
          <p className="text-xs text-[#64748B] mt-1 tabular-nums">
            {regularCount} Active Regular Halls ({totalRegularCap} usable seats) · {sickCount} Designated Sick Room
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <FilterPanel
            filters={[
              {
                id: 'room-bldg',
                label: 'Filter by building',
                value: buildingFilter,
                onChange: setBuildingFilter,
                options: [
                  { label: 'All Buildings', value: 'all' },
                  ...buildings.map((b) => ({ label: b, value: b })),
                ],
              },
              {
                id: 'room-type',
                label: 'Filter by classification',
                value: accessFilter,
                onChange: setAccessFilter,
                options: [
                  { label: 'All Rooms', value: 'all' },
                  { label: 'Available Only', value: 'available' },
                  { label: 'Accessible Halls', value: 'accessible' },
                  { label: 'Sick Rooms', value: 'sick' },
                ],
              },
            ]}
            onReset={() => {
              setBuildingFilter('all');
              setAccessFilter('all');
            }}
          />
          <ExportMenu
            onExportCsv={() =>
              downloadTextFile(
                'examsync-rooms.csv',
                serializeToCsv(filteredRooms, [
                  'id',
                  'code',
                  'name',
                  'building',
                  'floor',
                  'rows',
                  'columns',
                  'capacity',
                  'accessible',
                  'isSickRoom',
                  'available',
                ]),
                'text/csv'
              )
            }
          />
          <Button type="button" variant="primary" size="sm" onClick={() => setShowAdd((v) => !v)}>
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Add Examination Room</span>
          </Button>
        </div>
      </div>

      {roomsLoadError && (
        <ErrorState
          title="Unable to load rooms"
          message={roomsLoadError}
          onRetry={() => setRoomsRefreshKey((key) => key + 1)}
        />
      )}
      {layoutLoadError && (
        <ErrorState
          title="Unable to load room layout"
          message={layoutLoadError}
          onRetry={() => setLayoutRefreshKey((key) => key + 1)}
        />
      )}
      {layoutSaveError && <ErrorState title="Unable to save room layout" message={layoutSaveError} />}
      {isLoadingRooms && <p className="text-xs text-[#64748B]" role="status">Loading rooms from the backend…</p>}

      {showAdd && (
        <EntityForm
          title="Add Examination Hall"
          subtitle={dataMode === 'live-api'
            ? 'Create a room record, then configure its persisted seat layout.'
            : 'Automatically generates row × column seat geometry'}
          onSubmit={form.handleSubmit(handleCreate)}
          onCancel={() => setShowAdd(false)}
          submitLabel={dataMode === 'live-api' ? 'Create Room' : 'Create Room & Seats'}
        >
          <Input
            label="Room Code"
            placeholder="LH-401"
            {...form.register('code')}
            error={form.formState.errors.code?.message}
          />
          {dataMode === 'development-seed' && (
            <Input
              label="Hall Name"
              placeholder="Fourth Floor Seminar Hall"
              {...form.register('name')}
              error={form.formState.errors.name?.message}
            />
          )}
          <Input
            label="Building"
            {...form.register('building')}
            error={form.formState.errors.building?.message}
          />
          <Input label="Floor" type="number" {...form.register('floor')} />
          {dataMode === 'development-seed' && (
            <Select label="Wing" {...form.register('wing')}>
              <option value="West">West</option>
              <option value="Center">Center</option>
              <option value="East">East</option>
            </Select>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Input label="Seat Rows" type="number" {...form.register('rows')} />
            <Input label="Seat Columns" type="number" {...form.register('columns')} />
          </div>
          <label className="flex items-center gap-2 text-xs font-medium text-[#0B2545] cursor-pointer">
            <input type="checkbox" {...form.register('accessible')} className="accent-[#0B2545]" />
            <span>Step-Free Accessible Hall</span>
          </label>
          <label className="flex items-center gap-2 text-xs font-medium text-[#0B2545] cursor-pointer">
            <input type="checkbox" {...form.register('isSickRoom')} className="accent-[#F28C28]" />
            <span>Designated Sick Room</span>
          </label>
        </EntityForm>
      )}

      {activeEditorRoom && isLoadingLayout && (
        <p className="text-xs text-[#64748B]" role="status">Loading saved seat layout…</p>
      )}

      {activeEditorRoom && !isLoadingLayout && !layoutLoadError && (
        <RoomSeatEditor
          room={activeEditorRoom}
          roomSeats={activeEditorSeats}
          onSaveLayout={(rows, cols, nextSeats) =>
            handleSaveSeatLayout(activeEditorRoom.id, rows, cols, nextSeats)
          }
          onClose={() => setEditingRoomId(null)}
        />
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredRooms.map((rm) => {
          const roomSeats = currentSeats.filter((s) => s.roomId === rm.id);
          const blockedCount = roomSeats.filter((s) => !s.usable).length;
          const isAvailable = rm.available ?? true;
          return (
            <div
              key={rm.id}
              className={`bg-white border rounded-lg p-5 flex flex-col justify-between gap-4 ${
                editingRoomId === rm.id ? 'border-[#0B2545] ring-1 ring-[#0B2545]/20' : 'border-[#E2E8F0]'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-sm font-bold text-[#13315C]">
                    {rm.code} · {rm.id}
                  </span>
                  <span className="text-xs font-mono text-[#64748B] tabular-nums">
                    {rm.isGroundFloor ? 'Ground floor' : `Floor ${rm.floor}`}
                  </span>
                </div>
                <h2 className="text-base font-semibold text-[#0B2545] mt-1">{rm.name ?? rm.code}</h2>
                <p className="text-xs text-[#64748B] mt-0.5">{rm.building}</p>
                <p className="text-xs text-[#0B2545] mt-1.5 tabular-nums font-mono">
                  Grid: {rm.rows}×{rm.columns} · Usable Capacity: {rm.capacity}
                  {blockedCount > 0 ? ` (${blockedCount} blocked)` : ''}
                </p>

                <div className="mt-4 pt-3 border-t border-[#E2E8F0] space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-[#0B2545]">
                      <Accessibility className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
                      Step-Free Accessible
                    </span>
                    <button
                      type="button"
                      onClick={() => updateRoom(rm.id, { accessible: !rm.accessible })}
                      className={`px-2 py-0.5 rounded border cursor-pointer ${
                        rm.accessible
                          ? 'bg-teal-50 text-teal-800 border-teal-300'
                          : 'bg-slate-100 text-[#64748B] border-[#E2E8F0]'
                      }`}
                    >
                      {rm.accessible ? 'Yes' : 'No'}
                    </button>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-[#0B2545]">
                      {rm.isSickRoom ? (
                        <HeartPulse className="w-3.5 h-3.5 text-[#F28C28]" aria-hidden="true" />
                      ) : (
                        <Building2 className="w-3.5 h-3.5 text-[#64748B]" aria-hidden="true" />
                      )}
                      Availability Status
                    </span>
                    <button
                      type="button"
                      onClick={() => updateRoom(rm.id, { available: !isAvailable })}
                      className={`px-2 py-0.5 rounded border cursor-pointer ${
                        isAvailable
                          ? 'bg-[#2E8B57]/10 text-[#2E8B57] border-[#2E8B57]/30'
                          : 'bg-[#C0392B]/10 text-[#C0392B] border-[#C0392B]/30'
                      }`}
                    >
                      {isAvailable ? 'Available' : 'Maintenance'}
                    </button>
                  </div>
                </div>
              </div>

              <Button
                type="button"
                variant={editingRoomId === rm.id ? 'primary' : 'outline'}
                size="sm"
                className="w-full"
                onClick={() =>
                  setEditingRoomId((curr) => (curr === rm.id ? null : rm.id))
                }
              >
                <Grid className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {editingRoomId === rm.id ? 'Editing Seat Grid' : 'Edit Seat Grid'}
                </span>
              </Button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

import { useMemo, useState } from 'react';
import { Accessibility, Ban, CheckCircle2, Grid, X } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Panel } from '../../components/ui/Card';
import { ErrorBanner } from '../../components/feedback/States';
import type { Room, Seat } from '../../types/domain';
import {
  computeRoomCapacity,
  rebuildRoomSeatLayout,
  renameSeatLabel,
} from '../../utils/institutionalDataLogic';

export interface RoomSeatEditorProps {
  room: Room;
  roomSeats: Seat[];
  onSaveLayout: (nextRows: number, nextCols: number, nextSeats: Seat[]) => Promise<void> | void;
  onClose: () => void;
}

export function RoomSeatEditor({
  room,
  roomSeats,
  onSaveLayout,
  onClose,
}: RoomSeatEditorProps) {
  const [rowsInput, setRowsInput] = useState(room.rows);
  const [colsInput, setColsInput] = useState(room.columns);
  const [selectedSeatId, setSelectedSeatId] = useState<string>(roomSeats[0]?.id ?? '');
  const [renameValue, setRenameValue] = useState<string>(roomSeats[0]?.label ?? '');
  const [renameError, setRenameError] = useState<string | null>(null);

  const seatGridMap = useMemo(() => {
    const m = new Map<string, Seat>();
    for (const s of roomSeats) {
      m.set(`${s.row}:${s.column}`, s);
    }
    return m;
  }, [roomSeats]);

  const selectedSeat = useMemo(
    () => roomSeats.find((s) => s.id === selectedSeatId) ?? roomSeats[0] ?? null,
    [roomSeats, selectedSeatId]
  );

  const usableCount = useMemo(() => computeRoomCapacity(roomSeats), [roomSeats]);
  const unavailableCount = roomSeats.length - usableCount;
  const accessibleCount = useMemo(
    () => roomSeats.filter((s) => s.usable && s.accessible).length,
    [roomSeats]
  );

  const handleSelectSeat = (seat: Seat) => {
    setSelectedSeatId(seat.id);
    setRenameValue(seat.label);
    setRenameError(null);
  };

  const handleResizeLayout = async () => {
    const clampedRows = Math.max(2, Math.min(20, Math.round(rowsInput)));
    const clampedCols = Math.max(2, Math.min(20, Math.round(colsInput)));
    setRowsInput(clampedRows);
    setColsInput(clampedCols);
    const { seats } = rebuildRoomSeatLayout({
      roomId: room.id,
      existingSeats: roomSeats,
      rows: clampedRows,
      columns: clampedCols,
      roomAccessible: room.accessible,
    });
    await onSaveLayout(clampedRows, clampedCols, seats);
    if (seats[0]) {
      setSelectedSeatId(seats[0].id);
      setRenameValue(seats[0].label);
    }
    setRenameError(null);
  };

  const handleToggleUsable = async (seat: Seat) => {
    const updated = roomSeats.map((s) =>
      s.id === seat.id ? { ...s, usable: !s.usable } : s
    );
    await onSaveLayout(room.rows, room.columns, updated);
  };

  const handleToggleAccessible = async (seat: Seat) => {
    const updated = roomSeats.map((s) =>
      s.id === seat.id ? { ...s, accessible: !s.accessible } : s
    );
    await onSaveLayout(room.rows, room.columns, updated);
  };

  const handleRenameSeat = async () => {
    if (!selectedSeat) return;
    const res = renameSeatLabel(roomSeats, selectedSeat.id, renameValue);
    if (!res.ok) {
      setRenameError(res.error);
      return;
    }
    setRenameError(null);
    await onSaveLayout(room.rows, room.columns, res.seats);
  };

  return (
    <Panel
      title={`Interactive Room & Seat Grid Editor · ${room.code}${room.name ? ` (${room.name})` : ''}`}
      subtitle={`${room.building} · Floor ${room.floor}`}
      actions={
        <button
          type="button"
          onClick={onClose}
          aria-label="Close seat grid editor"
          className="p-1.5 text-[#64748B] hover:text-[#0B2545] cursor-pointer"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      }
    >
      <div className="space-y-5">
        {/* Live Capacity & Configuration Summary */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs tabular-nums">
          <div className="p-3 bg-[#F4F6F9] border border-[#E2E8F0] rounded-md">
            <p className="text-[#64748B]">Usable Capacity</p>
            <p className="text-lg font-bold font-mono text-[#0B2545] mt-0.5">
              {usableCount} seats
            </p>
          </div>
          <div className="p-3 bg-[#F4F6F9] border border-[#E2E8F0] rounded-md">
            <p className="text-[#64748B]">Grid Dimensions</p>
            <p className="text-lg font-bold font-mono text-[#13315C] mt-0.5">
              {room.rows} × {room.columns}
            </p>
          </div>
          <div className="p-3 bg-[#F4F6F9] border border-[#E2E8F0] rounded-md">
            <p className="text-[#64748B]">Accessible Seats</p>
            <p className="text-lg font-bold font-mono text-teal-700 mt-0.5">
              {accessibleCount}
            </p>
          </div>
          <div className="p-3 bg-[#F4F6F9] border border-[#E2E8F0] rounded-md">
            <p className="text-[#64748B]">Unavailable / Blocked</p>
            <p className="text-lg font-bold font-mono text-[#C0392B] mt-0.5">
              {unavailableCount}
            </p>
          </div>
        </div>

        {/* Layout Dimension Controls */}
        <div className="flex flex-wrap items-end justify-between gap-4 p-4 bg-[#F8FAFC] border border-[#E2E8F0] rounded-md">
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 text-xs">
              <span className="font-semibold text-[#0B2545]">Rows (2–20)</span>
              <input
                type="number"
                min={2}
                max={20}
                aria-label="Grid Rows"
                value={rowsInput}
                onChange={(e) => setRowsInput(Number(e.target.value))}
                className="w-24 px-2.5 py-1.5 bg-white border border-[#E2E8F0] rounded font-mono text-xs"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs">
              <span className="font-semibold text-[#0B2545]">Columns (2–20)</span>
              <input
                type="number"
                min={2}
                max={20}
                aria-label="Grid Columns"
                value={colsInput}
                onChange={(e) => setColsInput(Number(e.target.value))}
                className="w-24 px-2.5 py-1.5 bg-white border border-[#E2E8F0] rounded font-mono text-xs"
              />
            </label>
            <Button type="button" variant="outline" size="sm" onClick={handleResizeLayout}>
              <Grid className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Apply Dimensions</span>
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#64748B]">
            <span className="inline-flex items-center gap-1">
              <span className="w-3 h-3 rounded-sm bg-white border border-[#CBD5E1]" />
              Standard Usable
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-3 h-3 rounded-sm bg-teal-50 border border-teal-500" />
              Accessible
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-3 h-3 rounded-sm bg-slate-200 border border-[#C0392B]" />
              Unavailable
            </span>
          </div>
        </div>

        {/* Grid + Inspector Split */}
        {room.layoutConfigured === false && (
          <p className="text-xs text-[#64748B]">
            This room has no saved seat layout yet. Apply the dimensions to configure its seat coordinates.
          </p>
        )}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
          {/* Interactive Seat Matrix */}
          <div className="lg:col-span-2 border border-[#E2E8F0] rounded-md p-4 bg-[#F8FAFC] overflow-x-auto">
            <div className="text-[11px] font-mono text-center text-[#64748B] pb-2 mb-3 border-b border-dashed border-[#CBD5E1]">
              INVIGILATOR DESK & FRONT BOARD
            </div>
            <div
              className="grid gap-1.5 mx-auto"
              style={{
                gridTemplateColumns: `repeat(${room.columns}, minmax(44px, 1fr))`,
              }}
            >
              {Array.from({ length: room.rows }).map((_, rIdx) =>
                Array.from({ length: room.columns }).map((__, cIdx) => {
                  const seat = seatGridMap.get(`${rIdx + 1}:${cIdx + 1}`);
                  if (!seat) return null;
                  const isSelected = selectedSeat?.id === seat.id;
                  return (
                    <button
                      key={seat.id}
                      type="button"
                      onClick={() => handleSelectSeat(seat)}
                      aria-label={`Seat ${seat.label}, ${seat.usable ? 'Usable' : 'Unavailable'}${seat.accessible ? ', Accessible' : ''}`}
                      className={`h-9 rounded text-[11px] font-mono font-semibold border transition-all cursor-pointer flex items-center justify-center ${
                        isSelected
                          ? 'ring-2 ring-[#0B2545] border-[#0B2545] bg-[#0B2545] text-white'
                          : !seat.usable
                            ? 'bg-slate-200 border-[#C0392B]/60 text-[#C0392B] line-through'
                            : seat.accessible
                              ? 'bg-teal-50 border-teal-500 text-teal-800 hover:bg-teal-100'
                              : 'bg-white border-[#CBD5E1] text-[#0B2545] hover:border-[#13315C]'
                      }`}
                    >
                      {seat.label}
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Seat Inspector */}
          <div className="border border-[#E2E8F0] rounded-md p-4 bg-white space-y-4">
            {selectedSeat ? (
              <>
                <div>
                  <p className="text-[11px] font-mono text-[#64748B]">
                    Row {selectedSeat.row} · Column {selectedSeat.column}
                  </p>
                  <h3 className="text-base font-semibold text-[#0B2545] mt-0.5">
                    Selected Seat: <span className="font-mono">{selectedSeat.label}</span>
                  </h3>
                </div>

                <div className="space-y-2">
                  <Button
                    type="button"
                    size="sm"
                    variant={selectedSeat.usable ? 'outline' : 'primary'}
                    className="w-full justify-start"
                    onClick={() => handleToggleUsable(selectedSeat)}
                  >
                    {selectedSeat.usable ? (
                      <>
                        <Ban className="w-3.5 h-3.5 text-[#C0392B]" aria-hidden="true" />
                        <span>Mark Seat Unavailable</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#2E8B57]" aria-hidden="true" />
                        <span>Restore Seat as Usable</span>
                      </>
                    )}
                  </Button>

                  <Button
                    type="button"
                    size="sm"
                    variant={selectedSeat.accessible ? 'primary' : 'outline'}
                    className="w-full justify-start"
                    onClick={() => handleToggleAccessible(selectedSeat)}
                  >
                    <Accessibility className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {selectedSeat.accessible
                        ? 'Accessible Seat (Enabled)'
                        : 'Mark as Accessible Seat'}
                    </span>
                  </Button>
                </div>

                <div className="pt-3 border-t border-[#E2E8F0] space-y-2">
                  <label className="block text-xs font-semibold text-[#0B2545]" htmlFor="seat-rename-input">
                    Rename Seat Identifier
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="seat-rename-input"
                      type="text"
                      value={renameValue}
                      onChange={(e) => {
                        setRenameValue(e.target.value);
                        setRenameError(null);
                      }}
                      maxLength={10}
                      className="flex-1 px-2.5 py-1.5 text-xs font-mono uppercase bg-white border border-[#E2E8F0] rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-[#13315C]"
                    />
                    <Button type="button" size="sm" variant="primary" onClick={handleRenameSeat}>
                      Rename
                    </Button>
                  </div>
                  {renameError && <ErrorBanner title="Invalid Seat Identifier" message={renameError} />}
                </div>
              </>
            ) : (
              <p className="text-xs text-[#64748B]">Select a seat from the grid to configure it.</p>
            )}
          </div>
        </div>
      </div>
    </Panel>
  );
}

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Accessibility,
  AlertTriangle,
  CheckCircle2,
  Eye,
  Lock,
  Maximize2,
  Play,
  RotateCcw,
  Search,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Button } from '../../components/ui/Button';
import type {
  Course,
  Department,
  Room,
  Seat,
  SeatAllocation,
  Student,
} from '../../types/domain';
import type { RoomAdjacencyAudit } from '../../utils/seatingAnalysisLogic';
import { getDeptColorSpec } from './seatingColors';

interface Interactive2DSeatingGridProps {
  room: Room;
  seats: Seat[];
  allocations: SeatAllocation[];
  students: Student[];
  courses: Course[];
  departments: Department[];
  adjacencyAudit: RoomAdjacencyAudit;
  reduceMotion: boolean;
  canEditSeatAvailability: boolean;
  selectedSeatLabel: string | null;
  onSelectSeat: (seatLabel: string | null) => void;
  onToggleSeatUsable?: (seatId: string) => void;
}

export function Interactive2DSeatingGrid({
  room,
  seats,
  allocations,
  students,
  courses,
  departments,
  adjacencyAudit,
  reduceMotion,
  canEditSeatAvailability,
  selectedSeatLabel,
  onSelectSeat,
  onToggleSeatUsable,
}: Interactive2DSeatingGridProps) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const panOriginRef = useRef({ clientX: 0, clientY: 0, startX: 0, startY: 0 });

  const [studentQuery, setStudentQuery] = useState('');
  const [deptFilter, setDeptFilter] = useState<string>('all');
  const [highlightEmpty, setHighlightEmpty] = useState(false);
  const [highlightUnavailable, setHighlightUnavailable] = useState(false);
  const [hoveredSeatLabel, setHoveredSeatLabel] = useState<string | null>(null);

  // Seat-fill progressive animation state (instant mode for large rooms >= 100 seats or reduceMotion)
  const isLargeRoom = room.rows * room.columns >= 100;
  const [instantMode, setInstantMode] = useState(reduceMotion || isLargeRoom);
  const [populatedCount, setPopulatedCount] = useState<number>(allocations.length);
  const [animating, setAnimating] = useState(false);

  useEffect(() => {
    if (instantMode || reduceMotion) {
      setPopulatedCount(allocations.length);
      setAnimating(false);
      return;
    }
    setPopulatedCount(allocations.length);
    setAnimating(false);
  }, [room.id, allocations.length, instantMode, reduceMotion]);

  const replaySeatFillAnimation = () => {
    if (reduceMotion) {
      setPopulatedCount(allocations.length);
      return;
    }
    setInstantMode(false);
    setPopulatedCount(0);
    setAnimating(true);
  };

  useEffect(() => {
    if (!animating) return;
    if (populatedCount >= allocations.length) {
      setAnimating(false);
      return;
    }
    const stepSize = Math.max(1, Math.ceil(allocations.length / 24));
    const timer = window.setTimeout(() => {
      setPopulatedCount((prev) => Math.min(allocations.length, prev + stepSize));
    }, 45);
    return () => window.clearTimeout(timer);
  }, [animating, populatedCount, allocations.length]);

  const studentMap = useMemo(() => new Map(students.map((s) => [s.id, s])), [students]);
  const courseMap = useMemo(() => new Map(courses.map((c) => [c.id, c])), [courses]);
  const deptMap = useMemo(() => new Map(departments.map((d) => [d.id, d])), [departments]);

  const seatByCoord = useMemo(() => {
    const map = new Map<string, Seat>();
    for (const s of seats) {
      if (s.roomId === room.id) {
        map.set(`${s.row}:${s.column}`, s);
      }
    }
    return map;
  }, [seats, room.id]);

  const sortedAllocations = useMemo(
    () =>
      [...allocations].sort((a, b) => a.row - b.row || a.column - b.column),
    [allocations]
  );

  const visibleAllocations = useMemo(
    () => sortedAllocations.slice(0, populatedCount),
    [sortedAllocations, populatedCount]
  );

  const allocByCoord = useMemo(() => {
    const map = new Map<string, SeatAllocation>();
    for (const a of visibleAllocations) {
      map.set(`${a.row}:${a.column}`, a);
    }
    return map;
  }, [visibleAllocations]);

  const invalidSeatLabels = useMemo(() => {
    const set = new Set<string>();
    if (populatedCount < sortedAllocations.length) return set;
    for (const p of adjacencyAudit.allInvalidPairs) {
      set.add(p.seatALabel);
      set.add(p.seatBLabel);
    }
    return set;
  }, [adjacencyAudit.allInvalidPairs, populatedCount, sortedAllocations.length]);

  const cellW = 78;
  const cellH = 54;
  const gapX = 10;
  const gapY = 12;
  const padX = 28;
  const padY = 48;
  const svgWidth = padX * 2 + room.columns * cellW + Math.max(0, room.columns - 1) * gapX;
  const svgHeight = padY + 24 + room.rows * cellH + Math.max(0, room.rows - 1) * gapY;

  const coordCenter = (row: number, col: number) => ({
    x: padX + (col - 1) * (cellW + gapX) + cellW / 2,
    y: padY + (row - 1) * (cellH + gapY) + cellH / 2,
  });

  const seatRectPos = (row: number, col: number) => ({
    x: padX + (col - 1) * (cellW + gapX),
    y: padY + (row - 1) * (cellH + gapY),
  });

  const trimmedQuery = studentQuery.trim().toLowerCase();

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if ((e.target as HTMLElement).closest('[data-seat-cell="true"]')) return;
    setIsPanning(true);
    panOriginRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      startX: pan.x,
      startY: pan.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!isPanning) return;
    const dx = e.clientX - panOriginRef.current.clientX;
    const dy = e.clientY - panOriginRef.current.clientY;
    setPan({
      x: panOriginRef.current.startX + dx,
      y: panOriginRef.current.startY + dy,
    });
  };

  const handlePointerUp = () => {
    setIsPanning(false);
  };

  const inspectedSeatLabel = selectedSeatLabel ?? hoveredSeatLabel;
  const inspectedSeat = useMemo(() => {
    if (!inspectedSeatLabel) return null;
    for (let r = 1; r <= room.rows; r++) {
      for (let c = 1; c <= room.columns; c++) {
        const rowLetter = r <= 26 ? String.fromCharCode(64 + r) : `R${r}`;
        const fallbackLabel = `${rowLetter}${c}`;
        const seatObj = seatByCoord.get(`${r}:${c}`);
        const label = seatObj?.label ?? fallbackLabel;
        if (label === inspectedSeatLabel) {
          const alloc = allocByCoord.get(`${r}:${c}`);
          const student = alloc ? studentMap.get(alloc.studentId) : undefined;
          const course = alloc ? courseMap.get(alloc.courseId) : undefined;
          const dept = alloc ? deptMap.get(alloc.departmentId) : undefined;
          return {
            seatId: seatObj?.id ?? `${room.id}-r${r}c${c}`,
            label,
            row: r,
            column: c,
            usable: seatObj?.usable ?? true,
            accessible: seatObj?.accessible ?? (room.accessible && r <= 2),
            alloc,
            student,
            course,
            dept,
          };
        }
      }
    }
    return null;
  }, [inspectedSeatLabel, room, seatByCoord, allocByCoord, studentMap, courseMap, deptMap]);

  const animationStageLabel =
    populatedCount === 0
      ? 'Step 1/4 · Empty examination hall ready'
      : populatedCount < sortedAllocations.length
      ? `Step 2/4 · Populating seats (${populatedCount}/${sortedAllocations.length}) with department colors`
      : adjacencyAudit.validationStatus === 'valid'
      ? `Step 4/4 · Validated ${sortedAllocations.length} placements (0 horizontal/vertical adjacency violations)`
      : adjacencyAudit.validationStatus === 'violations-detected'
      ? `Step 4/4 · Audit flagged ${adjacencyAudit.allInvalidPairs.length} adjacent same-department pair(s)`
      : `Step 4/4 · ${sortedAllocations.length} placements rendered (strict adjacency off in policy)`;

  return (
    <div className="space-y-4">
      {/* 2D Toolbar: Search, Department Filter, Highlight Toggles, Zoom/Pan, Seat-Fill Animation */}
      <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg p-3.5 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div className="relative">
            <Search
              className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="text"
              aria-label="Search student roll, name, or seat ID"
              value={studentQuery}
              onChange={(e) => setStudentQuery(e.target.value)}
              placeholder="Search student roll, name, or seat..."
              className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-[#E2E8F0] rounded-md text-[#0B2545]"
            />
          </div>

          <select
            aria-label="Filter seats by department"
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            className="px-3 py-1.5 text-xs bg-white border border-[#E2E8F0] rounded-md text-[#0B2545]"
          >
            <option value="all">All Departments in Room</option>
            {adjacencyAudit.departmentCounts.map((dc) => (
              <option key={dc.departmentId} value={dc.departmentId}>
                {dc.deptCode} — {dc.deptName} ({dc.count})
              </option>
            ))}
          </select>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-pressed={highlightEmpty}
              onClick={() => setHighlightEmpty((v) => !v)}
              className={`px-2.5 py-1.5 text-xs font-medium border rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                highlightEmpty
                  ? 'bg-[#0B2545] text-white border-[#0B2545]'
                  : 'bg-white text-[#0B2545] border-[#E2E8F0] hover:bg-slate-100'
              }`}
            >
              Highlight Empty
            </button>
            <button
              type="button"
              aria-pressed={highlightUnavailable}
              onClick={() => setHighlightUnavailable((v) => !v)}
              className={`px-2.5 py-1.5 text-xs font-medium border rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                highlightUnavailable
                  ? 'bg-[#C0392B] text-white border-[#C0392B]'
                  : 'bg-white text-[#0B2545] border-[#E2E8F0] hover:bg-slate-100'
              }`}
            >
              Highlight Blocked
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label="Zoom out 2D seating grid"
              onClick={() => setZoom((z) => Math.max(0.65, Number((z - 0.15).toFixed(2))))}
            >
              <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
            </Button>
            <span className="font-mono text-xs text-[#0B2545] w-11 text-center tabular-nums">
              {Math.round(zoom * 100)}%
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label="Zoom in 2D seating grid"
              onClick={() => setZoom((z) => Math.min(2, Number((z + 0.15).toFixed(2))))}
            >
              <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label="Reset 2D zoom and pan"
              onClick={() => {
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
            >
              <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
            </Button>
          </div>
        </div>

        {/* Seat-fill animation bar & Department legend */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E2E8F0] text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={sortedAllocations.length === 0 || reduceMotion}
              onClick={replaySeatFillAnimation}
            >
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Replay Seat Fill</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setInstantMode(true);
                setAnimating(false);
                setPopulatedCount(sortedAllocations.length);
              }}
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Instant View</span>
            </Button>
            <span className="text-[11px] font-mono text-[#13315C] tabular-nums">
              {animationStageLabel}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {adjacencyAudit.departmentCounts.map((dc) => {
              const color = getDeptColorSpec(dc.deptCode);
              return (
                <span
                  key={dc.departmentId}
                  className="inline-flex items-center gap-1.5 text-[11px] font-mono text-[#0B2545]"
                >
                  <span
                    className="w-3 h-3 rounded-sm border inline-block"
                    style={{ backgroundColor: color.fill, borderColor: color.stroke }}
                    aria-hidden="true"
                  />
                  <span>
                    {dc.deptCode} ({dc.count})
                  </span>
                </span>
              );
            })}
          </div>
        </div>
      </div>

      {/* Main Split: Interactive SVG Grid + Selected Seat Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-4 gap-4">
        <div className="xl:col-span-3 border border-[#E2E8F0] rounded-lg bg-white overflow-hidden">
          <div className="bg-[#0B2545] text-white px-4 py-2 flex items-center justify-between text-[11px] font-mono">
            <span>INVIGILATOR PODIUM & WHITEBOARD (FRONT OF HALL)</span>
            <span>Drag background to pan · Click any seat to inspect</span>
          </div>

          <div className="overflow-auto bg-[#F8FAFC] p-2">
            <svg
              role="img"
              aria-label={`Interactive 2D seating grid for ${room.code} with ${room.rows} rows and ${room.columns} columns`}
              viewBox={`0 0 ${svgWidth} ${svgHeight}`}
              className={`w-full h-auto min-h-[360px] max-h-[560px] select-none ${
                isPanning ? 'cursor-grabbing' : 'cursor-grab'
              }`}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerLeave={handlePointerUp}
            >
              <g
                transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}
                style={{ transformOrigin: 'center center' }}
              >
                {/* Front indicator bar inside SVG */}
                <rect
                  x={padX}
                  y={14}
                  width={svgWidth - padX * 2}
                  height={20}
                  rx={4}
                  fill="#0B2545"
                />
                <text
                  x={svgWidth / 2}
                  y={28}
                  textAnchor="middle"
                  fill="#FFFFFF"
                  fontSize="10"
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight="600"
                >
                  FRONT · {room.code} ({room.rows} × {room.columns})
                </text>

                {/* Adjacency Violation Connector Lines */}
                {populatedCount >= sortedAllocations.length &&
                  adjacencyAudit.allInvalidPairs.map((pair) => {
                    const p1 = coordCenter(pair.seatARow, pair.seatACol);
                    const p2 = coordCenter(pair.seatBRow, pair.seatBCol);
                    return (
                      <line
                        key={pair.id}
                        x1={p1.x}
                        y1={p1.y}
                        x2={p2.x}
                        y2={p2.y}
                        stroke="#C0392B"
                        strokeWidth={4}
                        strokeDasharray="4 2"
                        opacity={0.85}
                      />
                    );
                  })}

                {/* Individual Seat Cells */}
                {Array.from({ length: room.rows }).map((_, rIdx) => {
                  const rowNum = rIdx + 1;
                  const rowLetter = rowNum <= 26 ? String.fromCharCode(64 + rowNum) : `R${rowNum}`;
                  return Array.from({ length: room.columns }).map((__, cIdx) => {
                    const colNum = cIdx + 1;
                    const seatObj = seatByCoord.get(`${rowNum}:${colNum}`);
                    const label = seatObj?.label ?? `${rowLetter}${colNum}`;
                    const alloc = allocByCoord.get(`${rowNum}:${colNum}`);
                    const pos = seatRectPos(rowNum, colNum);
                    const usable = seatObj?.usable ?? true;
                    const isAccessible = seatObj?.accessible ?? (room.accessible && rowNum <= 2);

                    const student = alloc ? studentMap.get(alloc.studentId) : undefined;
                    const deptCode = alloc ? deptMap.get(alloc.departmentId)?.code ?? '' : '';
                    const courseCode = alloc ? courseMap.get(alloc.courseId)?.code ?? '' : '';
                    const deptColor = deptCode ? getDeptColorSpec(deptCode) : null;

                    const matchesSearch =
                      !trimmedQuery ||
                      label.toLowerCase().includes(trimmedQuery) ||
                      (student?.rollNumber.toLowerCase().includes(trimmedQuery) ?? false) ||
                      (student?.name.toLowerCase().includes(trimmedQuery) ?? false) ||
                      courseCode.toLowerCase().includes(trimmedQuery);

                    const matchesDept =
                      deptFilter === 'all' || alloc?.departmentId === deptFilter;

                    const dimmed =
                      Boolean(trimmedQuery && !matchesSearch) ||
                      (deptFilter !== 'all' && Boolean(alloc) && !matchesDept);

                    const isSelected = selectedSeatLabel === label;
                    const isInvalidPairSeat = invalidSeatLabels.has(label);

                    let fill = '#FFFFFF';
                    let stroke = '#CBD5E1';
                    let strokeWidth = 1.2;

                    if (!usable) {
                      fill = highlightUnavailable ? '#FEE2E2' : '#F1F5F9';
                      stroke = highlightUnavailable ? '#C0392B' : '#94A3B8';
                      strokeWidth = highlightUnavailable ? 2 : 1.2;
                    } else if (alloc && deptColor) {
                      fill = deptColor.fill;
                      stroke = isInvalidPairSeat ? '#C0392B' : deptColor.stroke;
                      strokeWidth = isInvalidPairSeat ? 2.4 : 1.5;
                    } else if (highlightEmpty) {
                      fill = '#FEF9C3';
                      stroke = '#CA8A04';
                      strokeWidth = 2;
                    }

                    if (isSelected) {
                      stroke = '#0B2545';
                      strokeWidth = 2.8;
                    }

                    return (
                      <g
                        key={label}
                        data-seat-cell="true"
                        data-testid={`seat-cell-${label}`}
                        transform={`translate(${pos.x}, ${pos.y})`}
                        opacity={dimmed ? 0.25 : 1}
                        onClick={() => onSelectSeat(label)}
                        onMouseEnter={() => setHoveredSeatLabel(label)}
                        onMouseLeave={() => setHoveredSeatLabel(null)}
                        className="cursor-pointer"
                        role="button"
                        tabIndex={0}
                        aria-label={`Seat ${label}${
                          !usable
                            ? ' (Unavailable)'
                            : alloc && student
                            ? `: ${student.rollNumber} ${student.name}, ${deptCode} ${courseCode}`
                            : ' (Empty)'
                        }`}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onSelectSeat(label);
                          }
                        }}
                      >
                        <rect
                          x={0}
                          y={0}
                          width={cellW}
                          height={cellH}
                          rx={5}
                          fill={fill}
                          stroke={stroke}
                          strokeWidth={strokeWidth}
                          strokeDasharray={!usable ? '3 2' : undefined}
                        />
                        <text
                          x={6}
                          y={14}
                          fontSize="9.5"
                          fontFamily="JetBrains Mono, monospace"
                          fontWeight="700"
                          fill="#0B2545"
                        >
                          {label}
                        </text>

                        {isAccessible && usable && (
                          <text
                            x={cellW - 6}
                            y={14}
                            textAnchor="end"
                            fontSize="8.5"
                            fontFamily="JetBrains Mono, monospace"
                            fontWeight="700"
                            fill="#0F766E"
                          >
                            A11Y
                          </text>
                        )}

                        {!usable ? (
                          <text
                            x={cellW / 2}
                            y={36}
                            textAnchor="middle"
                            fontSize="9"
                            fontFamily="Public Sans, sans-serif"
                            fill="#64748B"
                          >
                            Blocked
                          </text>
                        ) : alloc && student ? (
                          <>
                            <text
                              x={6}
                              y={29}
                              fontSize="9.5"
                              fontFamily="JetBrains Mono, monospace"
                              fontWeight="600"
                              fill={deptColor?.text ?? '#0B2545'}
                            >
                              {deptCode} · {courseCode}
                            </text>
                            <text
                              x={6}
                              y={43}
                              fontSize="9"
                              fontFamily="JetBrains Mono, monospace"
                              fill="#0B2545"
                            >
                              {student.rollNumber}
                            </text>
                            {!isInvalidPairSeat && populatedCount >= sortedAllocations.length && (
                              <circle cx={cellW - 8} cy={41} r={3} fill="#2E8B57" />
                            )}
                            {isInvalidPairSeat && (
                              <text
                                x={cellW - 6}
                                y={44}
                                textAnchor="end"
                                fontSize="9.5"
                                fontWeight="700"
                                fill="#C0392B"
                              >
                                !
                              </text>
                            )}
                          </>
                        ) : (
                          <text
                            x={cellW / 2}
                            y={36}
                            textAnchor="middle"
                            fontSize="9"
                            fontFamily="Public Sans, sans-serif"
                            fill="#94A3B8"
                          >
                            Empty
                          </text>
                        )}
                      </g>
                    );
                  });
                })}
              </g>
            </svg>
          </div>
        </div>

        {/* Side Seat Inspector & Adjacency Audit */}
        <div className="space-y-4">
          <div className="bg-white border border-[#E2E8F0] rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-2">
              <span className="text-xs font-semibold text-[#0B2545] inline-flex items-center gap-1.5">
                <Eye className="w-3.5 h-3.5 text-[#13315C]" aria-hidden="true" />
                <span>Seat Inspector</span>
              </span>
              {inspectedSeat && (
                <span className="font-mono text-xs font-bold text-[#13315C]">
                  {inspectedSeat.label}
                </span>
              )}
            </div>

            {!inspectedSeat ? (
              <p className="text-xs text-[#64748B]">
                Hover or click any seat cell in the 2D grid to inspect student assignment, department, and accessibility attributes.
              </p>
            ) : (
              <div className="space-y-2.5 text-xs">
                <div className="grid grid-cols-2 gap-2 font-mono text-[11px] bg-[#F8FAFC] p-2.5 rounded border border-[#E2E8F0]">
                  <div>
                    <p className="text-[#64748B]">Seat ID</p>
                    <p className="font-semibold text-[#0B2545] truncate">
                      {inspectedSeat.seatId}
                    </p>
                  </div>
                  <div>
                    <p className="text-[#64748B]">Coordinates</p>
                    <p className="font-semibold text-[#0B2545]">
                      Row {inspectedSeat.row}, Col {inspectedSeat.column}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span
                    className={`font-semibold ${
                      inspectedSeat.usable ? 'text-[#2E8B57]' : 'text-[#C0392B]'
                    }`}
                  >
                    {inspectedSeat.usable ? 'Usable Seat' : 'Blocked / Unavailable'}
                  </span>
                  {inspectedSeat.accessible && (
                    <span className="inline-flex items-center gap-1 text-teal-700 font-semibold">
                      <Accessibility className="w-3 h-3" aria-hidden="true" />
                      <span>Accessible Seat</span>
                    </span>
                  )}
                </div>

                {inspectedSeat.alloc && inspectedSeat.student ? (
                  <div className="border-t border-[#E2E8F0] pt-2.5 space-y-1">
                    <p className="font-semibold text-[#0B2545]">
                      {inspectedSeat.student.name}
                    </p>
                    <p className="font-mono text-[#13315C]">
                      {inspectedSeat.student.rollNumber} · {inspectedSeat.dept?.name}
                    </p>
                    <p className="font-mono text-[#64748B]">
                      Exam: {inspectedSeat.course?.code} — {inspectedSeat.course?.title}
                    </p>
                    {inspectedSeat.student.accessibilityNeed !== 'none' && (
                      <p className="text-teal-700 font-medium">
                        Accommodation: {inspectedSeat.student.accessibilityNeed}
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="text-[#64748B] border-t border-[#E2E8F0] pt-2">
                    No student allocated to {inspectedSeat.label} in this slot.
                  </p>
                )}

                {canEditSeatAvailability && onToggleSeatUsable && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="w-full"
                    onClick={() => onToggleSeatUsable(inspectedSeat.seatId)}
                  >
                    <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {inspectedSeat.usable ? 'Mark Seat Unavailable' : 'Restore Seat Availability'}
                    </span>
                  </Button>
                )}
              </div>
            )}
          </div>

          {/* Adjacency & Department Mixing Verification */}
          <div className="bg-white border border-[#E2E8F0] rounded-lg p-4 space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[#0B2545]">
                Department Adjacency Audit
              </span>
              {adjacencyAudit.validationStatus === 'valid' ? (
                <span className="inline-flex items-center gap-1 text-[#2E8B57] font-semibold">
                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Verified</span>
                </span>
              ) : adjacencyAudit.validationStatus === 'violations-detected' ? (
                <span className="inline-flex items-center gap-1 text-[#C0392B] font-semibold">
                  <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{adjacencyAudit.allInvalidPairs.length} Pair(s)</span>
                </span>
              ) : (
                <span className="text-[#64748B] font-mono">
                  {adjacencyAudit.validationStatus === 'empty' ? 'Empty' : 'Rule Off'}
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2 font-mono text-[11px] tabular-nums">
              <div className="p-2 bg-[#F8FAFC] border border-[#E2E8F0] rounded">
                <p className="text-[#64748B]">Horizontal</p>
                <p className="font-semibold text-[#0B2545]">
                  {adjacencyAudit.horizontalViolations.length} conflict(s)
                </p>
              </div>
              <div className="p-2 bg-[#F8FAFC] border border-[#E2E8F0] rounded">
                <p className="text-[#64748B]">Vertical</p>
                <p className="font-semibold text-[#0B2545]">
                  {adjacencyAudit.verticalViolations.length} conflict(s)
                </p>
              </div>
            </div>

            {adjacencyAudit.allInvalidPairs.length > 0 && (
              <div className="max-h-40 overflow-y-auto space-y-1.5 pt-1">
                {adjacencyAudit.allInvalidPairs.slice(0, 12).map((pair) => (
                  <button
                    key={pair.id}
                    type="button"
                    onClick={() => onSelectSeat(pair.seatALabel)}
                    className="w-full text-left px-2.5 py-1.5 border border-red-200 bg-red-50/40 rounded text-[11px] hover:bg-red-50 cursor-pointer"
                  >
                    <div className="flex items-center justify-between font-mono font-semibold text-[#C0392B]">
                      <span>
                        {pair.seatALabel} ↔ {pair.seatBLabel}
                      </span>
                      <span>{pair.direction}</span>
                    </div>
                    <p className="text-[#0B2545] truncate">
                      {pair.departmentName} ({pair.departmentCode})
                    </p>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

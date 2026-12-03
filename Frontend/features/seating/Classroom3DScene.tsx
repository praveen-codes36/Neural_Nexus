import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useThree, type ThreeEvent } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import {
  Accessibility,
  Building2,
  Camera,
  Eye,
  Grid,
  RotateCcw,
  Search,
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
import { getDeptColorSpec } from './seatingColors';
import {
  detectSoftwareWebGL,
  hasWebGLSupport,
  SceneEnvironment,
  WebGLErrorBoundary,
} from './webglUtils';

interface Classroom3DSceneProps {
  room: Room;
  rooms: Room[];
  seats: Seat[];
  allocations: SeatAllocation[];
  students: Student[];
  courses: Course[];
  departments: Department[];
  selectedSeatLabel: string | null;
  onSelectSeat: (seatLabel: string | null) => void;
  onSelectRoom: (roomId: string) => void;
  onSwitchTo2D: () => void;
}

type CameraPreset = 'perspective' | 'top' | 'podium';

interface SeatInstanceRecord {
  index: number;
  label: string;
  row: number;
  column: number;
  x: number;
  z: number;
  usable: boolean;
  accessible: boolean;
  alloc?: SeatAllocation;
  deptHex?: string;
}

function CameraController({
  preset,
  roomWidth,
  roomDepth,
  controlsRef,
  resetSignal,
}: {
  preset: CameraPreset;
  roomWidth: number;
  roomDepth: number;
  controlsRef: React.RefObject<OrbitControlsImpl | null>;
  resetSignal: number;
}) {
  const { camera, invalidate } = useThree();

  useEffect(() => {
    const maxDim = Math.max(roomWidth, roomDepth);
    if (preset === 'top') {
      camera.position.set(0, maxDim * 1.15, 0.01);
    } else if (preset === 'podium') {
      camera.position.set(0, 4.4, -roomDepth / 2 + 1.8);
    } else {
      camera.position.set(roomWidth * 0.62, maxDim * 0.68, roomDepth * 0.72);
    }
    if (controlsRef.current) {
      controlsRef.current.target.set(0, 0.7, 0);
      controlsRef.current.update();
    } else {
      camera.lookAt(0, 0.7, 0);
    }
    invalidate();
  }, [preset, roomWidth, roomDepth, camera, controlsRef, invalidate, resetSignal]);

  return null;
}

function ClassroomHallContents({
  room,
  seatRecords,
  selectedSeatLabel,
  onSelectSeat,
  preset,
  resetSignal,
  isSoftwareGl,
}: {
  room: Room;
  seatRecords: SeatInstanceRecord[];
  selectedSeatLabel: string | null;
  onSelectSeat: (label: string) => void;
  preset: CameraPreset;
  resetSignal: number;
  isSoftwareGl: boolean;
}) {
  const { invalidate } = useThree();
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const desksRef = useRef<THREE.InstancedMesh>(null);
  const chairsRef = useRef<THREE.InstancedMesh>(null);
  const torsoRef = useRef<THREE.InstancedMesh>(null);
  const headRef = useRef<THREE.InstancedMesh>(null);

  const spacingX = 1.65;
  const spacingZ = 1.55;
  const roomWidth = Math.max(12, room.columns * spacingX + 4.4);
  const roomDepth = Math.max(11, room.rows * spacingZ + 5.6);
  const wallHeight = 4.6;

  const occupiedRecords = useMemo(
    () => seatRecords.filter((r) => Boolean(r.alloc) && r.usable),
    [seatRecords]
  );

  // Sync instanced desks & chairs
  useEffect(() => {
    const desks = desksRef.current;
    const chairs = chairsRef.current;
    if (!desks || !chairs) return;

    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    seatRecords.forEach((rec, idx) => {
      // Desk top positioned in front of chair (slightly toward podium at -Z)
      dummy.position.set(rec.x, 0.72, rec.z - 0.25);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      desks.setMatrixAt(idx, dummy.matrix);

      if (!rec.usable) {
        color.set('#CBD5E1');
      } else if (rec.label === selectedSeatLabel) {
        color.set('#F59E0B');
      } else if (rec.accessible) {
        color.set('#CCFBF1');
      } else {
        color.set('#E2D1B5');
      }
      desks.setColorAt(idx, color);

      // Chair positioned slightly behind desk (+Z)
      dummy.position.set(rec.x, 0.44, rec.z + 0.28);
      dummy.updateMatrix();
      chairs.setMatrixAt(idx, dummy.matrix);

      if (!rec.usable) {
        color.set('#94A3B8');
      } else if (rec.accessible) {
        color.set('#0F766E');
      } else {
        color.set('#334155');
      }
      chairs.setColorAt(idx, color);
    });

    desks.instanceMatrix.needsUpdate = true;
    if (desks.instanceColor) desks.instanceColor.needsUpdate = true;
    desks.computeBoundingSphere();

    chairs.instanceMatrix.needsUpdate = true;
    if (chairs.instanceColor) chairs.instanceColor.needsUpdate = true;
    chairs.computeBoundingSphere();

    invalidate();
  }, [seatRecords, selectedSeatLabel, invalidate]);

  // Sync instanced seated student figures
  useEffect(() => {
    const torsos = torsoRef.current;
    const heads = headRef.current;
    if (!torsos || !heads) return;

    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    occupiedRecords.forEach((rec, idx) => {
      dummy.position.set(rec.x, 0.72, rec.z + 0.22);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      torsos.setMatrixAt(idx, dummy.matrix);
      color.set(rec.deptHex ?? '#13315C');
      torsos.setColorAt(idx, color);

      dummy.position.set(rec.x, 1.12, rec.z + 0.22);
      dummy.updateMatrix();
      heads.setMatrixAt(idx, dummy.matrix);
    });

    torsos.instanceMatrix.needsUpdate = true;
    if (torsos.instanceColor) torsos.instanceColor.needsUpdate = true;
    torsos.computeBoundingSphere();

    heads.instanceMatrix.needsUpdate = true;
    heads.computeBoundingSphere();
    invalidate();
  }, [occupiedRecords, invalidate]);

  const selectedRec = useMemo(
    () => seatRecords.find((r) => r.label === selectedSeatLabel) ?? null,
    [seatRecords, selectedSeatLabel]
  );

  const handleDeskClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (typeof e.instanceId === 'number' && seatRecords[e.instanceId]) {
      onSelectSeat(seatRecords[e.instanceId].label);
      invalidate();
    }
  };

  const handleStudentClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    if (typeof e.instanceId === 'number' && occupiedRecords[e.instanceId]) {
      onSelectSeat(occupiedRecords[e.instanceId].label);
      invalidate();
    }
  };

  const beamCount = Math.max(3, Math.ceil(room.rows / 2) + 1);

  return (
    <>
      <SceneEnvironment />
      <color attach="background" args={['#F1F5F9']} />
      <hemisphereLight args={['#F8FAFC', '#CBD5E1', 0.68]} />
      <directionalLight
        position={[roomWidth * 0.5, 14, roomDepth * 0.35]}
        intensity={1.35}
        color="#FFF9F0"
        castShadow={!isSoftwareGl}
        shadow-mapSize={[1024, 1024]}
      />
      <directionalLight position={[-roomWidth * 0.5, 8, -roomDepth * 0.4]} intensity={0.45} color="#DBEAFE" />

      <CameraController
        preset={preset}
        roomWidth={roomWidth}
        roomDepth={roomDepth}
        controlsRef={controlsRef}
        resetSignal={resetSignal}
      />

      {/* Architectural Floor Slab */}
      <mesh position={[0, -0.08, 0]} receiveShadow={!isSoftwareGl}>
        <boxGeometry args={[roomWidth, 0.16, roomDepth]} />
        <meshStandardMaterial color="#E6ECF2" roughness={0.85} metalness={0.05} />
      </mesh>

      {/* Center Aisle Accent Carpet */}
      <mesh position={[0, 0.006, 0.4]} receiveShadow={!isSoftwareGl}>
        <boxGeometry args={[1.1, 0.012, roomDepth - 2.2]} />
        <meshStandardMaterial color="#D5DFEB" roughness={0.9} />
      </mesh>

      {/* Front Wall (behind podium) */}
      <mesh position={[0, wallHeight / 2, -roomDepth / 2]} receiveShadow={!isSoftwareGl}>
        <boxGeometry args={[roomWidth, wallHeight, 0.24]} />
        <meshStandardMaterial color="#F8FAFC" roughness={0.8} />
      </mesh>

      {/* Rear Wall (low cutaway parapet so camera never clips) */}
      <mesh position={[0, 0.75, roomDepth / 2]}>
        <boxGeometry args={[roomWidth, 1.5, 0.22]} />
        <meshStandardMaterial color="#E2E8F0" roughness={0.8} />
      </mesh>

      {/* Left Window Wall */}
      <group position={[-roomWidth / 2, 0, 0]}>
        <mesh position={[0, wallHeight / 2, 0]}>
          <boxGeometry args={[0.24, wallHeight, roomDepth]} />
          <meshStandardMaterial color="#F1F5F9" roughness={0.8} />
        </mesh>
        {[-roomDepth * 0.26, 0, roomDepth * 0.26].map((wz, i) => (
          <group key={i} position={[0.14, 2.35, wz]}>
            <mesh>
              <boxGeometry args={[0.08, 1.7, 2.2]} />
              <meshPhysicalMaterial
                color="#BAE6FD"
                transmission={0.35}
                opacity={0.78}
                transparent
                roughness={0.15}
                metalness={0.05}
              />
            </mesh>
            <mesh position={[0.02, 0, 0]}>
              <boxGeometry args={[0.04, 1.74, 0.08]} />
              <meshStandardMaterial color="#64748B" metalness={0.5} roughness={0.4} />
            </mesh>
          </group>
        ))}
      </group>

      {/* Right Wall with Framed Entry Doors */}
      <group position={[roomWidth / 2, 0, 0]}>
        <mesh position={[0, wallHeight / 2, 0]}>
          <boxGeometry args={[0.24, wallHeight, roomDepth]} />
          <meshStandardMaterial color="#F1F5F9" roughness={0.8} />
        </mesh>
        {/* Accessible Double Door near front-right */}
        <group position={[-0.14, 1.15, -roomDepth / 2 + 2.1]}>
          <mesh>
            <boxGeometry args={[0.09, 2.3, 1.6]} />
            <meshStandardMaterial color="#7C5A3C" roughness={0.65} />
          </mesh>
          <mesh position={[-0.06, 0.05, 0]}>
            <boxGeometry args={[0.04, 0.1, 1.25]} />
            <meshStandardMaterial color="#CBD5E1" metalness={0.75} roughness={0.25} />
          </mesh>
        </group>
      </group>

      {/* Overhead Structural Ceiling Beams */}
      {Array.from({ length: beamCount }).map((_, idx) => {
        const bz = -roomDepth / 2 + 1.2 + idx * ((roomDepth - 2.4) / Math.max(1, beamCount - 1));
        return (
          <mesh key={idx} position={[0, wallHeight - 0.12, bz]}>
            <boxGeometry args={[roomWidth - 0.4, 0.22, 0.22]} />
            <meshStandardMaterial color="#CBD5E1" roughness={0.5} metalness={0.25} />
          </mesh>
        );
      })}

      {/* Front Whiteboard & Invigilator Podium */}
      <group position={[0, 0, -roomDepth / 2 + 1.25]}>
        {/* Whiteboard on front wall */}
        <mesh position={[0, 2.25, -1.1]}>
          <boxGeometry args={[5.4, 1.85, 0.08]} />
          <meshStandardMaterial color="#FFFFFF" roughness={0.25} />
        </mesh>
        <mesh position={[0, 2.25, -1.14]}>
          <boxGeometry args={[5.62, 2.02, 0.05]} />
          <meshStandardMaterial color="#13315C" roughness={0.5} />
        </mesh>

        {/* Raised Podium Platform */}
        <mesh position={[0, 0.1, 0]} receiveShadow={!isSoftwareGl}>
          <boxGeometry args={[3.8, 0.2, 1.5]} />
          <meshStandardMaterial color="#CBD5E1" roughness={0.7} />
        </mesh>

        {/* Invigilator Lectern */}
        <mesh position={[0, 0.72, 0.15]} castShadow={!isSoftwareGl}>
          <boxGeometry args={[1.45, 1.05, 0.72]} />
          <meshStandardMaterial color="#0B2545" roughness={0.45} metalness={0.15} />
        </mesh>
        <mesh position={[0, 1.27, 0.15]}>
          <boxGeometry args={[1.55, 0.06, 0.8]} />
          <meshStandardMaterial color="#B08968" roughness={0.55} />
        </mesh>
      </group>

      {/* Instanced Desks */}
      <instancedMesh
        ref={desksRef}
        args={[undefined, undefined, Math.max(1, seatRecords.length)]}
        castShadow={!isSoftwareGl}
        receiveShadow={!isSoftwareGl}
        frustumCulled={false}
        onClick={handleDeskClick}
      >
        <boxGeometry args={[1.05, 0.08, 0.62]} />
        <meshStandardMaterial roughness={0.55} metalness={0.05} />
      </instancedMesh>

      {/* Instanced Chairs */}
      <instancedMesh
        ref={chairsRef}
        args={[undefined, undefined, Math.max(1, seatRecords.length)]}
        castShadow={!isSoftwareGl}
        receiveShadow={!isSoftwareGl}
        frustumCulled={false}
        onClick={handleDeskClick}
      >
        <boxGeometry args={[0.56, 0.56, 0.52]} />
        <meshStandardMaterial roughness={0.6} metalness={0.15} />
      </instancedMesh>

      {/* Instanced Seated Student Torso Indicators */}
      {occupiedRecords.length > 0 && (
        <instancedMesh
          ref={torsoRef}
          args={[undefined, undefined, occupiedRecords.length]}
          castShadow={!isSoftwareGl}
          frustumCulled={false}
          onClick={handleStudentClick}
        >
          <cylinderGeometry args={[0.2, 0.25, 0.48, 12]} />
          <meshStandardMaterial roughness={0.45} metalness={0.08} />
        </instancedMesh>
      )}

      {/* Instanced Seated Student Heads */}
      {occupiedRecords.length > 0 && (
        <instancedMesh
          ref={headRef}
          args={[undefined, undefined, occupiedRecords.length]}
          castShadow={!isSoftwareGl}
          frustumCulled={false}
          onClick={handleStudentClick}
        >
          <sphereGeometry args={[0.16, 12, 12]} />
          <meshStandardMaterial color="#F1C27D" roughness={0.55} />
        </instancedMesh>
      )}

      {/* Highlighted Selected Seat Beacon Ring */}
      {selectedRec && (
        <group position={[selectedRec.x, 0.03, selectedRec.z]}>
          <mesh rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[0.64, 0.8, 32]} />
            <meshStandardMaterial
              color="#0B2545"
              emissive="#F28C28"
              emissiveIntensity={0.65}
              side={THREE.DoubleSide}
            />
          </mesh>
          <mesh position={[0, 1.55, 0.22]}>
            <octahedronGeometry args={[0.16, 0]} />
            <meshStandardMaterial color="#F28C28" emissive="#F28C28" emissiveIntensity={0.4} />
          </mesh>
        </group>
      )}

      <OrbitControls
        ref={controlsRef}
        makeDefault
        enableDamping={!isSoftwareGl}
        dampingFactor={0.08}
        maxPolarAngle={Math.PI / 2 - 0.04}
        minDistance={4}
        maxDistance={46}
        onChange={() => invalidate()}
      />
    </>
  );
}

export function Classroom3DScene({
  room,
  rooms,
  seats,
  allocations,
  students,
  courses,
  departments,
  selectedSeatLabel,
  onSelectSeat,
  onSelectRoom,
  onSwitchTo2D,
}: Classroom3DSceneProps) {
  const [preset, setPreset] = useState<CameraPreset>('perspective');
  const [resetSignal, setResetSignal] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFloorFilter, setActiveFloorFilter] = useState<number>(room.floor);
  const [contextLost, setContextLost] = useState(false);

  const isSoftwareGl = useMemo(() => detectSoftwareWebGL(), []);
  const webglReady = useMemo(() => hasWebGLSupport(), []);

  useEffect(() => {
    setActiveFloorFilter(room.floor);
  }, [room.floor]);

  const studentMap = useMemo(() => new Map(students.map((s) => [s.id, s])), [students]);
  const courseMap = useMemo(() => new Map(courses.map((c) => [c.id, c])), [courses]);
  const deptMap = useMemo(() => new Map(departments.map((d) => [d.id, d])), [departments]);

  const floorsAvailable = useMemo(
    () => Array.from(new Set(rooms.map((r) => r.floor))).sort((a, b) => a - b),
    [rooms]
  );

  const roomsOnFloor = useMemo(
    () => rooms.filter((r) => r.floor === activeFloorFilter),
    [rooms, activeFloorFilter]
  );

  const seatRecords = useMemo<SeatInstanceRecord[]>(() => {
    const seatByCoord = new Map<string, Seat>();
    for (const s of seats) {
      if (s.roomId === room.id) seatByCoord.set(`${s.row}:${s.column}`, s);
    }
    const allocByCoord = new Map<string, SeatAllocation>();
    for (const a of allocations) {
      if (a.roomId === room.id) allocByCoord.set(`${a.row}:${a.column}`, a);
    }

    const spacingX = 1.65;
    const spacingZ = 1.55;
    const list: SeatInstanceRecord[] = [];
    let index = 0;

    for (let r = 1; r <= room.rows; r++) {
      const rowLetter = r <= 26 ? String.fromCharCode(64 + r) : `R${r}`;
      const z = (r - (room.rows + 1) / 2) * spacingZ + 0.9;
      for (let c = 1; c <= room.columns; c++) {
        const seatObj = seatByCoord.get(`${r}:${c}`);
        const label = seatObj?.label ?? `${rowLetter}${c}`;
        const alloc = allocByCoord.get(`${r}:${c}`);
        const deptCode = alloc ? deptMap.get(alloc.departmentId)?.code ?? '' : '';
        const x = (c - (room.columns + 1) / 2) * spacingX;
        list.push({
          index,
          label,
          row: r,
          column: c,
          x,
          z,
          usable: seatObj?.usable ?? true,
          accessible: seatObj?.accessible ?? (room.accessible && r <= 2),
          alloc,
          deptHex: deptCode ? getDeptColorSpec(deptCode).hex : undefined,
        });
        index++;
      }
    }
    return list;
  }, [room, seats, allocations, deptMap]);

  const handleHighlightSearch = () => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return;
    const found = seatRecords.find((rec) => {
      if (rec.label.toLowerCase() === q) return true;
      if (!rec.alloc) return false;
      const st = studentMap.get(rec.alloc.studentId);
      return (
        st?.rollNumber.toLowerCase().includes(q) ||
        st?.name.toLowerCase().includes(q)
      );
    });
    if (found) {
      onSelectSeat(found.label);
    }
  };

  const selectedDetail = useMemo(() => {
    if (!selectedSeatLabel) return null;
    const rec = seatRecords.find((r) => r.label === selectedSeatLabel);
    if (!rec) return null;
    const student = rec.alloc ? studentMap.get(rec.alloc.studentId) : undefined;
    const course = rec.alloc ? courseMap.get(rec.alloc.courseId) : undefined;
    const dept = rec.alloc ? deptMap.get(rec.alloc.departmentId) : undefined;
    return { rec, student, course, dept };
  }, [selectedSeatLabel, seatRecords, studentMap, courseMap, deptMap]);

  if (!webglReady || contextLost) {
    return (
      <div className="border border-[#E2E8F0] rounded-lg bg-[#F8FAFC] p-8 text-center space-y-3">
        <Building2 className="w-7 h-7 text-[#13315C] mx-auto" aria-hidden="true" />
        <h3 className="text-sm font-semibold text-[#0B2545]">
          2D Accessible Hall Plan Recommended
        </h3>
        <p className="text-xs text-[#64748B] max-w-md mx-auto">
          WebGL rendering context is unavailable or was lost in this browser session. Use the full 2D SVG Seating Grid for crisp seat-level inspection.
        </p>
        <Button type="button" variant="primary" size="sm" onClick={onSwitchTo2D}>
          <Grid className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Switch to 2D Grid</span>
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Control Bar (Solid surface, outside WebGL canvas) */}
      <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-semibold text-[#64748B] uppercase tracking-wider mr-1">
            Floor
          </span>
          {floorsAvailable.map((fl) => (
            <button
              key={fl}
              type="button"
              onClick={() => {
                setActiveFloorFilter(fl);
                const firstOnFloor = rooms.find((r) => r.floor === fl);
                if (firstOnFloor && firstOnFloor.id !== room.id) {
                  onSelectRoom(firstOnFloor.id);
                }
              }}
              className={`px-2.5 py-1 text-xs font-mono font-semibold rounded border cursor-pointer ${
                activeFloorFilter === fl
                  ? 'bg-[#0B2545] text-white border-[#0B2545]'
                  : 'bg-white text-[#0B2545] border-[#E2E8F0] hover:bg-slate-100'
              }`}
            >
              F{fl}
            </button>
          ))}
          <span className="text-[#CBD5E1] mx-1">|</span>
          {roomsOnFloor.map((rm) => (
            <button
              key={rm.id}
              type="button"
              onClick={() => onSelectRoom(rm.id)}
              className={`px-2.5 py-1 text-xs font-mono rounded border cursor-pointer ${
                rm.id === room.id
                  ? 'bg-[#13315C] text-white border-[#13315C] font-semibold'
                  : 'bg-white text-[#0B2545] border-[#E2E8F0] hover:bg-slate-100'
              }`}
            >
              {rm.code}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-[#64748B] absolute left-2.5 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="text"
                aria-label="Highlight student or seat in 3D hall"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleHighlightSearch();
                }}
                placeholder="Locate roll or seat (e.g. A1)..."
                className="pl-7 pr-2.5 py-1 text-xs bg-white border border-[#E2E8F0] rounded text-[#0B2545] w-48"
              />
            </div>
            <Button type="button" variant="outline" size="sm" onClick={handleHighlightSearch}>
              Locate
            </Button>
          </div>

          <div className="inline-flex border border-[#E2E8F0] rounded bg-white overflow-hidden">
            {(
              [
                ['perspective', '3D Angle'],
                ['top', 'Top Plan'],
                ['podium', 'Podium View'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setPreset(id)}
                className={`px-2.5 py-1 text-xs font-medium cursor-pointer ${
                  preset === id
                    ? 'bg-[#0B2545] text-white'
                    : 'text-[#0B2545] hover:bg-slate-100'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setPreset('perspective');
              setResetSignal((n) => n + 1);
            }}
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Reset</span>
          </Button>
        </div>
      </div>

      {/* 3D Viewport + Side Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-4 gap-4">
        <div className="xl:col-span-3 border border-[#E2E8F0] rounded-lg overflow-hidden bg-[#F1F5F9]">
          <div className="bg-[#0B2545] text-white px-4 py-2 flex items-center justify-between text-[11px] font-mono">
            <span className="inline-flex items-center gap-1.5">
              <Camera className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                3D HALL · {room.code} ({room.rows}×{room.columns} · {allocations.length} seated)
              </span>
            </span>
            <span>Drag to orbit · Scroll to zoom · Click any desk or candidate</span>
          </div>

          <WebGLErrorBoundary
            onFallbackTo2D={onSwitchTo2D}
            title="3D Classroom Renderer Fallback"
          >
            <div className="h-[460px] w-full" data-testid="classroom-3d-canvas-wrap">
              <Canvas
                frameloop="demand"
                dpr={isSoftwareGl ? 1 : [1, 2]}
                shadows={!isSoftwareGl}
                camera={{ fov: 44, near: 0.2, far: 180, position: [14, 11, 14] }}
                gl={{
                  antialias: !isSoftwareGl,
                  powerPreference: 'high-performance',
                  toneMapping: THREE.ACESFilmicToneMapping,
                  toneMappingExposure: 1.05,
                }}
                onCreated={({ gl }) => {
                  gl.domElement.addEventListener('webglcontextlost', (ev) => {
                    ev.preventDefault();
                    setContextLost(true);
                  });
                }}
              >
                <ClassroomHallContents
                  room={room}
                  seatRecords={seatRecords}
                  selectedSeatLabel={selectedSeatLabel}
                  onSelectSeat={(lbl) => onSelectSeat(lbl)}
                  preset={preset}
                  resetSignal={resetSignal}
                  isSoftwareGl={isSoftwareGl}
                />
              </Canvas>
            </div>
          </WebGLErrorBoundary>
        </div>

        {/* 3D Side Inspector */}
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-4 space-y-3 text-xs">
          <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-2">
            <span className="font-semibold text-[#0B2545] inline-flex items-center gap-1.5">
              <Eye className="w-3.5 h-3.5 text-[#13315C]" aria-hidden="true" />
              <span>3D Seat Selection</span>
            </span>
            {selectedDetail && (
              <span className="font-mono font-bold text-[#13315C]">
                {selectedDetail.rec.label}
              </span>
            )}
          </div>

          {!selectedDetail ? (
            <p className="text-[#64748B]">
              Click a desk or seated candidate inside the 3D classroom, or search a student roll number above, to highlight their position and inspect assignment details.
            </p>
          ) : (
            <div className="space-y-2.5">
              <div className="p-2.5 bg-[#F8FAFC] border border-[#E2E8F0] rounded font-mono text-[11px] space-y-1">
                <p className="text-[#0B2545] font-semibold">
                  Seat {selectedDetail.rec.label} · Row {selectedDetail.rec.row}, Col{' '}
                  {selectedDetail.rec.column}
                </p>
                <p className="text-[#64748B]">
                  {selectedDetail.rec.usable ? 'Usable Desk' : 'Blocked / Unavailable'}
                </p>
                {selectedDetail.rec.accessible && (
                  <p className="text-teal-700 font-semibold inline-flex items-center gap-1">
                    <Accessibility className="w-3 h-3" aria-hidden="true" />
                    <span>Accessible Front-Zone Seat</span>
                  </p>
                )}
              </div>

              {selectedDetail.rec.alloc && selectedDetail.student ? (
                <div className="space-y-1 pt-1 border-t border-[#E2E8F0]">
                  <p className="font-semibold text-[#0B2545] text-sm">
                    {selectedDetail.student.name}
                  </p>
                  <p className="font-mono text-[#13315C]">
                    {selectedDetail.student.rollNumber}
                  </p>
                  <p className="text-[#64748B]">
                    {selectedDetail.dept?.name} ({selectedDetail.dept?.code})
                  </p>
                  <p className="font-mono text-[#0B2545] pt-1">
                    {selectedDetail.course?.code} — {selectedDetail.course?.title}
                  </p>
                </div>
              ) : (
                <p className="text-[#64748B]">
                  No candidate seated at {selectedDetail.rec.label} in the active slot.
                </p>
              )}
            </div>
          )}

          <div className="pt-3 border-t border-[#E2E8F0] space-y-1.5 text-[11px] text-[#64748B]">
            <p className="font-semibold text-[#0B2545]">3D Visual Key</p>
            <p>Teal chairs indicate accessible front-zone desks.</p>
            <p>Candidate torso colors match their academic department.</p>
            <p>Orange beacon ring highlights the active selected seat.</p>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-full"
            onClick={onSwitchTo2D}
          >
            <Grid className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Inspect in 2D SVG Grid</span>
          </Button>
        </div>
      </div>
    </div>
  );
}

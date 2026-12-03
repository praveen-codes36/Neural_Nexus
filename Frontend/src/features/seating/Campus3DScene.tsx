import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import {
  Accessibility,
  Building2,
  Grid,
  HeartPulse,
  Layers,
  RotateCcw,
} from 'lucide-react';
import { Button } from '../../components/ui/Button';
import type { RoomOverviewSummary } from '../../utils/seatingAnalysisLogic';
import {
  detectSoftwareWebGL,
  hasWebGLSupport,
  SceneEnvironment,
  WebGLErrorBoundary,
} from './webglUtils';

interface Campus3DSceneProps {
  summaries: RoomOverviewSummary[];
  selectedRoomId: string;
  onSelectRoom: (roomId: string) => void;
  onInspectIn2D: (roomId: string) => void;
  onInspectIn3DRoom: (roomId: string) => void;
}

function CampusCameraController({
  resetSignal,
  controlsRef,
}: {
  resetSignal: number;
  controlsRef: React.RefObject<OrbitControlsImpl | null>;
}) {
  const { camera, invalidate } = useThree();

  useEffect(() => {
    camera.position.set(14.5, 11.5, 16.5);
    if (controlsRef.current) {
      controlsRef.current.target.set(0, 3.2, 0);
      controlsRef.current.update();
    } else {
      camera.lookAt(0, 3.2, 0);
    }
    invalidate();
  }, [camera, controlsRef, invalidate, resetSignal]);

  return null;
}

function CampusBuildingContents({
  summaries,
  selectedRoomId,
  floorFilter,
  exploded,
  onSelectRoom,
  resetSignal,
  isSoftwareGl,
}: {
  summaries: RoomOverviewSummary[];
  selectedRoomId: string;
  floorFilter: number | 'all';
  exploded: boolean;
  onSelectRoom: (roomId: string) => void;
  resetSignal: number;
  isSoftwareGl: boolean;
}) {
  const { invalidate } = useThree();
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const floorHeight = exploded ? 3.8 : 2.75;

  const floors = useMemo(
    () => Array.from(new Set(summaries.map((s) => s.room.floor))).sort((a, b) => a - b),
    [summaries]
  );

  const visibleFloors = useMemo(
    () => (floorFilter === 'all' ? floors : floors.filter((f) => f === floorFilter)),
    [floors, floorFilter]
  );

  return (
    <>
      <SceneEnvironment />
      <color attach="background" args={['#EEF2F7']} />
      <hemisphereLight args={['#F8FAFC', '#CBD5E1', 0.72]} />
      <directionalLight
        position={[14, 22, 16]}
        intensity={1.35}
        color="#FFF9F0"
        castShadow={!isSoftwareGl}
        shadow-mapSize={[1024, 1024]}
      />
      <directionalLight position={[-12, 10, -10]} intensity={0.45} color="#DBEAFE" />

      <CampusCameraController resetSignal={resetSignal} controlsRef={controlsRef} />

      {/* Ground Campus Plaza */}
      <mesh position={[0, -0.15, 0]} receiveShadow={!isSoftwareGl}>
        <boxGeometry args={[22, 0.3, 14]} />
        <meshStandardMaterial color="#DCE4EE" roughness={0.9} />
      </mesh>

      {/* Ground-Level Accessible South Porch Ramp */}
      <group position={[0, 0.08, 4.95]}>
        <mesh position={[0, 0, 0]} rotation={[0.14, 0, 0]} receiveShadow={!isSoftwareGl}>
          <boxGeometry args={[3.4, 0.14, 2.2]} />
          <meshStandardMaterial color="#0F766E" roughness={0.65} />
        </mesh>
        <mesh position={[-1.6, 0.45, 0]}>
          <boxGeometry args={[0.08, 0.85, 2.2]} />
          <meshStandardMaterial color="#CBD5E1" metalness={0.5} roughness={0.3} />
        </mesh>
        <mesh position={[1.6, 0.45, 0]}>
          <boxGeometry args={[0.08, 0.85, 2.2]} />
          <meshStandardMaterial color="#CBD5E1" metalness={0.5} roughness={0.3} />
        </mesh>
      </group>

      {/* Central Elevator Core Shaft */}
      <mesh position={[0, (floors.length * floorHeight) / 2, -2.5]}>
        <boxGeometry args={[1.65, floors.length * floorHeight + 0.6, 1.65]} />
        <meshPhysicalMaterial
          color="#94A3B8"
          transparent
          opacity={0.28}
          roughness={0.2}
          metalness={0.15}
        />
      </mesh>

      {/* Structural Corner Steel Columns */}
      {[
        [-8.6, -3.5],
        [8.6, -3.5],
        [-8.6, 3.5],
        [8.6, 3.5],
      ].map(([cx, cz], idx) => (
        <mesh
          key={idx}
          position={[cx, (floors.length * floorHeight) / 2, cz]}
        >
          <boxGeometry args={[0.26, floors.length * floorHeight + 0.2, 0.26]} />
          <meshStandardMaterial color="#475569" metalness={0.65} roughness={0.35} />
        </mesh>
      ))}

      {/* Floor Slabs & Room Volumes */}
      {visibleFloors.map((floorNum) => {
        const yBase = (floorNum - 1) * floorHeight;
        const roomsOnFloor = summaries.filter((s) => s.room.floor === floorNum);

        return (
          <group key={floorNum} position={[0, yBase, 0]}>
            {/* Floor Deck */}
            <mesh position={[0, 0.08, 0]} receiveShadow={!isSoftwareGl}>
              <boxGeometry args={[17.8, 0.16, 7.6]} />
              <meshStandardMaterial color="#F8FAFC" roughness={0.75} metalness={0.08} />
            </mesh>

            {/* Corridor Strip */}
            <mesh position={[0, 0.17, 1.9]}>
              <boxGeometry args={[16.8, 0.02, 1.1]} />
              <meshStandardMaterial color="#CBD5E1" roughness={0.85} />
            </mesh>

            {/* Individual Room Volumes */}
            {roomsOnFloor.map((item) => {
              const { room } = item;
              const isSelected = room.id === selectedRoomId;
              const xPos =
                room.wing === 'West' ? -5.1 : room.wing === 'East' ? 5.1 : 0;
              const zPos = room.wing === 'Center' ? 0.35 : -0.45;
              const width = room.wing === 'Center' ? 3.2 : 6.0;
              const depth = room.wing === 'Center' ? 2.8 : 4.2;
              const maxBoxHeight = 1.95;

              const fillRatio = Math.max(0.08, Math.min(1, item.utilizationPercent / 100));
              const fillColor =
                item.utilizationPercent >= 95
                  ? '#F28C28'
                  : item.allocatedStudents > 0
                  ? '#13315C'
                  : '#94A3B8';

              const shellTint = room.isSickRoom
                ? '#FEF3C7'
                : room.accessible
                ? '#CCFBF1'
                : '#E2E8F0';

              const borderTint = isSelected
                ? '#0B2545'
                : room.isSickRoom
                ? '#B45309'
                : room.accessible
                ? '#0F766E'
                : '#64748B';

              return (
                <group
                  key={room.id}
                  position={[xPos, 0.16, zPos]}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectRoom(room.id);
                    invalidate();
                  }}
                >
                  {/* Translucent Outer Architectural Envelope */}
                  <mesh position={[0, maxBoxHeight / 2, 0]}>
                    <boxGeometry args={[width, maxBoxHeight, depth]} />
                    <meshPhysicalMaterial
                      color={shellTint}
                      transparent
                      opacity={isSelected ? 0.42 : 0.25}
                      roughness={0.2}
                    />
                  </mesh>

                  {/* Occupancy Core Volume proportional to utilization */}
                  <mesh
                    position={[0, (maxBoxHeight * fillRatio) / 2, 0]}
                    castShadow={!isSoftwareGl}
                  >
                    <boxGeometry
                      args={[width - 0.55, maxBoxHeight * fillRatio, depth - 0.55]}
                    />
                    <meshStandardMaterial
                      color={fillColor}
                      roughness={0.45}
                      metalness={0.12}
                    />
                  </mesh>

                  {/* Base Highlight Perimeter Plate */}
                  <mesh position={[0, 0.03, 0]}>
                    <boxGeometry args={[width + 0.18, 0.06, depth + 0.18]} />
                    <meshStandardMaterial
                      color={borderTint}
                      emissive={isSelected ? '#F28C28' : '#000000'}
                      emissiveIntensity={isSelected ? 0.45 : 0}
                    />
                  </mesh>
                </group>
              );
            })}
          </group>
        );
      })}

      <OrbitControls
        ref={controlsRef}
        makeDefault
        enableDamping={!isSoftwareGl}
        dampingFactor={0.08}
        maxPolarAngle={Math.PI / 2 - 0.04}
        minDistance={8}
        maxDistance={38}
        onChange={() => invalidate()}
      />
    </>
  );
}

export function Campus3DScene({
  summaries,
  selectedRoomId,
  onSelectRoom,
  onInspectIn2D,
  onInspectIn3DRoom,
}: Campus3DSceneProps) {
  const [floorFilter, setFloorFilter] = useState<number | 'all'>('all');
  const [exploded, setExploded] = useState(false);
  const [resetSignal, setResetSignal] = useState(0);
  const [contextLost, setContextLost] = useState(false);

  const isSoftwareGl = useMemo(() => detectSoftwareWebGL(), []);
  const webglReady = useMemo(() => hasWebGLSupport(), []);

  const floors = useMemo(
    () => Array.from(new Set(summaries.map((s) => s.room.floor))).sort((a, b) => a - b),
    [summaries]
  );

  const selectedSummary = useMemo(
    () => summaries.find((s) => s.room.id === selectedRoomId) ?? summaries[0],
    [summaries, selectedRoomId]
  );

  if (!webglReady || contextLost) {
    return (
      <div className="border border-[#E2E8F0] rounded-lg bg-[#F8FAFC] p-8 text-center space-y-3">
        <Building2 className="w-7 h-7 text-[#13315C] mx-auto" aria-hidden="true" />
        <h3 className="text-sm font-semibold text-[#0B2545]">
          Campus 2D Overview Active
        </h3>
        <p className="text-xs text-[#64748B] max-w-md mx-auto">
          WebGL rendering context is unavailable or interrupted. Use the Room Overview cards and 2D Seating Grid for complete floor and room inspection.
        </p>
        {selectedSummary && (
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => onInspectIn2D(selectedSummary.room.id)}
          >
            Inspect {selectedSummary.room.code} in 2D Grid
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Toolbar */}
      <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-semibold text-[#64748B] uppercase tracking-wider mr-1">
            Campus Floors
          </span>
          <button
            type="button"
            onClick={() => setFloorFilter('all')}
            className={`px-2.5 py-1 text-xs font-mono font-semibold rounded border cursor-pointer ${
              floorFilter === 'all'
                ? 'bg-[#0B2545] text-white border-[#0B2545]'
                : 'bg-white text-[#0B2545] border-[#E2E8F0] hover:bg-slate-100'
            }`}
          >
            All ({floors.length})
          </button>
          {floors.map((fl) => (
            <button
              key={fl}
              type="button"
              onClick={() => setFloorFilter(fl)}
              className={`px-2.5 py-1 text-xs font-mono font-semibold rounded border cursor-pointer ${
                floorFilter === fl
                  ? 'bg-[#0B2545] text-white border-[#0B2545]'
                  : 'bg-white text-[#0B2545] border-[#E2E8F0] hover:bg-slate-100'
              }`}
            >
              Floor {fl}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-pressed={exploded}
            onClick={() => setExploded((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border cursor-pointer ${
              exploded
                ? 'bg-[#13315C] text-white border-[#13315C]'
                : 'bg-white text-[#0B2545] border-[#E2E8F0] hover:bg-slate-100'
            }`}
          >
            <Layers className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{exploded ? 'Stacked Floors' : 'Explode Floors'}</span>
          </button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setResetSignal((n) => n + 1)}
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Reset View</span>
          </Button>
        </div>
      </div>

      {/* 3D Building Canvas + Detailed Side Room Panel */}
      <div className="grid grid-cols-1 xl:grid-cols-4 gap-4">
        <div className="xl:col-span-3 border border-[#E2E8F0] rounded-lg overflow-hidden bg-[#EEF2F7]">
          <div className="bg-[#0B2545] text-white px-4 py-2 flex items-center justify-between text-[11px] font-mono">
            <span>
              CENTRAL EXAMINATION COMPLEX · {summaries.length} HALLS ACROSS {floors.length} FLOORS
            </span>
            <span>Click any 3D room block to open details · Drag to orbit</span>
          </div>

          <WebGLErrorBoundary
            onFallbackTo2D={() =>
              selectedSummary && onInspectIn2D(selectedSummary.room.id)
            }
            title="3D Campus Renderer Fallback"
          >
            <div className="h-[460px] w-full" data-testid="campus-3d-canvas-wrap">
              <Canvas
                frameloop="demand"
                dpr={isSoftwareGl ? 1 : [1, 2]}
                shadows={!isSoftwareGl}
                camera={{ fov: 42, near: 0.2, far: 180, position: [14.5, 11.5, 16.5] }}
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
                <CampusBuildingContents
                  summaries={summaries}
                  selectedRoomId={selectedRoomId}
                  floorFilter={floorFilter}
                  exploded={exploded}
                  onSelectRoom={onSelectRoom}
                  resetSignal={resetSignal}
                  isSoftwareGl={isSoftwareGl}
                />
              </Canvas>
            </div>
          </WebGLErrorBoundary>
        </div>

        {/* Detailed Side Panel for Clicked 3D Room */}
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-4 space-y-3 text-xs">
          <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-2">
            <span className="font-semibold text-[#0B2545] inline-flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-[#13315C]" aria-hidden="true" />
              <span>Building Room Detail</span>
            </span>
            {selectedSummary && (
              <span className="font-mono font-bold text-[#13315C]">
                {selectedSummary.room.code}
              </span>
            )}
          </div>

          {selectedSummary && (
            <div className="space-y-3">
              <div>
                <p className="text-sm font-semibold text-[#0B2545]">
                  {selectedSummary.room.name}
                </p>
                <p className="text-[#64748B]">
                  {selectedSummary.room.building} · Floor {selectedSummary.room.floor} ·{' '}
                  {selectedSummary.room.wing} Wing
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2 font-mono text-[11px] bg-[#F8FAFC] p-2.5 rounded border border-[#E2E8F0] tabular-nums">
                <div>
                  <p className="text-[#64748B]">Capacity</p>
                  <p className="font-semibold text-[#0B2545]">
                    {selectedSummary.totalCapacity} seats
                  </p>
                </div>
                <div>
                  <p className="text-[#64748B]">Seated (Slot)</p>
                  <p className="font-semibold text-[#0B2545]">
                    {selectedSummary.allocatedStudents} ({selectedSummary.utilizationPercent}%)
                  </p>
                </div>
                <div>
                  <p className="text-[#64748B]">Available</p>
                  <p className="font-semibold text-[#2E8B57]">
                    {selectedSummary.availableSeats} free
                  </p>
                </div>
                <div>
                  <p className="text-[#64748B]">Grid Size</p>
                  <p className="font-semibold text-[#0B2545]">
                    {selectedSummary.room.rows} × {selectedSummary.room.columns}
                  </p>
                </div>
              </div>

              <div className="space-y-1">
                {selectedSummary.room.accessible && (
                  <p className="inline-flex items-center gap-1.5 text-teal-700 font-semibold">
                    <Accessibility className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Accessible Hall (Floor {selectedSummary.room.floor})</span>
                  </p>
                )}
                {selectedSummary.room.isSickRoom && (
                  <p className="inline-flex items-center gap-1.5 text-[#B45309] font-semibold">
                    <HeartPulse className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Designated Medical Isolation Room</span>
                  </p>
                )}
              </div>

              <div className="border-t border-[#E2E8F0] pt-2">
                <p className="text-[#64748B] font-medium">Assigned Exams in Slot</p>
                <p className="font-mono text-[#0B2545] mt-0.5">
                  {selectedSummary.assignedCourseCodes.length > 0
                    ? selectedSummary.assignedCourseCodes.join(', ')
                    : 'No exams assigned in active slot'}
                </p>
              </div>

              {/* Quick clickable room list */}
              <div className="border-t border-[#E2E8F0] pt-2 space-y-1">
                <p className="text-[11px] font-semibold text-[#64748B]">Jump to Room</p>
                <div className="flex flex-wrap gap-1.5">
                  {summaries.map((s) => (
                    <button
                      key={s.room.id}
                      type="button"
                      onClick={() => onSelectRoom(s.room.id)}
                      className={`px-2 py-0.5 rounded text-[11px] font-mono border cursor-pointer ${
                        s.room.id === selectedSummary.room.id
                          ? 'bg-[#0B2545] text-white border-[#0B2545]'
                          : 'bg-white text-[#0B2545] border-[#E2E8F0] hover:bg-slate-100'
                      }`}
                    >
                      {s.room.code}
                    </button>
                  ))}
                </div>
              </div>

              <div className="pt-2 space-y-2">
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  className="w-full"
                  onClick={() => onInspectIn2D(selectedSummary.room.id)}
                >
                  <Grid className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Inspect {selectedSummary.room.code} in 2D Grid</span>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="w-full"
                  onClick={() => onInspectIn3DRoom(selectedSummary.room.id)}
                >
                  <span>Enter {selectedSummary.room.code} 3D Classroom</span>
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

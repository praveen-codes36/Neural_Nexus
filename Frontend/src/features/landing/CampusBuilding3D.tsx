import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { Room } from '../../types/domain';

interface CampusBuilding3DProps {
  rooms: Room[];
  selectedRoomId: string | null;
  onSelectRoom: (room: Room) => void;
  onHoverRoom: (room: Room | null) => void;
  activeFloorFilter: number | 'all';
  isSoftwareGl: boolean;
}

interface RoomGeometrySpec {
  room: Room;
  position: [number, number, number];
  size: [number, number, number];
}

function getRoomLayout(rooms: Room[]): RoomGeometrySpec[] {
  const specs: RoomGeometrySpec[] = [];
  const floorHeight = 2.6;
  const floorBaseOffset = 1.45;

  const floors = [1, 2, 3];
  for (const floor of floors) {
    const y = (floor - 1) * floorHeight + floorBaseOffset;
    const floorRooms = rooms.filter((r) => r.floor === floor);
    for (const room of floorRooms) {
      if (room.isSickRoom) {
        specs.push({
          room,
          position: [0, y, 2.2],
          size: [3.2, 2.1, 2.6],
        });
      } else if (room.wing === 'West') {
        specs.push({
          room,
          position: [-5.2, y, 0],
          size: [6.0, 2.1, 5.4],
        });
      } else if (room.wing === 'East') {
        specs.push({
          room,
          position: [5.2, y, 0],
          size: [6.0, 2.1, 5.4],
        });
      } else {
        specs.push({
          room,
          position: [0, y, -1.5],
          size: [3.8, 2.1, 3.2],
        });
      }
    }
  }
  return specs;
}

function SceneEnvironment({ isSoftwareGl }: { isSoftwareGl: boolean }) {
  const { gl, scene } = useThree();

  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const env = new RoomEnvironment();
    const rt = pmrem.fromScene(env, 0.04);
    scene.environment = rt.texture;
    scene.fog = new THREE.Fog('#EEF2F7', 30, 80);

    return () => {
      scene.environment = null;
      rt.dispose();
      env.dispose();
      pmrem.dispose();
    };
  }, [gl, scene, isSoftwareGl]);

  return null;
}

function InstancedCampusTrees() {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const trunkRef = useRef<THREE.InstancedMesh>(null);

  const treeCoords = useMemo(
    () => [
      [-13.5, -6.5],
      [-14.2, 1.5],
      [-12.8, 7.2],
      [13.5, -6.0],
      [14.0, 2.2],
      [12.5, 7.4],
      [-7.5, -9.2],
      [7.8, -9.0],
    ],
    []
  );

  useEffect(() => {
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    treeCoords.forEach(([x, z], i) => {
      const scale = 0.85 + ((i * 17) % 30) / 100;
      if (trunkRef.current) {
        dummy.position.set(x, 0.7 * scale, z);
        dummy.scale.set(scale, scale, scale);
        dummy.updateMatrix();
        trunkRef.current.setMatrixAt(i, dummy.matrix);
      }
      if (meshRef.current) {
        dummy.position.set(x, 1.95 * scale, z);
        dummy.scale.set(scale, scale * 1.1, scale);
        dummy.updateMatrix();
        meshRef.current.setMatrixAt(i, dummy.matrix);
        color.setHSL(0.39, 0.36, 0.32 + (i % 3) * 0.04);
        meshRef.current.setColorAt(i, color);
      }
    });

    if (trunkRef.current) {
      trunkRef.current.instanceMatrix.needsUpdate = true;
      trunkRef.current.computeBoundingSphere();
    }
    if (meshRef.current) {
      meshRef.current.instanceMatrix.needsUpdate = true;
      if (meshRef.current.instanceColor) meshRef.current.instanceColor.needsUpdate = true;
      meshRef.current.computeBoundingSphere();
    }
  }, [treeCoords]);

  return (
    <group>
      <instancedMesh ref={trunkRef} args={[undefined, undefined, treeCoords.length]}>
        <cylinderGeometry args={[0.14, 0.2, 1.4, 8]} />
        <meshStandardMaterial color="#5C4033" roughness={0.9} metalness={0.05} />
      </instancedMesh>
      <instancedMesh ref={meshRef} args={[undefined, undefined, treeCoords.length]}>
        <dodecahedronGeometry args={[1.05, 1]} />
        <meshStandardMaterial color="#ffffff" roughness={0.82} metalness={0.02} />
      </instancedMesh>
    </group>
  );
}

function InstancedDesks({ specs }: { specs: RoomGeometrySpec[] }) {
  const deskRef = useRef<THREE.InstancedMesh>(null);

  const deskTransforms = useMemo(() => {
    const list: Array<{ x: number; y: number; z: number }> = [];
    for (const spec of specs) {
      const cols = spec.room.isSickRoom ? 3 : 5;
      const rows = spec.room.isSickRoom ? 2 : 4;
      const [rx, ry, rz] = spec.position;
      const [w, h, d] = spec.size;
      const floorY = ry - h / 2 + 0.16;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const dx = rx - w * 0.34 + (c / Math.max(1, cols - 1)) * (w * 0.68);
          const dz = rz - d * 0.32 + (r / Math.max(1, rows - 1)) * (d * 0.64);
          list.push({ x: dx, y: floorY, z: dz });
        }
      }
    }
    return list;
  }, [specs]);

  useEffect(() => {
    if (!deskRef.current) return;
    const dummy = new THREE.Object3D();
    deskTransforms.forEach((t, idx) => {
      dummy.position.set(t.x, t.y, t.z);
      dummy.updateMatrix();
      deskRef.current!.setMatrixAt(idx, dummy.matrix);
    });
    deskRef.current.instanceMatrix.needsUpdate = true;
    deskRef.current.computeBoundingSphere();
  }, [deskTransforms]);

  return (
    <instancedMesh ref={deskRef} args={[undefined, undefined, deskTransforms.length]}>
      <boxGeometry args={[0.52, 0.28, 0.34]} />
      <meshStandardMaterial color="#CBD5E1" roughness={0.65} metalness={0.15} />
    </instancedMesh>
  );
}

function InteractiveRoomBlock({
  spec,
  index,
  isSelected,
  isHovered,
  dimmed,
  isSoftwareGl,
  onSelect,
  onHover,
}: {
  spec: RoomGeometrySpec;
  index: number;
  isSelected: boolean;
  isHovered: boolean;
  dimmed: boolean;
  isSoftwareGl: boolean;
  onSelect: () => void;
  onHover: (hovering: boolean) => void;
}) {
  const matRef = useRef<THREE.MeshStandardMaterial>(null);
  const { room, position, size } = spec;

  const baseColor = room.isSickRoom
    ? '#F28C28'
    : room.accessible
      ? '#0D9488'
      : '#1D4ED8';

  useFrame(({ clock }) => {
    if (isSoftwareGl || !matRef.current) return;
    const t = clock.getElapsedTime();
    const revealThreshold = index * 0.45;
    const revealed = t > revealThreshold ? 1 : Math.max(0.15, t / Math.max(0.1, revealThreshold));

    if (room.isSickRoom) {
      const pulse = 0.28 + Math.sin(t * 2.6) * 0.14;
      matRef.current.emissiveIntensity = isSelected || isHovered ? 0.65 : pulse;
    } else {
      const wave = 0.16 + Math.sin(t * 1.1 + index) * 0.05;
      matRef.current.emissiveIntensity = (isSelected ? 0.58 : isHovered ? 0.45 : wave) * revealed;
    }
  });

  return (
    <group position={position}>
      {/* Floor slab inside room */}
      <mesh position={[0, -size[1] / 2 + 0.02, 0]} receiveShadow={!isSoftwareGl}>
        <boxGeometry args={[size[0] - 0.15, 0.04, size[2] - 0.15]} />
        <meshStandardMaterial color="#E2E8F0" roughness={0.85} metalness={0.05} />
      </mesh>

      {/* Interactive illuminated volume */}
      <mesh
        onClick={(e) => {
          e.stopPropagation();
          onSelect();
        }}
        onPointerOver={(e) => {
          e.stopPropagation();
          document.body.style.cursor = 'pointer';
          onHover(true);
        }}
        onPointerOut={(e) => {
          e.stopPropagation();
          document.body.style.cursor = 'default';
          onHover(false);
        }}
      >
        <boxGeometry args={[size[0] - 0.25, size[1] - 0.15, size[2] - 0.25]} />
        <meshStandardMaterial
          ref={matRef}
          color={baseColor}
          emissive={baseColor}
          emissiveIntensity={isSelected ? 0.55 : isHovered ? 0.42 : room.isSickRoom ? 0.35 : 0.18}
          transparent
          opacity={dimmed ? 0.12 : isSelected ? 0.5 : isHovered ? 0.44 : 0.28}
          roughness={0.25}
          metalness={0.1}
          depthWrite={false}
        />
      </mesh>

      {/* Architectural outline frame around room */}
      <lineSegments>
        <edgesGeometry args={[new THREE.BoxGeometry(size[0] - 0.22, size[1] - 0.12, size[2] - 0.22)]} />
        <lineBasicMaterial color={isSelected ? '#0B2545' : baseColor} transparent opacity={dimmed ? 0.2 : 0.85} />
      </lineSegments>
    </group>
  );
}

function UniversityComplex({
  rooms,
  selectedRoomId,
  hoveredRoomId,
  activeFloorFilter,
  isSoftwareGl,
  onSelectRoom,
  onHoverRoom,
}: {
  rooms: Room[];
  selectedRoomId: string | null;
  hoveredRoomId: string | null;
  activeFloorFilter: number | 'all';
  isSoftwareGl: boolean;
  onSelectRoom: (room: Room) => void;
  onHoverRoom: (room: Room | null) => void;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const specs = useMemo(() => getRoomLayout(rooms), [rooms]);
  const revealStartRef = useRef<number | null>(null);

  useFrame(({ clock }) => {
    if (isSoftwareGl || !groupRef.current) return;
    if (revealStartRef.current === null) {
      revealStartRef.current = clock.getElapsedTime();
    }
    const elapsed = clock.getElapsedTime() - revealStartRef.current;
    // Cinematic entrance reveal settling smoothly in first 1.2s
    const progress = Math.min(1, elapsed / 1.2);
    const eased = 1 - Math.pow(1 - progress, 3);
    groupRef.current.position.y = THREE.MathUtils.lerp(-0.65, 0, eased);
  });

  const columnCoords: Array<[number, number]> = [
    [-8.6, -3.1],
    [-2.0, -3.1],
    [2.0, -3.1],
    [8.6, -3.1],
    [-8.6, 3.1],
    [-2.0, 3.1],
    [2.0, 3.1],
    [8.6, 3.1],
  ];

  return (
    <group ref={groupRef}>
      {/* Campus Ground Plaza */}
      <mesh position={[0, -0.15, 0]} receiveShadow={!isSoftwareGl}>
        <boxGeometry args={[36, 0.3, 26]} />
        <meshStandardMaterial color="#DDE3EC" roughness={0.9} metalness={0.05} />
      </mesh>

      {/* Architectural Plinth & Steps */}
      <mesh position={[0, 0.14, 0]} receiveShadow={!isSoftwareGl}>
        <boxGeometry args={[18.8, 0.28, 8.2]} />
        <meshStandardMaterial color="#94A3B8" roughness={0.75} metalness={0.1} />
      </mesh>
      <mesh position={[0, 0.08, 4.7]} receiveShadow={!isSoftwareGl}>
        <boxGeometry args={[5.6, 0.16, 1.4]} />
        <meshStandardMaterial color="#CBD5E1" roughness={0.72} metalness={0.08} />
      </mesh>

      {/* Entrance Canopy & Atrium Portal */}
      <mesh position={[0, 2.75, 4.35]}>
        <boxGeometry args={[5.2, 0.18, 2.1]} />
        <meshStandardMaterial color="#0B2545" roughness={0.35} metalness={0.55} />
      </mesh>
      <mesh position={[-2.2, 1.4, 5.1]}>
        <cylinderGeometry args={[0.12, 0.12, 2.7, 12]} />
        <meshStandardMaterial color="#475569" roughness={0.3} metalness={0.75} />
      </mesh>
      <mesh position={[2.2, 1.4, 5.1]}>
        <cylinderGeometry args={[0.12, 0.12, 2.7, 12]} />
        <meshStandardMaterial color="#475569" roughness={0.3} metalness={0.75} />
      </mesh>

      {/* 3 Structural Floor Slabs + Roof Parapet */}
      {[0.32, 2.92, 5.52, 8.12].map((y, idx) => (
        <mesh key={idx} position={[0, y, 0]} castShadow={!isSoftwareGl} receiveShadow={!isSoftwareGl}>
          <boxGeometry args={[18.0, 0.22, 6.8]} />
          <meshStandardMaterial
            color={idx === 3 ? '#13315C' : '#F8FAFC'}
            roughness={idx === 3 ? 0.45 : 0.72}
            metalness={idx === 3 ? 0.35 : 0.08}
          />
        </mesh>
      ))}

      {/* Rooftop Solar / Mechanical Penthouse Accent */}
      <mesh position={[0, 8.45, -0.8]}>
        <boxGeometry args={[7.2, 0.45, 2.4]} />
        <meshStandardMaterial color="#0B2545" roughness={0.4} metalness={0.6} />
      </mesh>

      {/* Structural Vertical Columns */}
      {columnCoords.map(([cx, cz], i) => (
        <mesh key={i} position={[cx, 4.2, cz]}>
          <boxGeometry args={[0.32, 7.8, 0.32]} />
          <meshStandardMaterial color="#334155" roughness={0.45} metalness={0.5} />
        </mesh>
      ))}

      {/* Central Corridor Core Spine */}
      <mesh position={[0, 4.2, -0.4]}>
        <boxGeometry args={[3.6, 7.6, 0.18]} />
        <meshStandardMaterial color="#CBD5E1" roughness={0.8} metalness={0.1} />
      </mesh>

      {/* Transparent Architectural Glass Cutaway Envelope */}
      <mesh position={[0, 4.2, 3.35]}>
        <boxGeometry args={[17.6, 7.6, 0.06]} />
        <meshStandardMaterial
          color="#BAE6FD"
          transparent
          opacity={0.14}
          roughness={0.12}
          metalness={0.2}
          depthWrite={false}
        />
      </mesh>
      <mesh position={[0, 4.2, -3.35]}>
        <boxGeometry args={[17.6, 7.6, 0.06]} />
        <meshStandardMaterial
          color="#BAE6FD"
          transparent
          opacity={0.16}
          roughness={0.12}
          metalness={0.2}
          depthWrite={false}
        />
      </mesh>

      {/* Interactive Rooms */}
      {specs.map((spec, idx) => (
        <InteractiveRoomBlock
          key={spec.room.id}
          spec={spec}
          index={idx}
          isSelected={selectedRoomId === spec.room.id}
          isHovered={hoveredRoomId === spec.room.id}
          dimmed={activeFloorFilter !== 'all' && spec.room.floor !== activeFloorFilter}
          isSoftwareGl={isSoftwareGl}
          onSelect={() => onSelectRoom(spec.room)}
          onHover={(hovering) => onHoverRoom(hovering ? spec.room : null)}
        />
      ))}

      {/* Instanced Desks inside Classrooms */}
      <InstancedDesks specs={specs} />

      {/* Instanced Campus Perimeter Trees */}
      <InstancedCampusTrees />
    </group>
  );
}

export default function CampusBuilding3D({
  rooms,
  selectedRoomId,
  onSelectRoom,
  onHoverRoom,
  activeFloorFilter,
  isSoftwareGl,
}: CampusBuilding3DProps) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const handleHover = (room: Room | null) => {
    setHoveredId(room?.id ?? null);
    onHoverRoom(room);
  };

  return (
    <div className="w-full h-full relative" data-testid="campus-building-3d-canvas">
      <Canvas
        dpr={isSoftwareGl ? 1 : [1, 2]}
        shadows={!isSoftwareGl}
        frameloop={isSoftwareGl ? 'demand' : 'always'}
        camera={{ position: [16.5, 10.5, 17.5], fov: 38, near: 0.5, far: 120 }}
        gl={{
          antialias: !isSoftwareGl,
          powerPreference: 'high-performance',
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.05,
        }}
        onCreated={({ gl }) => {
          gl.outputColorSpace = THREE.SRGBColorSpace;
          gl.domElement.addEventListener('webglcontextlost', (e) => e.preventDefault());
        }}
      >
        <color attach="background" args={['#EEF2F7']} />
        <SceneEnvironment isSoftwareGl={isSoftwareGl} />

        {/* Warm Key Light + Cool Hemisphere Fill + Rim Light */}
        <directionalLight
          position={[14, 22, 16]}
          intensity={1.55}
          color="#FFF7ED"
          castShadow={!isSoftwareGl}
          shadow-mapSize={[1024, 1024]}
          shadow-bias={-0.0005}
          shadow-normalBias={0.02}
        />
        <hemisphereLight args={['#DBEAFE', '#94A3B8', 0.65]} />
        <directionalLight position={[-12, 10, -14]} intensity={0.55} color="#BFDBFE" />

        <UniversityComplex
          rooms={rooms}
          selectedRoomId={selectedRoomId}
          hoveredRoomId={hoveredId}
          activeFloorFilter={activeFloorFilter}
          isSoftwareGl={isSoftwareGl}
          onSelectRoom={onSelectRoom}
          onHoverRoom={handleHover}
        />

        <OrbitControls
          enablePan={false}
          enableDamping={!isSoftwareGl}
          dampingFactor={0.05}
          autoRotate={!isSoftwareGl && selectedRoomId === null}
          autoRotateSpeed={0.55}
          minDistance={11}
          maxDistance={34}
          minPolarAngle={Math.PI / 8}
          maxPolarAngle={Math.PI / 2.15}
          target={[0, 3.6, 0]}
        />
      </Canvas>
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';
import { useUiStore } from '../../store/useUiStore';

interface Particle {
  sx: number;
  sy: number;
  tx: number;
  ty: number;
  color: string;
}

const DEPT_COLORS = [
  '#0B2545',
  '#13315C',
  '#2563EB',
  '#0D9488',
  '#F28C28',
  '#2E8B57',
  '#475569',
  '#1E40AF',
];

export function ParticleTimetableCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const reduceMotion = useUiStore((s) => s.reduceMotion);
  const [progress, setProgress] = useState<number>(reduceMotion ? 1 : 0);
  const [paused, setPaused] = useState(false);

  const particlesRef = useRef<Particle[]>([]);
  const progressRef = useRef<number>(reduceMotion ? 1 : 0);
  const pausedRef = useRef<boolean>(false);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    if (reduceMotion) {
      progressRef.current = 1;
      setProgress(1);
    }
  }, [reduceMotion]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = 760;
    const height = 280;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Generate 600 student particles mapped to a 14-column x 2-row slot timetable grid
    const count = 600;
    const cols = 14;
    const rows = 2;
    const padX = 46;
    const padY = 44;
    const gridW = width - padX * 2;
    const gridH = height - padY * 2;
    const cellW = gridW / cols;
    const cellH = gridH / rows;

    if (particlesRef.current.length === 0) {
      const list: Particle[] = [];
      for (let i = 0; i < count; i++) {
        // Deterministic pseudo-random scatter
        const a = ((i * 73 + 19) % 360) * (Math.PI / 180);
        const r = 35 + ((i * 37) % 105);
        const sx = width / 2 + Math.cos(a) * r * 2.4;
        const sy = height / 2 + Math.sin(a) * r * 0.85;

        const col = i % cols;
        const row = Math.floor(i / cols) % rows;
        const innerIdx = Math.floor(i / (cols * rows));
        const innerX = (innerIdx % 6) * 5.8 + 10;
        const innerY = Math.floor(innerIdx / 6) * 14 + 22;

        const tx = padX + col * cellW + innerX;
        const ty = padY + row * cellH + innerY;

        list.push({
          sx,
          sy,
          tx,
          ty,
          color: DEPT_COLORS[i % DEPT_COLORS.length],
        });
      }
      particlesRef.current = list;
    }

    let rafId = 0;
    let lastTime = performance.now();

    const drawFrame = (p: number) => {
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, width, height);

      // Draw target timetable grid scaffold fading in with convergence
      const gridAlpha = Math.max(0.08, p * 0.9);
      ctx.save();
      ctx.globalAlpha = gridAlpha;
      ctx.strokeStyle = '#CBD5E1';
      ctx.lineWidth = 1;

      for (let c = 0; c <= cols; c++) {
        const x = padX + c * cellW;
        ctx.beginPath();
        ctx.moveTo(x, padY);
        ctx.lineTo(x, padY + gridH);
        ctx.stroke();
      }
      for (let r = 0; r <= rows; r++) {
        const y = padY + r * cellH;
        ctx.beginPath();
        ctx.moveTo(padX, y);
        ctx.lineTo(padX + gridW, y);
        ctx.stroke();
      }

      ctx.fillStyle = '#64748B';
      ctx.font = '500 10px "JetBrains Mono", monospace';
      for (let c = 0; c < cols; c++) {
        ctx.fillText(`D${c + 1}`, padX + c * cellW + 14, padY - 10);
      }
      ctx.fillText('FN', 16, padY + cellH * 0.52);
      ctx.fillText('AN', 16, padY + cellH * 1.52);
      ctx.restore();

      const ease = 1 - Math.pow(1 - p, 3);
      for (const pt of particlesRef.current) {
        const x = pt.sx + (pt.tx - pt.sx) * ease;
        const y = pt.sy + (pt.ty - pt.sy) * ease;
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(x, y, 2.1, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      if (!reduceMotion && !pausedRef.current) {
        if (progressRef.current < 1) {
          progressRef.current = Math.min(1, progressRef.current + dt * 0.34);
          setProgress(progressRef.current);
        }
      }
      drawFrame(progressRef.current);
      if (!reduceMotion && progressRef.current < 1) {
        rafId = requestAnimationFrame(loop);
      }
    };

    drawFrame(progressRef.current);
    if (!reduceMotion && progressRef.current < 1) {
      rafId = requestAnimationFrame(loop);
    }

    return () => cancelAnimationFrame(rafId);
  }, [reduceMotion, paused, progress]);

  const handleReplay = () => {
    if (reduceMotion) return;
    progressRef.current = 0;
    setPaused(false);
    setProgress(0);
  };

  return (
    <div className="bg-white border border-[#E2E8F0] rounded-lg p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <div>
          <h3 className="text-sm font-semibold text-[#0B2545]">
            Student-to-Timetable Convergence Visualization
          </h3>
          <p className="text-xs text-[#64748B]">
            600 student registrations mapped across a 14-day, 28-slot examination matrix
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs font-mono text-[#64748B] tabular-nums">
            {Math.round(progress * 100)}% structured
          </span>
          {!reduceMotion && (
            <>
              <button
                type="button"
                onClick={() => setPaused((p) => !p)}
                aria-label={paused ? 'Resume convergence animation' : 'Pause convergence animation'}
                className="p-1.5 border border-[#E2E8F0] rounded hover:bg-[#F4F6F9] text-[#0B2545] cursor-pointer"
              >
                {paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={handleReplay}
                aria-label="Replay convergence animation"
                className="p-1.5 border border-[#E2E8F0] rounded hover:bg-[#F4F6F9] text-[#0B2545] cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>
      </div>

      <div className="w-full overflow-x-auto">
        <canvas
          ref={canvasRef}
          data-testid="particle-timetable-canvas"
          className="w-full max-w-[760px] h-auto mx-auto block border border-[#E2E8F0] rounded"
          aria-label="Particle visualization showing 600 students organized into a 14-day examination timetable"
        />
      </div>
    </div>
  );
}

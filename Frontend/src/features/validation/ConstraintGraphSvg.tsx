import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, ZoomIn, ZoomOut } from 'lucide-react';
import type {
  ConstraintGraphData,
  ConstraintGraphNode,
  ValidationCheckStatus,
} from '../../utils/validationAnalysisLogic';
import { Button } from '../../components/ui/Button';

interface ConstraintGraphSvgProps {
  graph: ConstraintGraphData;
}

const NODE_COLORS: Record<ValidationCheckStatus, { fill: string; stroke: string; text: string }> = {
  PASS: { fill: '#F0FDF4', stroke: '#2E8B57', text: '#166534' },
  WARNING: { fill: '#FFF7ED', stroke: '#F28C28', text: '#9A3412' },
  FAIL: { fill: '#FEF2F2', stroke: '#C0392B', text: '#991B1B' },
  NOT_CHECKED: { fill: '#F8FAFC', stroke: '#94A3B8', text: '#475569' },
};

export function ConstraintGraphSvg({ graph }: ConstraintGraphSvgProps) {
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(
    graph.nodes.find((n) => n.status === 'FAIL')?.id ?? graph.nodes[0]?.id ?? null
  );
  const [conflictsOnly, setConflictsOnly] = useState(false);
  const [zoom, setZoom] = useState(1);

  const nodeMap = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph.nodes]);

  const visibleEdges = useMemo(
    () => (conflictsOnly ? graph.edges.filter((e) => e.isConflict) : graph.edges),
    [graph.edges, conflictsOnly]
  );

  const selectedNode: ConstraintGraphNode | null = selectedNodeId
    ? nodeMap.get(selectedNodeId) ?? null
    : null;

  const connectedEdges = useMemo(() => {
    if (!selectedNode) return [];
    return graph.edges.filter(
      (e) => e.fromId === selectedNode.id || e.toId === selectedNode.id
    );
  }, [graph.edges, selectedNode]);

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
      <div className="xl:col-span-8 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label className="inline-flex items-center gap-2 text-[#0B2545] cursor-pointer">
              <input
                type="checkbox"
                checked={conflictsOnly}
                onChange={(e) => setConflictsOnly(e.target.checked)}
                className="accent-[#0B2545]"
              />
              <span>Highlight conflict edges only ({graph.activeConflictCount})</span>
            </label>
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label="Zoom out constraint graph"
              onClick={() => setZoom((z) => Math.max(0.8, Number((z - 0.1).toFixed(2))))}
            >
              <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
            </Button>
            <span className="text-xs font-mono text-[#64748B] w-12 text-center tabular-nums">
              {Math.round(zoom * 100)}%
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label="Zoom in constraint graph"
              onClick={() => setZoom((z) => Math.min(1.3, Number((z + 0.1).toFixed(2))))}
            >
              <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
            </Button>
          </div>
        </div>

        <div className="border border-[#E2E8F0] rounded-lg bg-[#F8FAFC] overflow-auto">
          <svg
            viewBox="0 0 960 490"
            style={{ width: `${Math.round(zoom * 100)}%`, minWidth: '720px' }}
            className="h-auto block"
            role="img"
            aria-label="Examination constraint relationship graph linking policies, exams, rooms, faculty, and TAs"
          >
            {/* Column Headers */}
            <text x="115" y="20" textAnchor="middle" className="fill-[#64748B] text-[11px] font-semibold">
              POLICIES (A–H)
            </text>
            <text x="375" y="20" textAnchor="middle" className="fill-[#64748B] text-[11px] font-semibold">
              EXAMINATIONS
            </text>
            <text x="635" y="20" textAnchor="middle" className="fill-[#64748B] text-[11px] font-semibold">
              ROOMS
            </text>
            <text x="840" y="20" textAnchor="middle" className="fill-[#64748B] text-[11px] font-semibold">
              FACULTY &amp; TAs
            </text>

            {/* Edges */}
            {visibleEdges.map((edge) => {
              const from = nodeMap.get(edge.fromId);
              const to = nodeMap.get(edge.toId);
              if (!from || !to) return null;
              const isRelatedToSelected =
                selectedNode && (edge.fromId === selectedNode.id || edge.toId === selectedNode.id);
              return (
                <line
                  key={edge.id}
                  x1={from.x}
                  y1={from.y}
                  x2={to.x}
                  y2={to.y}
                  stroke={
                    edge.isConflict
                      ? '#C0392B'
                      : isRelatedToSelected
                        ? '#13315C'
                        : '#CBD5E1'
                  }
                  strokeWidth={edge.isConflict || isRelatedToSelected ? 2 : 1}
                  strokeDasharray={edge.kind === 'student-conflict' ? '4 3' : undefined}
                  opacity={selectedNode && !isRelatedToSelected && !edge.isConflict ? 0.35 : 0.9}
                />
              );
            })}

            {/* Nodes */}
            {graph.nodes.map((node) => {
              const palette = NODE_COLORS[node.status];
              const isSelected = selectedNode?.id === node.id;
              const boxWidth = node.type === 'policy' ? 175 : node.type === 'exam' ? 148 : 132;
              const boxHeight = 36;
              return (
                <g
                  key={node.id}
                  transform={`translate(${node.x - boxWidth / 2}, ${node.y - boxHeight / 2})`}
                  onClick={() => setSelectedNodeId(node.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedNodeId(node.id);
                    }
                  }}
                  tabIndex={0}
                  role="button"
                  aria-label={`${node.type} ${node.code}: ${node.label} (${node.status})`}
                  className="cursor-pointer focus:outline-none"
                >
                  <rect
                    width={boxWidth}
                    height={boxHeight}
                    rx={6}
                    fill={palette.fill}
                    stroke={isSelected ? '#0B2545' : palette.stroke}
                    strokeWidth={isSelected ? 2.5 : 1.25}
                  />
                  <text
                    x={10}
                    y={15}
                    className="text-[10px] font-mono font-bold"
                    fill={palette.text}
                  >
                    {node.code}
                  </text>
                  <text
                    x={boxWidth - 10}
                    y={15}
                    textAnchor="end"
                    className="text-[9px] font-mono"
                    fill={palette.text}
                  >
                    {node.status}
                  </text>
                  <text
                    x={10}
                    y={28}
                    className="text-[10px] fill-[#0B2545]"
                  >
                    {node.label.length > 22 ? `${node.label.slice(0, 21)}…` : node.label}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-[11px] text-[#64748B]">
          <span>Click any node to inspect constraint bindings and linked resources.</span>
          <span className="font-mono text-[#2E8B57]">PASS</span>
          <span className="font-mono text-[#F28C28]">WARNING</span>
          <span className="font-mono text-[#C0392B]">FAIL / CONFLICT</span>
          <span className="font-mono text-[#475569]">NOT_CHECKED</span>
        </div>
      </div>

      {/* Node Inspector Drawer */}
      <aside className="xl:col-span-4 border border-[#E2E8F0] rounded-lg bg-white p-4 space-y-4">
        {!selectedNode ? (
          <p className="text-xs text-[#64748B]">Select a node in the constraint graph to inspect details.</p>
        ) : (
          <>
            <div className="flex items-start justify-between gap-2 pb-3 border-b border-[#E2E8F0]">
              <div>
                <p className="text-[11px] font-mono uppercase tracking-wider text-[#64748B]">
                  {selectedNode.type} · {selectedNode.code}
                </p>
                <h3 className="text-sm font-semibold text-[#0B2545] mt-0.5">{selectedNode.label}</h3>
              </div>
              <span
                className="text-xs font-mono font-semibold tabular-nums"
                style={{ color: NODE_COLORS[selectedNode.status].text }}
              >
                {selectedNode.status}
              </span>
            </div>

            <p className="text-xs text-[#0B2545] leading-relaxed">{selectedNode.detail}</p>

            <dl className="grid grid-cols-2 gap-2 text-xs bg-[#F8FAFC] border border-[#E2E8F0] rounded p-3">
              {Object.entries(selectedNode.metadata).map(([k, v]) => (
                <div key={k}>
                  <dt className="text-[11px] text-[#64748B] capitalize">{k}</dt>
                  <dd className="font-mono font-semibold text-[#0B2545] tabular-nums">{String(v)}</dd>
                </div>
              ))}
            </dl>

            <div>
              <p className="text-xs font-semibold text-[#0B2545] mb-1.5">
                Connected Bindings ({connectedEdges.length})
              </p>
              {connectedEdges.length === 0 ? (
                <p className="text-xs text-[#64748B]">No graph edges mapped in sample view.</p>
              ) : (
                <ul className="space-y-1.5 max-h-40 overflow-y-auto text-xs">
                  {connectedEdges.map((edge) => {
                    const peerId = edge.fromId === selectedNode.id ? edge.toId : edge.fromId;
                    const peer = nodeMap.get(peerId);
                    return (
                      <li
                        key={edge.id}
                        className="flex items-center justify-between gap-2 py-1 border-b border-[#E2E8F0] last:border-b-0"
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedNodeId(peerId)}
                          className="text-left text-[#13315C] hover:underline truncate cursor-pointer"
                        >
                          {peer?.code ?? peerId}: {peer?.label ?? ''}
                        </button>
                        <span
                          className={`text-[11px] font-mono shrink-0 ${
                            edge.isConflict ? 'text-[#C0392B] font-semibold' : 'text-[#64748B]'
                          }`}
                        >
                          {edge.label}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <Link
              to={selectedNode.targetRoute}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#13315C] hover:underline"
            >
              <span>Inspect in Workspace Module</span>
              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </>
        )}
      </aside>
    </div>
  );
}

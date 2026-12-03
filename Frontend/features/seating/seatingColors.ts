export interface DeptColorSpec {
  fill: string;
  stroke: string;
  text: string;
  hex: string;
}

export const DEPT_COLOR_MAP: Record<string, DeptColorSpec> = {
  CSE: { fill: '#DBEAFE', stroke: '#2563EB', text: '#1E3A8A', hex: '#2563EB' },
  ECE: { fill: '#CCFBF1', stroke: '#0D9488', text: '#115E59', hex: '#0D9488' },
  ME: { fill: '#FEF3C7', stroke: '#D97706', text: '#92400E', hex: '#D97706' },
  CE: { fill: '#D1FAE5', stroke: '#059669', text: '#065F46', hex: '#059669' },
  EE: { fill: '#E0E7FF', stroke: '#4F46E5', text: '#312E81', hex: '#4F46E5' },
  CHE: { fill: '#FFEDD5', stroke: '#EA580C', text: '#9A3412', hex: '#EA580C' },
  BT: { fill: '#CFFAFE', stroke: '#0891B2', text: '#155E75', hex: '#0891B2' },
  HSS: { fill: '#F1F5F9', stroke: '#475569', text: '#0F172A', hex: '#475569' },
};

const FALLBACK_COLORS: DeptColorSpec[] = [
  { fill: '#FCE7F3', stroke: '#DB2777', text: '#831843', hex: '#DB2777' },
  { fill: '#EDE9FE', stroke: '#7C3AED', text: '#4C1D95', hex: '#7C3AED' },
  { fill: '#ECFCCB', stroke: '#65A30D', text: '#365314', hex: '#65A30D' },
];

export function getDeptColorSpec(deptCode: string): DeptColorSpec {
  const key = deptCode.toUpperCase();
  if (DEPT_COLOR_MAP[key]) return DEPT_COLOR_MAP[key];
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return FALLBACK_COLORS[hash % FALLBACK_COLORS.length];
}

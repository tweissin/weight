import { useMemo, useState } from 'react';
import type { GoalTimeframe, UnitSystem, WeightLogEntry } from '../types';
import {
  daysBetween,
  formatMonthYear,
  formatShortDate,
  formatWeightValue,
  getTodayStr,
  lbsToKg,
  shiftDateStr,
} from '../utils/calculations';

interface WeightChartProps {
  entries: WeightLogEntry[];
  startWeightLbs: number;
  startDate: string;
  currentWeightLbs: number;
  goalWeightLbs: number;
  projectedDateStr: string | null;
  timeframe: GoalTimeframe;
  unitSystem: UnitSystem;
}

export function WeightChart({
  entries,
  startWeightLbs,
  startDate,
  currentWeightLbs,
  goalWeightLbs,
  projectedDateStr,
  timeframe,
  unitSystem,
}: WeightChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const todayStr = getTodayStr();

  const points = useMemo(() => {
    if (entries.length === 0) return [];
    const raw = entries.map((e) => ({ date: e.date, weightLbs: e.weightLbs, note: e.note }));

    const cutoffMap: Partial<Record<GoalTimeframe, number>> = {
      '1W': 7,
      '1M': 30,
      '3M': 90,
      '6M': 180,
      '1Y': 365,
    };
    const days = cutoffMap[timeframe];
    if (!days) return raw;
    const cutoff = shiftDateStr(todayStr, -days);
    const filtered = raw.filter((p) => p.date >= cutoff);
    return filtered.length > 0 ? filtered : raw.slice(-2);
  }, [entries, timeframe, todayStr]);

  if (points.length === 0) {
    return (
      <div className="empty-state">
        No weigh-ins recorded yet. Tap Record Weight to plot your trend.
      </div>
    );
  }

  // Keep props referenced cleanly in case callers still pass them
  void startWeightLbs;
  void startDate;
  void currentWeightLbs;

  const W = 560;
  const H = 220;
  const padL = 16;
  const padR = 46;
  const padT = 34;
  const padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const lastPt = points[points.length - 1];
  const firstPt = points[0];
  const showProjection =
    projectedDateStr !== null &&
    projectedDateStr > lastPt.date &&
    Math.abs(goalWeightLbs - lastPt.weightLbs) > 0.2;

  const minDateStr = firstPt.date;
  const maxDateStr = showProjection ? projectedDateStr! : lastPt.date;
  const totalDays = Math.max(1, daysBetween(minDateStr, maxDateStr));

  const allWeights = [...points.map((p) => p.weightLbs), goalWeightLbs];
  const minW = Math.min(...allWeights);
  const maxW = Math.max(...allWeights);
  const marginW = Math.max(3, (maxW - minW) * 0.18);
  const yMin = Math.floor((minW - marginW) / 2) * 2;
  const yMax = Math.ceil((maxW + marginW) / 2) * 2;
  const ySpan = Math.max(4, yMax - yMin);

  const xOf = (d: string) => padL + (daysBetween(minDateStr, d) / totalDays) * plotW;
  const yOf = (wLbs: number) => padT + ((yMax - wLbs) / ySpan) * plotH;

  const pathD = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xOf(p.date).toFixed(1)} ${yOf(p.weightLbs).toFixed(1)}`)
    .join(' ');

  const goalY = yOf(goalWeightLbs);

  const yTicks = [yMin, yMin + ySpan / 2, yMax].map((v) => ({
    lbs: v,
    label:
      unitSystem === 'metric' ? Math.round(lbsToKg(v)).toString() : Math.round(v).toString(),
    y: yOf(v),
  }));

  const showFirstBadge = points.length > 1 && Math.abs(xOf(lastPt.date) - xOf(firstPt.date)) >= 58;
  const showLeftDateLabel = points.length > 1 && xOf(lastPt.date) - padL >= 75;

  const activePoint = hoverIdx !== null ? points[hoverIdx] : null;

  return (
    <div className="weight-chart-container">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width="100%"
        style={{ display: 'block', overflow: 'visible' }}
        role="img"
        aria-label="Weight history and goal projection chart"
      >
        {/* Y-axis labels on right */}
        {yTicks.map((t, idx) => (
          <text
            key={`${t.lbs}-${idx}`}
            x={W - 8}
            y={t.y + 4}
            textAnchor="end"
            fontSize="12"
            fill="#8c8379"
            fontWeight="600"
          >
            {t.label}
          </text>
        ))}

        {/* Dashed goal weight line */}
        <line
          x1={padL}
          x2={W - padR}
          y1={goalY}
          y2={goalY}
          stroke="#9e958a"
          strokeWidth="2"
          strokeDasharray="5 5"
        />

        {/* Historical weight polyline */}
        {points.length > 1 && (
          <path d={pathD} fill="none" stroke="#6f6a64" strokeWidth="2.2" strokeLinejoin="round" />
        )}

        {/* Dashed projection line to goal */}
        {showProjection && (
          <line
            x1={xOf(lastPt.date)}
            y1={yOf(lastPt.weightLbs)}
            x2={xOf(projectedDateStr!)}
            y2={goalY}
            stroke="#a8a096"
            strokeWidth="1.8"
            strokeDasharray="4 4"
          />
        )}

        {/* First point orange callout badge */}
        {showFirstBadge && (
          <g>
            <circle cx={xOf(firstPt.date)} cy={yOf(firstPt.weightLbs)} r="4" fill="#6f6a64" />
            <rect
              x={Math.max(padL, xOf(firstPt.date) - 24)}
              y={Math.max(2, yOf(firstPt.weightLbs) - 30)}
              width="48"
              height="20"
              rx="6"
              fill="#e85d2a"
            />
            <text
              x={Math.max(padL + 24, xOf(firstPt.date))}
              y={Math.max(16, yOf(firstPt.weightLbs) - 16)}
              textAnchor="middle"
              fontSize="11.5"
              fontWeight="800"
              fill="#fff"
            >
              {formatWeightValue(firstPt.weightLbs, unitSystem)}
            </text>
          </g>
        )}

        {/* Latest point orange callout badge */}
        <g>
          <circle cx={xOf(lastPt.date)} cy={yOf(lastPt.weightLbs)} r="4.5" fill="#e85d2a" />
          <rect
            x={Math.min(W - padR - 50, Math.max(padL, xOf(lastPt.date) - 25))}
            y={Math.max(2, yOf(lastPt.weightLbs) - 30)}
            width="50"
            height="20"
            rx="6"
            fill="#e85d2a"
          />
          <text
            x={Math.min(W - padR - 25, Math.max(padL + 25, xOf(lastPt.date)))}
            y={Math.max(16, yOf(lastPt.weightLbs) - 16)}
            textAnchor="middle"
            fontSize="11.5"
            fontWeight="800"
            fill="#fff"
          >
            {formatWeightValue(lastPt.weightLbs, unitSystem)}
          </text>
        </g>

        {/* Interactive hit targets */}
        {points.map((p, idx) => (
          <circle
            key={`${p.date}-${idx}`}
            cx={xOf(p.date)}
            cy={yOf(p.weightLbs)}
            r="10"
            fill="transparent"
            style={{ cursor: 'pointer' }}
            onMouseEnter={() => setHoverIdx(idx)}
            onMouseLeave={() => setHoverIdx(null)}
            onClick={() => setHoverIdx(hoverIdx === idx ? null : idx)}
          />
        ))}

        {/* X-axis date labels */}
        {points.length === 1 ? (
          <text
            x={xOf(firstPt.date)}
            y={H - 8}
            textAnchor="start"
            fontSize="11.5"
            fill="#8c8379"
            fontWeight="600"
          >
            {formatShortDate(firstPt.date)}
          </text>
        ) : (
          <>
            {showLeftDateLabel && (
              <text x={padL} y={H - 8} textAnchor="start" fontSize="11.5" fill="#8c8379" fontWeight="600">
                {formatMonthYear(firstPt.date)}
              </text>
            )}
            <text
              x={xOf(lastPt.date)}
              y={H - 8}
              textAnchor={showProjection ? 'middle' : 'end'}
              fontSize="11.5"
              fill="#8c8379"
              fontWeight="600"
            >
              {formatShortDate(lastPt.date)}
            </text>
          </>
        )}
        {showProjection && (
          <text
            x={W - padR}
            y={H - 8}
            textAnchor="end"
            fontSize="11"
            fill="#8c8379"
            fontWeight="600"
          >
            {formatShortDate(projectedDateStr!)}
          </text>
        )}
      </svg>

      {activePoint && (
        <div
          className="helper-note tabular"
          style={{
            marginTop: 4,
            padding: '5px 10px',
            borderRadius: 'var(--radius-sm)',
            background: 'var(--bg-surface-alt)',
            display: 'inline-block',
          }}
        >
          <strong>{formatShortDate(activePoint.date)}:</strong>{' '}
          {formatWeightValue(activePoint.weightLbs, unitSystem)}{' '}
          {unitSystem === 'metric' ? 'kg' : 'lbs'}
          {activePoint.note ? ` · ${activePoint.note}` : ''}
        </div>
      )}
    </div>
  );
}

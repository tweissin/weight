import { useMemo } from 'react';
import { ArrowDown, ArrowUp, BarChart2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  calculate10DayAverageWeight,
  calculateLoggingStreak,
  formatShortDate,
  formatWeightValue,
  getMonToSunWeek,
  getTodayStr,
} from '../utils/calculations';

const DAY_LABELS = ['M', 'Tu', 'W', 'Th', 'F', 'Sa', 'Su'];

interface DashboardViewProps {
  onOpenLog: () => void;
  onOpenGoals: () => void;
}

export function DashboardView({ onOpenLog, onOpenGoals }: DashboardViewProps) {
  const { profile, selectedDate, foodEntries, exerciseEntries, weightEntries, dailyStatuses } =
    useApp();

  const todayStr = getTodayStr();
  const weekDates = useMemo(() => getMonToSunWeek(selectedDate), [selectedDate]);

  const dailySummary = useMemo(() => {
    return weekDates.map((d, idx) => {
      const foods = foodEntries.filter((f) => f.date === d);
      const exs = exerciseEntries.filter((e) => e.date === d);
      const cals = foods.reduce((s, f) => s + f.calories, 0);
      const exCals = profile.addExerciseBonus ? exs.reduce((s, e) => s + e.caloriesBurned, 0) : 0;
      const budget = profile.dailyCalorieBudget + exCals;
      const proteinG = foods.reduce((s, f) => s + f.proteinG, 0);
      const carbsG = foods.reduce((s, f) => s + f.carbsG, 0);
      const fatG = foods.reduce((s, f) => s + f.fatG, 0);
      const pCal = proteinG * 4;
      const cCal = carbsG * 4;
      const fCal = fatG * 9;
      const macroTotal = pCal + cCal + fCal;
      return {
        date: d,
        label: DAY_LABELS[idx],
        cals,
        budget,
        diff: cals - budget,
        proteinPct: macroTotal > 0 ? Math.round((pCal / macroTotal) * 100) : 0,
        carbsPct: macroTotal > 0 ? Math.round((cCal / macroTotal) * 100) : 0,
        fatPct: macroTotal > 0 ? Math.round((fCal / macroTotal) * 100) : 0,
        hasData: macroTotal > 0,
      };
    });
  }, [exerciseEntries, foodEntries, profile.addExerciseBonus, profile.dailyCalorieBudget, weekDates]);

  const selectedDayData = dailySummary.find((d) => d.date === selectedDate) ?? dailySummary[0];
  const remaining = selectedDayData.budget - selectedDayData.cals;
  const isOver = remaining < 0;
  const ringProgress = Math.min(
    1,
    selectedDayData.budget > 0 ? selectedDayData.cals / selectedDayData.budget : 0,
  );

  // Prior-to-today balance for the week
  const priorDays = dailySummary.filter((d) => d.date < todayStr && d.cals > 0);
  const priorNet = priorDays.reduce((s, d) => s + d.diff, 0);

  // Weekly macro averages across days with logged macros
  const macroDays = dailySummary.filter((d) => d.hasData);
  const avgFat = macroDays.length
    ? Math.round(macroDays.reduce((s, d) => s + d.fatPct, 0) / macroDays.length)
    : 0;
  const avgCarbs = macroDays.length
    ? Math.round(macroDays.reduce((s, d) => s + d.carbsPct, 0) / macroDays.length)
    : 0;
  const avgProtein = macroDays.length
    ? Math.round(macroDays.reduce((s, d) => s + d.proteinPct, 0) / macroDays.length)
    : 0;

  const { streakDays, weekLogged } = useMemo(
    () => calculateLoggingStreak(dailyStatuses, foodEntries, todayStr),
    [dailyStatuses, foodEntries, todayStr],
  );

  const avg10Day = useMemo(
    () => calculate10DayAverageWeight(weightEntries, todayStr),
    [todayStr, weightEntries],
  );

  const hasWeightEntries = weightEntries.length > 0;
  const hasMultipleWeights = weightEntries.length >= 2;
  const latestWeight = hasWeightEntries
    ? weightEntries[weightEntries.length - 1].weightLbs
    : profile.currentWeightLbs;
  const earliestWeightEntry = hasWeightEntries ? weightEntries[0] : null;
  const weightDelta =
    hasMultipleWeights && earliestWeightEntry
      ? latestWeight - earliestWeightEntry.weightLbs
      : 0;

  const r = 48;
  const circ = 2 * Math.PI * r;
  const arcLen = circ * (240 / 360);
  const fillLen = arcLen * ringProgress;

  // Macro donut chart for selected date
  const dr = 36;
  const dCirc = 2 * Math.PI * dr;
  const fDash = dCirc * (selectedDayData.fatPct / 100);
  const cDash = dCirc * (selectedDayData.carbsPct / 100);
  const pDash = dCirc * (selectedDayData.proteinPct / 100);

  const maxBar = Math.max(
    profile.dailyCalorieBudget * 1.15,
    ...dailySummary.map((d) => d.cals),
    1000,
  );

  const unitLabel = profile.unitSystem === 'metric' ? 'kg' : 'lbs';

  return (
    <>
      <h1 className="sr-only">Weight and Calorie Dashboard</h1>

      <div className="section-heading-row">
        <h2 className="section-heading">Favorites</h2>
        <button type="button" className="text-action-btn" onClick={onOpenGoals}>
          Goals
        </button>
      </div>

      {/* Calories Card */}
      <section className="card" aria-label="Weekly calories summary">
        <div className="card-header">
          <h3 className="card-title">Calories</h3>
          <button type="button" className="text-action-btn" onClick={onOpenLog}>
            Open Log
          </button>
        </div>

        <div className="dash-cal-layout">
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
            <div className="ring-wrap" style={{ width: 126, height: 112 }}>
              <svg viewBox="0 0 126 112" style={{ width: 126, height: 112 }} aria-hidden="true">
                <circle
                  cx={63}
                  cy={62}
                  r={r}
                  fill="none"
                  stroke="#e9e4dc"
                  strokeWidth="11"
                  strokeLinecap="round"
                  strokeDasharray={`${arcLen} ${circ}`}
                  transform="rotate(150 63 62)"
                />
                {fillLen > 0 && (
                  <circle
                    cx={63}
                    cy={62}
                    r={r}
                    fill="none"
                    stroke={isOver ? 'var(--over)' : 'var(--under)'}
                    strokeWidth="11"
                    strokeLinecap="round"
                    strokeDasharray={`${fillLen} ${circ}`}
                    transform="rotate(150 63 62)"
                  />
                )}
              </svg>
              <div className="ring-center">
                <span
                  className="ring-number tabular"
                  style={{ fontSize: '1.42rem', color: isOver ? 'var(--over)' : 'var(--under)' }}
                >
                  {Math.abs(Math.round(remaining)).toLocaleString()}
                </span>
                <span className="ring-status">{isOver ? 'Over' : 'Under'}</span>
              </div>
            </div>
            <div className="helper-note tabular" style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
              {Math.round(selectedDayData.cals).toLocaleString()} cals
            </div>
          </div>

          <div className="dash-week-chart">
            <div className="week-bars">
              {dailySummary.map((d) => {
                const heightPct = d.cals > 0 ? Math.min(100, Math.round((d.cals / maxBar) * 100)) : 0;
                const budgetLineBottom = Math.min(96, Math.round((d.budget / maxBar) * 100));
                const overDay = d.cals > d.budget;
                return (
                  <div key={d.date} className="week-bar-col" title={`${d.date}: ${Math.round(d.cals)} cals`}>
                    <div className="week-bar-track">
                      <div
                        style={{
                          position: 'absolute',
                          left: 0,
                          right: 0,
                          bottom: `${budgetLineBottom}%`,
                          borderTop: '2px dashed #c8c1b6',
                          zIndex: 1,
                        }}
                      />
                      {heightPct > 0 && (
                        <div
                          className="week-bar-fill"
                          style={{
                            height: `${heightPct}%`,
                            backgroundColor: overDay ? 'var(--over)' : 'var(--under)',
                            zIndex: 2,
                          }}
                        />
                      )}
                    </div>
                    <span className={`week-bar-label ${d.date === selectedDate ? 'today' : ''}`}>
                      {d.label}
                    </span>
                  </div>
                );
              })}
            </div>
            <div className="dash-summary-line tabular">
              <span>
                <strong>{Math.abs(Math.round(priorNet)).toLocaleString()}</strong>{' '}
                {priorNet > 0 ? 'over' : 'under'} prior to today
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Macronutrients Card */}
      <section className="card" aria-label="Macronutrients breakdown">
        <div className="card-header">
          <h3 className="card-title">Macronutrients</h3>
        </div>

        <div className="macro-layout">
          <div className="macro-left">
            <svg viewBox="0 0 92 92" width="92" height="92" aria-hidden="true">
              <circle cx={46} cy={46} r={dr} fill="none" stroke="#e9e4dc" strokeWidth="18" />
              {selectedDayData.hasData && (
                <>
                  <circle
                    cx={46}
                    cy={46}
                    r={dr}
                    fill="none"
                    stroke="var(--fat)"
                    strokeWidth="18"
                    strokeDasharray={`${fDash} ${dCirc}`}
                    transform="rotate(-90 46 46)"
                  />
                  <circle
                    cx={46}
                    cy={46}
                    r={dr}
                    fill="none"
                    stroke="var(--carbs)"
                    strokeWidth="18"
                    strokeDasharray={`${cDash} ${dCirc}`}
                    strokeDashoffset={-fDash}
                    transform="rotate(-90 46 46)"
                  />
                  <circle
                    cx={46}
                    cy={46}
                    r={dr}
                    fill="none"
                    stroke="var(--protein)"
                    strokeWidth="18"
                    strokeDasharray={`${pDash} ${dCirc}`}
                    strokeDashoffset={-(fDash + cDash)}
                    transform="rotate(-90 46 46)"
                  />
                </>
              )}
              <circle cx={46} cy={46} r={22} fill="#fff" />
            </svg>

            <div className="macro-legend tabular">
              <div className="macro-legend-row">
                <span>
                  <span className="macro-dot" style={{ background: 'var(--fat)' }} />
                  Fat
                </span>
                <strong>{selectedDayData.fatPct}%</strong>
              </div>
              <div className="macro-legend-row">
                <span>
                  <span className="macro-dot" style={{ background: 'var(--carbs)' }} />
                  Carbs
                </span>
                <strong>{selectedDayData.carbsPct}%</strong>
              </div>
              <div className="macro-legend-row">
                <span>
                  <span className="macro-dot" style={{ background: 'var(--protein)' }} />
                  Protein
                </span>
                <strong>{selectedDayData.proteinPct}%</strong>
              </div>
            </div>
          </div>

          <div className="dash-week-chart">
            <div className="week-bars">
              {dailySummary.map((d) => (
                <div key={d.date} className="week-bar-col">
                  <div className="week-bar-track" style={{ maxWidth: 28 }}>
                    {d.hasData && (
                      <>
                        <div style={{ height: `${d.proteinPct}%`, background: 'var(--protein)' }} />
                        <div style={{ height: `${d.carbsPct}%`, background: 'var(--carbs)' }} />
                        <div style={{ height: `${d.fatPct}%`, background: 'var(--fat)' }} />
                      </>
                    )}
                  </div>
                  <span className={`week-bar-label ${d.date === selectedDate ? 'today' : ''}`}>
                    {d.label}
                  </span>
                </div>
              ))}
            </div>
            <div className="macro-avg-row tabular">
              <span className="helper-note">AVG</span>
              <span className="avg-pill" style={{ background: 'var(--fat-soft)', color: '#8a5d07' }}>
                {avgFat}%
              </span>
              <span className="avg-pill" style={{ background: 'var(--carbs-soft)', color: '#145a86' }}>
                {avgCarbs}%
              </span>
              <span className="avg-pill" style={{ background: 'var(--protein-soft)', color: '#3b399e' }}>
                {avgProtein}%
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Bottom KPI Pair: Streak + Weight 10-Day Avg */}
      <div className="kpi-pair">
        <section className="card" aria-label="Logging streak">
          <div className="card-header" style={{ marginBottom: 4 }}>
            <h3 className="card-title">Streak</h3>
          </div>
          <div className="streak-dots">
            {weekDates.map((d, idx) => {
              const isToday = d === todayStr;
              const isDone = Boolean(weekLogged[d]);
              return (
                <div key={d} className="streak-dot-wrap">
                  <span
                    className={`streak-dot ${isToday ? 'today' : ''} ${isDone ? 'done' : ''}`}
                    title={`${d}${isDone ? ' — Logged' : ''}`}
                  />
                  {isToday && (
                    <span className="week-bar-label today" style={{ fontSize: '0.68rem' }}>
                      {DAY_LABELS[idx]}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
          <div style={{ textAlign: 'center', marginTop: 8 }}>
            <div className="big-metric tabular">{streakDays}</div>
            <div className="helper-note">{streakDays === 1 ? 'Day' : 'Days'}</div>
          </div>
        </section>

        <section
          className="card"
          aria-label="Weight summary"
          style={{ cursor: 'pointer' }}
          onClick={onOpenGoals}
        >
          <div className="card-header" style={{ marginBottom: 8 }}>
            <h3 className="card-title">Weight</h3>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            {hasMultipleWeights &&
              (weightDelta <= 0 ? (
                <ArrowDown size={20} color="var(--under)" />
              ) : (
                <ArrowUp size={20} color="var(--accent)" />
              ))}
            <span
              className="big-metric tabular"
              style={!hasWeightEntries ? { color: 'var(--text-muted)' } : undefined}
            >
              {!hasWeightEntries
                ? '—'
                : hasMultipleWeights
                  ? formatWeightValue(Math.abs(weightDelta), profile.unitSystem)
                  : formatWeightValue(latestWeight, profile.unitSystem)}
            </span>
            {hasWeightEntries && <span className="big-metric-unit">{unitLabel}</span>}
          </div>
          <div className="helper-note">
            {!hasWeightEntries
              ? 'No weigh-ins yet'
              : hasMultipleWeights && earliestWeightEntry
                ? `Since ${formatShortDate(earliestWeightEntry.date)}`
                : earliestWeightEntry
                  ? `Recorded ${formatShortDate(earliestWeightEntry.date)}`
                  : ''}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 14 }}>
            <BarChart2 size={18} color="var(--accent)" />
            <span
              className="tabular"
              style={{
                fontSize: '1.25rem',
                fontWeight: 800,
                color: !hasWeightEntries ? 'var(--text-muted)' : undefined,
              }}
            >
              {!hasWeightEntries
                ? '—'
                : avg10Day !== null
                  ? formatWeightValue(avg10Day, profile.unitSystem)
                  : formatWeightValue(latestWeight, profile.unitSystem)}
            </span>
            {hasWeightEntries && <span className="helper-note">{unitLabel}</span>}
          </div>
          <div className="helper-note">
            {!hasWeightEntries ? 'Tap to record' : avg10Day !== null ? '10 Day Avg' : 'Latest'}
          </div>
        </section>
      </div>
    </>
  );
}

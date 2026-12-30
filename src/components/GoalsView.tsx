import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ArrowDown, ArrowUp, ChevronDown, ChevronUp, Save, Trash2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { ActivityLevel, GoalTimeframe, Sex, UnitSystem } from '../types';
import {
  calculateBMI,
  calculateBMR,
  calculateMilestones,
  calculateProjectedGoal,
  calculateRecommendedBudget,
  calculateTDEE,
  clampNumber,
  cmToFtIn,
  formatNumericDate,
  formatPaceLabel,
  formatShortDate,
  formatWeight,
  formatWeightValue,
  ftInToCm,
  getBmiCategory,
  getTodayStr,
  kgToLbs,
  lbsToKg,
} from '../utils/calculations';
import { WeightChart } from './WeightChart';

const TIMEFRAMES: GoalTimeframe[] = ['1W', '1M', '3M', '6M', '1Y', 'All', 'Plan'];
const PACE_OPTIONS = [-2, -1.5, -1, -0.5, 0, 0.5, 1];

interface GoalsViewProps {
  initialTimeframe?: GoalTimeframe;
  onOpenRecordWeight: () => void;
  onToast: (message: string) => void;
}

export function GoalsView({
  initialTimeframe = 'All',
  onOpenRecordWeight,
  onToast,
}: GoalsViewProps) {
  const { profile, hasSavedProfile, weightEntries, saveProfile, deleteWeightEntry } = useApp();
  const [timeframe, setTimeframe] = useState<GoalTimeframe>(initialTimeframe);
  const [showTimeline, setShowTimeline] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const autoExpandedHistoryRef = useRef(false);

  // Plan editor state
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [unitSystem, setUnitSystem] = useState<UnitSystem>(profile.unitSystem);
  const [sex, setSex] = useState<Sex>(profile.sex);
  const [age, setAge] = useState(profile.age);
  const [heightCm, setHeightCm] = useState(profile.heightCm);
  const [startWeightLbs, setStartWeightLbs] = useState(profile.startWeightLbs);
  const [currentWeightLbs, setCurrentWeightLbs] = useState(profile.currentWeightLbs);
  const [goalWeightLbs, setGoalWeightLbs] = useState(profile.goalWeightLbs);
  const [activityLevel, setActivityLevel] = useState<ActivityLevel>(profile.activityLevel);
  const [weeklyPaceLbs, setWeeklyPaceLbs] = useState(profile.weeklyPaceLbs);
  const [customBudgetOverride, setCustomBudgetOverride] = useState(profile.customBudgetOverride);
  const [customBudgetVal, setCustomBudgetVal] = useState(profile.dailyCalorieBudget);
  const [addExerciseBonus, setAddExerciseBonus] = useState(profile.addExerciseBonus);
  const [proteinGoalG, setProteinGoalG] = useState(profile.proteinGoalG);
  const [satFatLimitG, setSatFatLimitG] = useState(profile.satFatLimitG);
  const [sodiumLimitMg, setSodiumLimitMg] = useState(profile.sodiumLimitMg);
  const [fiberGoalG, setFiberGoalG] = useState(profile.fiberGoalG);
  const [proteinPct, setProteinPct] = useState(profile.proteinPct);
  const [carbsPct, setCarbsPct] = useState(profile.carbsPct);
  const [fatPct, setFatPct] = useState(profile.fatPct);
  const [dailyWaterGoalOz, setDailyWaterGoalOz] = useState(profile.dailyWaterGoalOz);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setTimeframe(initialTimeframe);
  }, [initialTimeframe]);

  useEffect(() => {
    if (!autoExpandedHistoryRef.current && weightEntries.length > 0) {
      autoExpandedHistoryRef.current = true;
      setShowHistory(true);
    }
  }, [weightEntries.length]);

  useEffect(() => {
    setDisplayName(profile.displayName);
    setUnitSystem(profile.unitSystem);
    setSex(profile.sex);
    setAge(profile.age);
    setHeightCm(profile.heightCm);
    setStartWeightLbs(profile.startWeightLbs);
    setCurrentWeightLbs(profile.currentWeightLbs);
    setGoalWeightLbs(profile.goalWeightLbs);
    setActivityLevel(profile.activityLevel);
    setWeeklyPaceLbs(profile.weeklyPaceLbs);
    setCustomBudgetOverride(profile.customBudgetOverride);
    setCustomBudgetVal(profile.dailyCalorieBudget);
    setAddExerciseBonus(profile.addExerciseBonus);
    setProteinGoalG(profile.proteinGoalG);
    setSatFatLimitG(profile.satFatLimitG);
    setSodiumLimitMg(profile.sodiumLimitMg);
    setFiberGoalG(profile.fiberGoalG);
    setProteinPct(profile.proteinPct);
    setCarbsPct(profile.carbsPct);
    setFatPct(profile.fatPct);
    setDailyWaterGoalOz(profile.dailyWaterGoalOz);
  }, [profile]);

  const hasWeightEntries = weightEntries.length > 0;
  const lastEntry = hasWeightEntries ? weightEntries[weightEntries.length - 1] : null;
  const firstEntry = hasWeightEntries ? weightEntries[0] : null;
  const latestWeight = lastEntry ? lastEntry.weightLbs : profile.currentWeightLbs;
  const refStartWeight = firstEntry ? firstEntry.weightLbs : profile.startWeightLbs;
  const refStartDate = firstEntry ? firstEntry.date : profile.startDate;
  const totalDelta = latestWeight - refStartWeight;

  const projection = useMemo(
    () => calculateProjectedGoal(latestWeight, profile.goalWeightLbs, profile.weeklyPaceLbs, getTodayStr()),
    [latestWeight, profile.goalWeightLbs, profile.weeklyPaceLbs],
  );

  const milestones = useMemo(
    () =>
      hasWeightEntries
        ? calculateMilestones(refStartWeight, latestWeight, profile.goalWeightLbs)
        : calculateMilestones(profile.startWeightLbs, profile.startWeightLbs, profile.goalWeightLbs),
    [hasWeightEntries, latestWeight, profile.goalWeightLbs, profile.startWeightLbs, refStartWeight],
  );

  // Plan preview metrics
  const planBmr = useMemo(
    () => calculateBMR(currentWeightLbs, heightCm, age, sex),
    [age, currentWeightLbs, heightCm, sex],
  );
  const planTdee = useMemo(
    () => calculateTDEE(currentWeightLbs, heightCm, age, sex, activityLevel),
    [activityLevel, age, currentWeightLbs, heightCm, sex],
  );
  const recommendedBudget = useMemo(
    () =>
      calculateRecommendedBudget({
        currentWeightLbs,
        heightCm,
        age,
        sex,
        activityLevel,
        weeklyPaceLbs,
      }),
    [activityLevel, age, currentWeightLbs, heightCm, sex, weeklyPaceLbs],
  );
  const effectivePlanBudget = customBudgetOverride ? customBudgetVal : recommendedBudget;
  const planBmi = useMemo(() => calculateBMI(currentWeightLbs, heightCm), [currentWeightLbs, heightCm]);
  const { feet, inches } = cmToFtIn(heightCm);
  const unitLabel = unitSystem === 'metric' ? 'kg' : 'lbs';

  const applyMacroPreset = (p: number, c: number, f: number) => {
    setProteinPct(p);
    setCarbsPct(c);
    setFatPct(f);
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    // Keep macro percentages summing strictly to 100
    let pPct = Math.round(clampNumber(proteinPct, 5, 80));
    let fPct = Math.round(clampNumber(fatPct, 5, 80));
    let cPct = Math.round(clampNumber(100 - pPct - fPct, 5, 80));
    const diff = 100 - (pPct + cPct + fPct);
    if (diff !== 0) {
      pPct = Math.round(clampNumber(pPct + diff, 5, 80));
    }

    const ok = await saveProfile({
      displayName: displayName.trim() || 'Me',
      unitSystem,
      sex,
      age,
      heightCm,
      startWeightLbs,
      startDate: firstEntry ? firstEntry.date : hasSavedProfile ? profile.startDate : getTodayStr(),
      currentWeightLbs,
      goalWeightLbs,
      activityLevel,
      weeklyPaceLbs,
      dailyCalorieBudget: effectivePlanBudget,
      customBudgetOverride,
      addExerciseBonus,
      proteinGoalG,
      satFatLimitG,
      sodiumLimitMg,
      fiberGoalG,
      proteinPct: pPct,
      carbsPct: cPct,
      fatPct: fPct,
      dailyWaterGoalOz,
    });
    setSaving(false);
    if (ok) {
      onToast('Goal plan saved');
      setTimeframe('All');
    }
  };

  const remainingToMilestone = Math.max(0, milestones.nextMilestone.lbs - milestones.lostSoFar);

  return (
    <>
      <h1 className="sr-only">Weight Goals and Plan</h1>

      <div className="pill-bar" role="tablist" aria-label="Weight chart timeframe and plan">
        {TIMEFRAMES.map((tf) => (
          <button
            key={tf}
            type="button"
            id={`goal-tab-${tf.toLowerCase()}`}
            role="tab"
            aria-selected={timeframe === tf}
            className={`pill-btn ${timeframe === tf ? 'active' : ''}`}
            onClick={() => setTimeframe(tf)}
          >
            {tf}
          </button>
        ))}
      </div>

      {!hasSavedProfile && timeframe !== 'Plan' && (
        <div className="banner banner-info" role="status" id="unsaved-plan-banner">
          <div className="banner-content" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <AlertCircle size={18} style={{ flexShrink: 0 }} />
            <div>
              Using starter calorie &amp; nutrient targets — set your own goals in Plan.
            </div>
          </div>
          <button
            type="button"
            className="text-action-btn"
            style={{ whiteSpace: 'nowrap' }}
            onClick={() => setTimeframe('Plan')}
          >
            Set Up Plan
          </button>
        </div>
      )}

      {timeframe === 'Plan' ? (
        <form className="card form-grid" onSubmit={handleSavePlan} aria-label="Goal plan editor">
          <div className="card-header" style={{ marginBottom: 4 }}>
            <h2 className="card-title">Goal &amp; Nutrient Plan</h2>
            <div className="seg-tabs" style={{ width: 170 }}>
              <button
                type="button"
                className={`seg-tab ${unitSystem === 'imperial' ? 'active' : ''}`}
                onClick={() => setUnitSystem('imperial')}
              >
                lbs / ft
              </button>
              <button
                type="button"
                className={`seg-tab ${unitSystem === 'metric' ? 'active' : ''}`}
                onClick={() => setUnitSystem('metric')}
              >
                kg / cm
              </button>
            </div>
          </div>

          <div className="form-grid-2">
            <div className="field">
              <label htmlFor="plan-name" className="field-label">Display Name</label>
              <input id="plan-name" className="input" maxLength={80} value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="plan-sex" className="field-label">Sex (for BMR)</label>
              <select id="plan-sex" className="select" value={sex} onChange={(e) => setSex(e.target.value as Sex)}>
                <option value="male">Male</option>
                <option value="female">Female</option>
                <option value="other">Other / Prefer not to say</option>
              </select>
            </div>
          </div>

          <div className="form-grid-3">
            <div className="field">
              <label htmlFor="plan-age" className="field-label">Age</label>
              <input id="plan-age" type="number" min={13} max={120} className="input tabular" value={age} onChange={(e) => setAge(clampNumber(Number(e.target.value), 13, 120))} />
            </div>
            {unitSystem === 'imperial' ? (
              <>
                <div className="field">
                  <label htmlFor="plan-ft" className="field-label">Height (ft)</label>
                  <input id="plan-ft" type="number" min={3} max={8} className="input tabular" value={feet} onChange={(e) => setHeightCm(ftInToCm(Number(e.target.value) || 5, inches))} />
                </div>
                <div className="field">
                  <label htmlFor="plan-in" className="field-label">Height (in)</label>
                  <input id="plan-in" type="number" min={0} max={11} className="input tabular" value={inches} onChange={(e) => setHeightCm(ftInToCm(feet, Number(e.target.value) || 0))} />
                </div>
              </>
            ) : (
              <div className="field" style={{ gridColumn: 'span 2' }}>
                <label htmlFor="plan-cm" className="field-label">Height (cm)</label>
                <input id="plan-cm" type="number" min={90} max={260} className="input tabular" value={Math.round(heightCm)} onChange={(e) => setHeightCm(clampNumber(Number(e.target.value), 90, 260))} />
              </div>
            )}
          </div>

          <div className="form-grid-3">
            <div className="field">
              <label htmlFor="plan-start-w" className="field-label">Start ({unitLabel})</label>
              <input
                id="plan-start-w"
                type="number"
                step="0.1"
                className="input tabular"
                value={unitSystem === 'metric' ? Number(lbsToKg(startWeightLbs).toFixed(1)) : startWeightLbs}
                onChange={(e) => {
                  const v = Number(e.target.value) || 50;
                  setStartWeightLbs(unitSystem === 'metric' ? kgToLbs(v) : v);
                }}
              />
            </div>
            <div className="field">
              <label htmlFor="plan-cur-w" className="field-label">Current ({unitLabel})</label>
              <input
                id="plan-cur-w"
                type="number"
                step="0.1"
                className="input tabular"
                value={unitSystem === 'metric' ? Number(lbsToKg(currentWeightLbs).toFixed(1)) : currentWeightLbs}
                onChange={(e) => {
                  const v = Number(e.target.value) || 50;
                  setCurrentWeightLbs(unitSystem === 'metric' ? kgToLbs(v) : v);
                }}
              />
            </div>
            <div className="field">
              <label htmlFor="plan-goal-w" className="field-label">Goal ({unitLabel})</label>
              <input
                id="plan-goal-w"
                type="number"
                step="0.1"
                className="input tabular"
                value={unitSystem === 'metric' ? Number(lbsToKg(goalWeightLbs).toFixed(1)) : goalWeightLbs}
                onChange={(e) => {
                  const v = Number(e.target.value) || 50;
                  setGoalWeightLbs(unitSystem === 'metric' ? kgToLbs(v) : v);
                }}
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor="plan-activity" className="field-label">Activity Level</label>
            <select id="plan-activity" className="select" value={activityLevel} onChange={(e) => setActivityLevel(e.target.value as ActivityLevel)}>
              <option value="sedentary">Sedentary (desk job, little exercise)</option>
              <option value="light">Lightly Active (light exercise 1–3 days/wk)</option>
              <option value="moderate">Moderately Active (3–5 days/wk)</option>
              <option value="active">Active (hard exercise 6–7 days/wk)</option>
              <option value="very_active">Very Active (physical job + daily training)</option>
            </select>
          </div>

          <div className="field">
            <span className="field-label">Weekly Pace</span>
            <div className="pace-grid">
              {PACE_OPTIONS.map((p) => (
                <button
                  key={p}
                  type="button"
                  className={`pace-btn tabular ${Math.abs(weeklyPaceLbs - p) < 0.01 ? 'active' : ''}`}
                  onClick={() => setWeeklyPaceLbs(p)}
                >
                  {p === 0 ? 'Maintain' : p < 0 ? `Lose ${Math.abs(p)} lb/wk` : `Gain ${p} lb/wk`}
                </button>
              ))}
            </div>
          </div>

          <div
            style={{
              padding: 14,
              borderRadius: 'var(--radius-md)',
              background: 'var(--bg-canvas)',
              border: '1px solid var(--border-warm)',
            }}
          >
            <div className="form-grid-3 tabular" style={{ textAlign: 'center' }}>
              <div>
                <div className="helper-note">Daily Budget</div>
                <div style={{ fontSize: '1.3rem', fontWeight: 800, color: 'var(--accent)' }}>
                  {effectivePlanBudget.toLocaleString()}
                </div>
              </div>
              <div>
                <div className="helper-note">BMR / TDEE</div>
                <div style={{ fontSize: '1rem', fontWeight: 800 }}>
                  {planBmr} / {planTdee}
                </div>
              </div>
              <div>
                <div className="helper-note">BMI</div>
                <div style={{ fontSize: '1rem', fontWeight: 800 }}>
                  {planBmi} ({getBmiCategory(planBmi)})
                </div>
              </div>
            </div>
          </div>

          <div className="form-grid-2">
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.86rem', fontWeight: 600 }}>
              <input
                type="checkbox"
                checked={customBudgetOverride}
                onChange={(e) => {
                  setCustomBudgetOverride(e.target.checked);
                  if (e.target.checked) setCustomBudgetVal(recommendedBudget);
                }}
              />
              Custom calorie budget
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.86rem', fontWeight: 600 }}>
              <input
                type="checkbox"
                checked={addExerciseBonus}
                onChange={(e) => setAddExerciseBonus(e.target.checked)}
              />
              Add exercise calories to budget
            </label>
          </div>

          {customBudgetOverride && (
            <div className="field">
              <label htmlFor="plan-custom-budget" className="field-label">Manual Daily Budget (cals)</label>
              <input
                id="plan-custom-budget"
                type="number"
                min={1000}
                max={8000}
                className="input tabular"
                value={customBudgetVal}
                onChange={(e) => setCustomBudgetVal(clampNumber(Number(e.target.value), 1000, 8000))}
              />
            </div>
          )}

          <div className="field">
            <span className="field-label">Daily Nutrient Targets</span>
            <div className="form-grid-2">
              <div className="field">
                <label htmlFor="plan-protein" className="helper-note">Protein Goal (g)</label>
                <input id="plan-protein" type="number" min={20} max={400} className="input tabular" value={proteinGoalG} onChange={(e) => setProteinGoalG(clampNumber(Number(e.target.value), 20, 400))} />
              </div>
              <div className="field">
                <label htmlFor="plan-satfat" className="helper-note">Sat Fat Limit (g)</label>
                <input id="plan-satfat" type="number" min={5} max={100} className="input tabular" value={satFatLimitG} onChange={(e) => setSatFatLimitG(clampNumber(Number(e.target.value), 5, 100))} />
              </div>
              <div className="field">
                <label htmlFor="plan-sodium" className="helper-note">Sodium Limit (mg)</label>
                <input id="plan-sodium" type="number" min={500} max={6000} className="input tabular" value={sodiumLimitMg} onChange={(e) => setSodiumLimitMg(clampNumber(Number(e.target.value), 500, 6000))} />
              </div>
              <div className="field">
                <label htmlFor="plan-fiber" className="helper-note">Fiber Goal (g)</label>
                <input id="plan-fiber" type="number" min={5} max={120} className="input tabular" value={fiberGoalG} onChange={(e) => setFiberGoalG(clampNumber(Number(e.target.value), 5, 120))} />
              </div>
            </div>
          </div>

          <div className="field">
            <span className="field-label">Macro Split (%) — Protein {proteinPct}% · Carbs {carbsPct}% · Fat {fatPct}%</span>
            <div className="chip-row">
              <button type="button" className="chip-btn" onClick={() => applyMacroPreset(30, 40, 30)}>Balanced (30/40/30)</button>
              <button type="button" className="chip-btn" onClick={() => applyMacroPreset(40, 30, 30)}>High Protein (40/30/30)</button>
              <button type="button" className="chip-btn" onClick={() => applyMacroPreset(30, 25, 45)}>Low Carb (30/25/45)</button>
            </div>
          </div>

          <div className="field">
            <label htmlFor="plan-water" className="field-label">Daily Water Goal (fl oz)</label>
            <input id="plan-water" type="number" min={8} max={300} className="input tabular" value={dailyWaterGoalOz} onChange={(e) => setDailyWaterGoalOz(clampNumber(Number(e.target.value), 8, 300))} />
          </div>

          <button type="submit" id="save-plan-btn" className="btn btn-primary" disabled={saving}>
            <Save size={16} />
            {saving ? 'Saving…' : 'Save Plan'}
          </button>
        </form>
      ) : (
        <>
          <div className="goal-headline-row">
            <h2 className="goal-headline">{formatPaceLabel(profile.weeklyPaceLbs, profile.unitSystem)}</h2>
            <button type="button" className="text-action-btn" onClick={() => setTimeframe('Plan')}>
              Edit
            </button>
          </div>

          <section className="card" aria-label="Weight progress chart">
            <div className="card-header" style={{ alignItems: 'flex-start' }}>
              <h3 className="card-title">Weight</h3>
              <div style={{ textAlign: 'right' }}>
                {weightEntries.length >= 2 ? (
                  <>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontWeight: 800 }} className="tabular">
                      {totalDelta <= 0 ? (
                        <ArrowDown size={15} color="var(--under)" />
                      ) : (
                        <ArrowUp size={15} color="var(--accent)" />
                      )}
                      {formatWeight(Math.abs(totalDelta), profile.unitSystem)}
                    </div>
                    <div className="helper-note">since {formatNumericDate(refStartDate)}</div>
                  </>
                ) : weightEntries.length === 1 && firstEntry ? (
                  <>
                    <div className="helper-note" style={{ fontWeight: 700 }}>Starting weigh-in</div>
                    <div className="helper-note">{formatNumericDate(firstEntry.date)}</div>
                  </>
                ) : (
                  <div className="helper-note">No weigh-ins yet</div>
                )}
              </div>
            </div>

            <WeightChart
              entries={weightEntries}
              startWeightLbs={profile.startWeightLbs}
              startDate={profile.startDate}
              currentWeightLbs={latestWeight}
              goalWeightLbs={profile.goalWeightLbs}
              projectedDateStr={projection.projectedDateStr}
              timeframe={timeframe}
              unitSystem={profile.unitSystem}
            />

            <div className="weight-footer-row">
              <div>
                <div className="helper-note" style={{ fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  {hasWeightEntries && lastEntry
                    ? lastEntry.date === getTodayStr()
                      ? 'Today'
                      : `Latest · ${formatShortDate(lastEntry.date)}`
                    : 'Latest Weight'}
                </div>
                {hasWeightEntries ? (
                  <div className="tabular">
                    <span className="big-metric">{formatWeightValue(latestWeight, profile.unitSystem)}</span>
                    <span className="big-metric-unit">{profile.unitSystem === 'metric' ? 'kg' : 'lbs'}</span>
                  </div>
                ) : (
                  <>
                    <div className="tabular">
                      <span className="big-metric" style={{ color: 'var(--text-muted)' }}>—</span>
                    </div>
                    {hasSavedProfile && (
                      <div className="helper-note">
                        Plan: {formatWeight(profile.currentWeightLbs, profile.unitSystem)}
                      </div>
                    )}
                  </>
                )}
              </div>
              <button
                type="button"
                id="record-weight-btn"
                className="btn btn-brown"
                onClick={onOpenRecordWeight}
              >
                Record Weight
              </button>
            </div>
          </section>

          <section className="card" aria-label="Weight loss journey milestones">
            <div className="card-header" style={{ marginBottom: 4 }}>
              <h3 className="card-title">Journey</h3>
              <span className="helper-note tabular" style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                {!hasWeightEntries
                  ? 'Log weigh-ins to track'
                  : projection.daysToGoal !== null
                    ? `${projection.daysToGoal} days to goal`
                    : 'Maintain / adjust pace'}
              </span>
            </div>
            <div style={{ fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
              {hasWeightEntries ? (
                <>
                  <strong className="tabular" style={{ color: 'var(--text-primary)' }}>
                    {formatWeight(remainingToMilestone, profile.unitSystem)}
                  </strong>{' '}
                  to go until your next milestone.{' '}
                </>
              ) : (
                <>Record weigh-ins to track your progress and unlock milestones.{' '}</>
              )}
              <button
                type="button"
                className="text-action-btn"
                style={{ padding: 0 }}
                onClick={() => setShowTimeline((v) => !v)}
              >
                {showTimeline ? 'Hide timeline.' : 'View timeline.'}
              </button>
            </div>

            <div className="milestone-track-row">
              <div className="milestone-badge">
                <div className="milestone-circle">{hasWeightEntries && milestones.currentMilestone ? '🏅' : '🌱'}</div>
                <span className="milestone-pill tabular">
                  {hasWeightEntries && milestones.currentMilestone ? milestones.currentMilestone.label : 'Start'}
                </span>
              </div>

              <div className="milestone-bar-track">
                <div
                  className="milestone-bar-fill"
                  style={{ width: `${hasWeightEntries ? milestones.progressPct : 0}%` }}
                />
              </div>

              <div className="milestone-badge">
                <div className="milestone-circle locked">?</div>
                <span className="milestone-pill locked tabular">
                  {hasWeightEntries ? milestones.nextMilestone.label : '2 lbs'}
                </span>
              </div>
            </div>

            {showTimeline && (
              <div className="milestone-grid">
                {milestones.all.map((m) => (
                  <div key={m.lbs} className={`milestone-tile ${hasWeightEntries && m.achieved ? 'done' : ''}`}>
                    <div style={{ fontWeight: 800 }} className="tabular">{m.label}</div>
                    <div className="helper-note">{m.comparison}</div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="card" aria-label="More goals summary">
            <div className="card-header">
              <h3 className="card-title">More Goals</h3>
              <button type="button" className="text-action-btn" onClick={() => setTimeframe('Plan')}>
                Edit
              </button>
            </div>
            <div className="form-grid-2 tabular" style={{ fontSize: '0.88rem' }}>
              <div>
                <div className="helper-note">Daily Budget</div>
                <strong>{profile.dailyCalorieBudget.toLocaleString()} cals</strong>
              </div>
              <div>
                <div className="helper-note">Projected Goal</div>
                <strong>
                  {hasWeightEntries && projection.projectedDateStr
                    ? formatShortDate(projection.projectedDateStr)
                    : '—'}
                </strong>
              </div>
              <div>
                <div className="helper-note">Protein / Fiber</div>
                <strong>
                  {profile.proteinGoalG}g / {profile.fiberGoalG}g
                </strong>
              </div>
              <div>
                <div className="helper-note">Sat Fat / Sodium Limit</div>
                <strong>
                  {profile.satFatLimitG}g / {profile.sodiumLimitMg.toLocaleString()}mg
                </strong>
              </div>
            </div>
          </section>

          <section className="card" aria-label="Weigh-in history">
            <div
              className="card-header"
              style={{ marginBottom: showHistory ? 10 : 0, cursor: 'pointer' }}
              onClick={() => setShowHistory((v) => !v)}
            >
              <h3 className="card-title">Weigh-In History ({weightEntries.length})</h3>
              <button type="button" className="icon-btn" aria-label="Toggle history">
                {showHistory ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
              </button>
            </div>

            {showHistory && (
              weightEntries.length === 0 ? (
                <div className="empty-state">No weigh-ins saved yet. Tap Record Weight to start.</div>
              ) : (
                <div className="history-table-wrap">
                  <table className="history-table tabular">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Weight</th>
                        <th>Note</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {[...weightEntries].reverse().map((w) => (
                        <tr key={w.id}>
                          <td>{formatShortDate(w.date)}</td>
                          <td><strong>{formatWeight(w.weightLbs, profile.unitSystem)}</strong></td>
                          <td className="helper-note">{w.note || '—'}</td>
                          <td style={{ textAlign: 'right' }}>
                            <button
                              type="button"
                              className="icon-btn"
                              aria-label={`Delete weigh-in for ${w.date}`}
                              onClick={async () => {
                                const ok = await deleteWeightEntry(w.id);
                                if (ok) onToast('Weigh-in removed');
                              }}
                            >
                              <Trash2 size={14} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            )}
          </section>
        </>
      )}
    </>
  );
}

import { useState } from 'react';
import { Settings } from 'lucide-react';
import { calculateMacroTargetsG } from '../utils/calculations';
import type { WeightProfileData } from '../types';

interface CalorieRingProps {
  profile: WeightProfileData;
  foodCalories: number;
  exerciseCalories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  satFatG: number;
  sodiumMg: number;
  fiberG: number;
  isDoneLogging: boolean;
  streakDays: number;
  onToggleDone: (next: boolean) => void;
  onOpenSettings: () => void;
}

export function CalorieRing({
  profile,
  foodCalories,
  exerciseCalories,
  proteinG,
  carbsG,
  fatG,
  satFatG,
  sodiumMg,
  fiberG,
  isDoneLogging,
  streakDays,
  onToggleDone,
  onOpenSettings,
}: CalorieRingProps) {
  const [nutrientPage, setNutrientPage] = useState<0 | 1>(0);

  const bonus = profile.addExerciseBonus ? exerciseCalories : 0;
  const effectiveBudget = profile.dailyCalorieBudget + bonus;
  const remaining = effectiveBudget - foodCalories;
  const isOver = remaining < 0;
  const progress = Math.min(1, effectiveBudget > 0 ? foodCalories / effectiveBudget : 0);

  // Open horseshoe arc (240° sweep)
  const r = 56;
  const cx = 74;
  const cy = 70;
  const circumference = 2 * Math.PI * r;
  const arcLen = circumference * (240 / 360);
  const fillLen = arcLen * progress;

  const macros = calculateMacroTargetsG(
    profile.dailyCalorieBudget,
    profile.proteinPct,
    profile.carbsPct,
    profile.fatPct,
  );

  const page0 = [
    {
      label: 'Protein',
      value: Math.round(proteinG),
      target: profile.proteinGoalG,
      unit: 'g',
      color: 'var(--protein)',
    },
    {
      label: 'Sat Fat',
      value: Math.round(satFatG),
      target: profile.satFatLimitG,
      unit: 'g',
      color: satFatG > profile.satFatLimitG ? 'var(--over)' : 'var(--satfat)',
    },
    {
      label: 'Sodium',
      value: Math.round(sodiumMg),
      target: profile.sodiumLimitMg,
      unit: 'mg',
      color: sodiumMg > profile.sodiumLimitMg ? 'var(--over)' : 'var(--sodium)',
    },
  ];

  const page1 = [
    {
      label: 'Fiber',
      value: Math.round(fiberG),
      target: profile.fiberGoalG,
      unit: 'g',
      color: 'var(--fiber)',
    },
    {
      label: 'Carbs',
      value: Math.round(carbsG),
      target: macros.carbsG,
      unit: 'g',
      color: 'var(--carbs)',
    },
    {
      label: 'Total Fat',
      value: Math.round(fatG),
      target: macros.fatG,
      unit: 'g',
      color: 'var(--fat)',
    },
  ];

  const items = nutrientPage === 0 ? page0 : page1;

  return (
    <>
      <section className="card" aria-label="Daily calorie budget">
        <div className="card-header" style={{ marginBottom: 4 }}>
          <div className="card-title tabular">
            Budget: {effectiveBudget.toLocaleString()} cals
            {bonus > 0 && (
              <span className="helper-note" style={{ fontWeight: 600, marginLeft: 6 }}>
                ({profile.dailyCalorieBudget.toLocaleString()} + {bonus.toLocaleString()})
              </span>
            )}
          </div>
          <button
            type="button"
            id="budget-settings-btn"
            className="icon-btn"
            onClick={onOpenSettings}
            aria-label="Edit calorie budget and goals"
          >
            <Settings size={19} />
          </button>
        </div>

        <div className="budget-grid">
          <div className="budget-side">
            <span className="budget-side-label">Food</span>
            <span className="budget-side-val tabular">{Math.round(foodCalories).toLocaleString()}</span>
          </div>

          <div className="ring-wrap">
            <svg viewBox="0 0 148 128" className="ring-svg" aria-hidden="true">
              <circle
                cx={cx}
                cy={cy}
                r={r}
                fill="none"
                stroke="#e9e4dc"
                strokeWidth="12"
                strokeLinecap="round"
                strokeDasharray={`${arcLen} ${circumference}`}
                transform={`rotate(150 ${cx} ${cy})`}
              />
              {fillLen > 0 && (
                <circle
                  cx={cx}
                  cy={cy}
                  r={r}
                  fill="none"
                  stroke={isOver ? 'var(--over)' : 'var(--under)'}
                  strokeWidth="12"
                  strokeLinecap="round"
                  strokeDasharray={`${fillLen} ${circumference}`}
                  transform={`rotate(150 ${cx} ${cy})`}
                  style={{ transition: 'stroke-dasharray 0.35s ease' }}
                />
              )}
            </svg>
            <div className="ring-center">
              <span
                className="ring-number tabular"
                style={{ color: isOver ? 'var(--over)' : 'var(--under)' }}
              >
                {Math.abs(Math.round(remaining)).toLocaleString()}
              </span>
              <span className="ring-status">{isOver ? 'Over' : 'Under'}</span>
            </div>
          </div>

          <div className="budget-side">
            <span className="budget-side-label">Exercise</span>
            <span className="budget-side-val tabular">{Math.round(exerciseCalories).toLocaleString()}</span>
          </div>
        </div>

        <div className="nutrient-strip">
          {items.map((n) => {
            const pct = Math.min(100, n.target > 0 ? Math.round((n.value / n.target) * 100) : 0);
            return (
              <div key={n.label} className="nutrient-col">
                <span className="nutrient-name">{n.label}</span>
                <div className="nutrient-track">
                  <div
                    className="nutrient-fill"
                    style={{ width: `${pct}%`, backgroundColor: n.color }}
                  />
                </div>
                <span className="nutrient-val tabular">
                  <strong>{n.value.toLocaleString()}</strong> / {n.target.toLocaleString()}
                  {n.unit}
                </span>
              </div>
            );
          })}
        </div>

        <div className="pager-dots" role="tablist" aria-label="Nutrient pages">
          <button
            type="button"
            id="nutrient-page-0"
            role="tab"
            aria-selected={nutrientPage === 0}
            aria-label="Protein, Saturated Fat, and Sodium"
            className={`pager-dot ${nutrientPage === 0 ? 'active' : ''}`}
            onClick={() => setNutrientPage(0)}
          />
          <button
            type="button"
            id="nutrient-page-1"
            role="tab"
            aria-selected={nutrientPage === 1}
            aria-label="Fiber, Carbs, and Total Fat"
            className={`pager-dot ${nutrientPage === 1 ? 'active' : ''}`}
            onClick={() => setNutrientPage(1)}
          />
        </div>
      </section>

      <section className="card done-logging-card" aria-label="Done logging toggle">
        <div>
          <h2 className="done-logging-title">Done Logging</h2>
          <div className="done-logging-sub tabular">
            Streak: {streakDays} {streakDays === 1 ? 'day' : 'days'}
          </div>
        </div>
        <button
          type="button"
          id="done-logging-toggle"
          role="switch"
          aria-checked={isDoneLogging}
          aria-label="Mark day as done logging"
          className={`toggle-switch ${isDoneLogging ? 'on' : ''}`}
          onClick={() => onToggleDone(!isDoneLogging)}
        >
          <span className="toggle-knob" />
        </button>
      </section>
    </>
  );
}

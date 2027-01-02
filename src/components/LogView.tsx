import { useMemo } from 'react';
import { Droplets, Dumbbell, Minus, Plus, Trash2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { MEAL_ORDER, type FoodEntry, type MealType } from '../types';
import {
  calculateLoggingStreak,
  calculateMealSuggestions,
  formatWater,
  getTodayStr,
  shiftDateStr,
} from '../utils/calculations';
import { CalorieRing } from './CalorieRing';
import { MealSection } from './MealSection';

interface LogViewProps {
  onOpenAddFood: (mealType: MealType) => void;
  onEditFoodEntry: (entry: FoodEntry) => void;
  onSaveMealFromEntries: (mealType: MealType, entries: FoodEntry[]) => void;
  onOpenExerciseModal: () => void;
  onOpenGoalsPlan: () => void;
  onToast: (message: string) => void;
}

export function LogView({
  onOpenAddFood,
  onEditFoodEntry,
  onSaveMealFromEntries,
  onOpenExerciseModal,
  onOpenGoalsPlan,
  onToast,
}: LogViewProps) {
  const {
    profile,
    selectedDate,
    foodEntries,
    exerciseEntries,
    dailyStatuses,
    deleteFoodEntry,
    copyMealFromYesterday,
    deleteExerciseEntry,
    toggleDoneLogging,
    adjustWater,
  } = useApp();

  const todayStr = getTodayStr();
  const yesterdayStr = shiftDateStr(selectedDate, -1);

  const dayFoods = useMemo(
    () => foodEntries.filter((f) => f.date === selectedDate),
    [foodEntries, selectedDate],
  );
  const dayExercises = useMemo(
    () => exerciseEntries.filter((e) => e.date === selectedDate),
    [exerciseEntries, selectedDate],
  );
  const dayStatus = useMemo(
    () => dailyStatuses.find((s) => s.date === selectedDate),
    [dailyStatuses, selectedDate],
  );

  const totals = useMemo(
    () =>
      dayFoods.reduce(
        (acc, f) => ({
          calories: acc.calories + f.calories,
          proteinG: acc.proteinG + f.proteinG,
          carbsG: acc.carbsG + f.carbsG,
          fatG: acc.fatG + f.fatG,
          satFatG: acc.satFatG + f.satFatG,
          sodiumMg: acc.sodiumMg + f.sodiumMg,
          fiberG: acc.fiberG + f.fiberG,
        }),
        {
          calories: 0,
          proteinG: 0,
          carbsG: 0,
          fatG: 0,
          satFatG: 0,
          sodiumMg: 0,
          fiberG: 0,
        },
      ),
    [dayFoods],
  );

  const exerciseCalories = useMemo(
    () => dayExercises.reduce((sum, e) => sum + e.caloriesBurned, 0),
    [dayExercises],
  );

  const mealTargets = useMemo(() => calculateMealSuggestions(profile), [profile]);
  const { streakDays } = useMemo(
    () => calculateLoggingStreak(dailyStatuses, foodEntries, todayStr),
    [dailyStatuses, foodEntries, todayStr],
  );

  const waterOz = dayStatus?.waterOz ?? 0;
  const waterGoalOz = profile.dailyWaterGoalOz;
  const waterPct = Math.min(100, waterGoalOz > 0 ? Math.round((waterOz / waterGoalOz) * 100) : 0);

  return (
    <>
      <h1 className="sr-only">Daily Food and Calorie Log</h1>

      <CalorieRing
        profile={profile}
        foodCalories={totals.calories}
        exerciseCalories={exerciseCalories}
        proteinG={totals.proteinG}
        carbsG={totals.carbsG}
        fatG={totals.fatG}
        satFatG={totals.satFatG}
        sodiumMg={totals.sodiumMg}
        fiberG={totals.fiberG}
        isDoneLogging={dayStatus?.isDoneLogging ?? false}
        streakDays={streakDays}
        onToggleDone={async (next) => {
          const ok = await toggleDoneLogging(selectedDate, next);
          if (ok) onToast(next ? 'Marked day done logging' : 'Day reopened for logging');
        }}
        onOpenSettings={onOpenGoalsPlan}
      />

      <div className="section-heading-row">
        <h2 className="section-heading">Meals</h2>
        <button type="button" className="text-action-btn" onClick={onOpenGoalsPlan}>
          Edit Targets
        </button>
      </div>

      {MEAL_ORDER.map((mealType) => {
        const target = mealTargets.find((t) => t.mealType === mealType)!;
        const entries = dayFoods.filter((f) => f.mealType === mealType);
        const hasYesterday = foodEntries.some(
          (f) => f.date === yesterdayStr && f.mealType === mealType,
        );
        return (
          <MealSection
            key={mealType}
            mealType={mealType}
            target={target}
            entries={entries}
            hasYesterdayEntries={hasYesterday}
            onAddFood={onOpenAddFood}
            onEditEntry={onEditFoodEntry}
            onSaveMeal={onSaveMealFromEntries}
            onDeleteEntry={async (id) => {
              const ok = await deleteFoodEntry(id);
              if (ok) onToast('Entry removed');
            }}
            onCopyYesterday={async (mt) => {
              const ok = await copyMealFromYesterday(selectedDate, mt);
              if (ok) onToast(`Copied yesterday's ${target.label}`);
            }}
          />
        );
      })}

      <div className="two-col-grid">
        <section className="card" aria-label="Exercise">
          <div className="card-header">
            <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              <Dumbbell size={17} color="var(--accent)" />
              Exercise
            </h3>
            <span className="meal-kcal tabular">{Math.round(exerciseCalories)} cals</span>
          </div>

          {dayExercises.length === 0 ? (
            <div className="helper-note" style={{ marginBottom: 12 }}>
              Log walks, strength training, or other workouts to track active burn.
              {!profile.addExerciseBonus && ' (Bonus calories turned off in Plan.)'}
            </div>
          ) : (
            <ul className="meal-items" style={{ borderTop: 'none', marginTop: 0, marginBottom: 12 }}>
              {dayExercises.map((ex) => (
                <li key={ex.id} className="meal-item-row">
                  <div className="meal-item-info">
                    <div className="meal-item-name">{ex.name}</div>
                    <div className="meal-item-sub tabular">
                      {ex.durationMin} min · {ex.intensity}
                    </div>
                  </div>
                  <div className="meal-item-right">
                    <span className="meal-item-cal tabular">+{Math.round(ex.caloriesBurned)}</span>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label={`Delete ${ex.name}`}
                      onClick={async () => {
                        const ok = await deleteExerciseEntry(ex.id);
                        if (ok) onToast('Workout removed');
                      }}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <button
            type="button"
            id="log-exercise-btn"
            className="add-inline-btn"
            onClick={onOpenExerciseModal}
          >
            <Plus size={15} />
            Log Exercise
          </button>
        </section>

        <section className="card" aria-label="Water intake">
          <div className="card-header">
            <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              <Droplets size={17} color="var(--water)" />
              Water
            </h3>
            <span className="meal-kcal tabular">
              {formatWater(waterOz, profile.unitSystem)} / {formatWater(waterGoalOz, profile.unitSystem)}
            </span>
          </div>

          <div className="water-bar-track" aria-label={`Water progress ${waterPct}%`}>
            <div className="water-bar-fill" style={{ width: `${waterPct}%` }} />
          </div>
          <div className="helper-note tabular" style={{ marginTop: 6 }}>
            {waterPct}% of daily goal
          </div>

          <div className="water-controls">
            <button
              type="button"
              id="water-minus-8"
              className="btn btn-secondary btn-sm"
              disabled={waterOz <= 0}
              onClick={() => adjustWater(selectedDate, -8)}
            >
              <Minus size={14} />8 oz
            </button>
            <button
              type="button"
              id="water-plus-8"
              className="btn btn-secondary btn-sm"
              onClick={() => adjustWater(selectedDate, 8)}
            >
              <Plus size={14} />8 oz
            </button>
            <button
              type="button"
              id="water-plus-16"
              className="btn btn-secondary btn-sm"
              onClick={() => adjustWater(selectedDate, 16)}
            >
              <Plus size={14} />16 oz
            </button>
          </div>
        </section>
      </div>
    </>
  );
}

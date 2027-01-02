import { BookmarkPlus, Copy, Flame, Plus, Target, Trash2 } from 'lucide-react';
import type { FoodEntry, MealNutrientTarget, MealType } from '../types';

interface MealSectionProps {
  mealType: MealType;
  target: MealNutrientTarget;
  entries: FoodEntry[];
  hasYesterdayEntries: boolean;
  onAddFood: (mealType: MealType) => void;
  onEditEntry: (entry: FoodEntry) => void;
  onDeleteEntry: (id: string) => void;
  onCopyYesterday: (mealType: MealType) => void;
  onSaveMeal: (mealType: MealType, entries: FoodEntry[]) => void;
}

export function MealSection({
  mealType,
  target,
  entries,
  hasYesterdayEntries,
  onAddFood,
  onEditEntry,
  onDeleteEntry,
  onCopyYesterday,
  onSaveMeal,
}: MealSectionProps) {
  const totalCalories = entries.reduce((sum, e) => sum + e.calories, 0);
  const totalProtein = entries.reduce((sum, e) => sum + e.proteinG, 0);
  const totalSatFat = entries.reduce((sum, e) => sum + e.satFatG, 0);
  const totalSodium = entries.reduce((sum, e) => sum + e.sodiumMg, 0);
  const totalFiber = entries.reduce((sum, e) => sum + e.fiberG, 0);

  return (
    <article className="card meal-card" id={`meal-card-${mealType}`}>
      <div className="meal-header">
        <div>
          <div className="meal-title-row">
            <h3 className="meal-title">{target.label}</h3>
            {entries.length > 0 && (
              <span className="meal-kcal tabular">{Math.round(totalCalories)} cals</span>
            )}
          </div>
          <div className="meal-meta">
            <div className="meal-meta-line tabular">
              <Flame size={13} color="var(--text-muted)" />
              {entries.length === 0 ? (
                <span>{target.calories} calories suggested</span>
              ) : (
                <span>
                  {Math.round(totalCalories)} / {target.calories} suggested calories
                </span>
              )}
            </div>
            <div className="meal-meta-line tabular">
              <Target size={13} color="var(--text-muted)" />
              <span>
                {entries.length === 0
                  ? `${target.proteinG}g protein · ${target.satFatG}g sat fat · ${target.sodiumMg}mg sodium · ${target.fiberG}g fiber`
                  : `${Math.round(totalProtein)}g protein · ${Math.round(totalSatFat)}g sat fat · ${Math.round(totalSodium)}mg sodium · ${Math.round(totalFiber)}g fiber`}
              </span>
            </div>
          </div>
        </div>
      </div>

      {entries.length > 0 && (
        <ul className="meal-items">
          {entries.map((entry) => (
            <li key={entry.id} className="meal-item-row">
              <div
                className="meal-item-info"
                role="button"
                tabIndex={0}
                onClick={() => onEditEntry(entry)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onEditEntry(entry);
                  }
                }}
                style={{ cursor: 'pointer' }}
              >
                <div className="meal-item-name">
                  {entry.name}
                  {entry.isQuickAdd && <span className="badge-soft">Quick</span>}
                </div>
                <div className="meal-item-sub tabular">
                  {entry.brand ? `${entry.brand} · ` : ''}
                  {entry.servingAmount} {entry.servingUnit} · P {Math.round(entry.proteinG)}g · C{' '}
                  {Math.round(entry.carbsG)}g · F {Math.round(entry.fatG)}g
                </div>
              </div>
              <div className="meal-item-right">
                <span className="meal-item-cal tabular">{Math.round(entry.calories)}</span>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={`Delete ${entry.name}`}
                  onClick={() => onDeleteEntry(entry.id)}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="meal-footer" style={{ flexWrap: 'wrap', gap: 8 }}>
        <button
          type="button"
          id={`add-food-${mealType}`}
          className="add-inline-btn"
          onClick={() => onAddFood(mealType)}
        >
          <Plus size={15} />
          Add Food
        </button>

        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          {entries.length > 0 && (
            <button
              type="button"
              id={`save-meal-${mealType}`}
              className="text-action-btn"
              onClick={() => onSaveMeal(mealType, entries)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
            >
              <BookmarkPlus size={13} />
              Save Meal
            </button>
          )}
          {hasYesterdayEntries && (
            <button
              type="button"
              id={`copy-yesterday-${mealType}`}
              className="text-action-btn"
              onClick={() => onCopyYesterday(mealType)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
            >
              <Copy size={13} />
              Copy Yesterday
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

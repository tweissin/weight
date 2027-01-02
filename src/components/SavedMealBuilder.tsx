import { useMemo, useState } from 'react';
import { ArrowLeft, Check, Plus, Search, Trash2 } from 'lucide-react';
import {
  MAX_SAVED_MEAL_ITEMS,
  MEAL_LABELS,
  MEAL_ORDER,
  type FoodItemSnapshot,
  type MealType,
  type NewSavedMealInput,
  type SavedMeal,
} from '../types';
import { clampNumber, roundNutrient } from '../utils/calculations';
import {
  buildServingOptions,
  computeSavedMealTotals,
  convertServingAmount,
  scaleNutrition,
  type ServingOption,
} from '../utils/servings';
import type { PickableFood } from './RecipeBuilder';

interface SavedMealBuilderProps {
  existingMeal: SavedMeal | null;
  initialItems?: FoodItemSnapshot[];
  initialMealType: MealType;
  pickableFoods: PickableFood[];
  saving: boolean;
  onCancel: () => void;
  onSave: (input: NewSavedMealInput) => Promise<void>;
}

export function SavedMealBuilder({
  existingMeal,
  initialItems,
  initialMealType,
  pickableFoods,
  saving,
  onCancel,
  onSave,
}: SavedMealBuilderProps) {
  const [name, setName] = useState(existingMeal?.name ?? '');
  const [defaultMealType, setDefaultMealType] = useState<MealType>(
    existingMeal?.defaultMealType ?? initialMealType,
  );
  const [items, setItems] = useState<FoodItemSnapshot[]>(
    (existingMeal?.items ?? initialItems ?? []).slice(0, MAX_SAVED_MEAL_ITEMS),
  );

  // Embedded item picker state
  const [query, setQuery] = useState('');
  const [pickedFood, setPickedFood] = useState<PickableFood | null>(null);
  const [pickedOptions, setPickedOptions] = useState<ServingOption[]>([]);
  const [pickedOptionId, setPickedOptionId] = useState<string>('native');
  const [pickedAmountStr, setPickedAmountStr] = useState<string>('1');

  const totals = useMemo(() => computeSavedMealTotals(items), [items]);

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    const out: PickableFood[] = [];
    const seen = new Set<string>();
    for (const item of pickableFoods) {
      const dedupKey = `${item.name.toLowerCase()}|${item.brand.toLowerCase()}|${item.recipeId || ''}`;
      if (seen.has(dedupKey)) continue;
      if (
        q &&
        !item.name.toLowerCase().includes(q) &&
        !item.brand.toLowerCase().includes(q)
      ) {
        continue;
      }
      seen.add(dedupKey);
      out.push(item);
      if (out.length >= 10) break;
    }
    return out;
  }, [pickableFoods, query]);

  const activeOption =
    pickedOptions.find((o) => o.id === pickedOptionId) ?? pickedOptions[0] ?? null;
  const parsedAmount = clampNumber(Number(pickedAmountStr) || 1, 0.05, 5000);
  const previewBaseServings = activeOption ? parsedAmount * activeOption.baseFactor : 1;
  const previewNutrition = pickedFood ? scaleNutrition(pickedFood, previewBaseServings) : null;

  const handleSelectItem = (food: PickableFood) => {
    const opts = buildServingOptions(food);
    setPickedFood(food);
    setPickedOptions(opts);
    setPickedOptionId(opts[0]?.id ?? 'native');
    setPickedAmountStr(String(opts[0]?.defaultAmount ?? 1));
  };

  const handleSwitchUnit = (nextOpt: ServingOption) => {
    if (!activeOption) return;
    const converted = convertServingAmount(parsedAmount, activeOption, nextOpt);
    setPickedOptionId(nextOpt.id);
    setPickedAmountStr(String(converted));
  };

  const handleAddItem = () => {
    if (!pickedFood || !activeOption || !previewNutrition) return;
    if (items.length >= MAX_SAVED_MEAL_ITEMS) return;
    const grams =
      activeOption.gramsPerUnit && activeOption.gramsPerUnit > 0
        ? roundNutrient(parsedAmount * activeOption.gramsPerUnit, 1)
        : undefined;
    const snapshot: FoodItemSnapshot = {
      name: pickedFood.name,
      brand: pickedFood.brand,
      servingAmount: roundNutrient(parsedAmount, 2),
      servingUnit: activeOption.logUnit.slice(0, 40),
      calories: previewNutrition.calories,
      proteinG: previewNutrition.proteinG,
      carbsG: previewNutrition.carbsG,
      fatG: previewNutrition.fatG,
      satFatG: previewNutrition.satFatG,
      sodiumMg: previewNutrition.sodiumMg,
      fiberG: previewNutrition.fiberG,
    };
    if (grams !== undefined && grams >= 0.1) {
      snapshot.grams = clampNumber(grams, 0.1, 50000);
    }
    setItems((prev) => [...prev, snapshot]);
    setPickedFood(null);
    setQuery('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || items.length === 0) return;
    await onSave({
      name: name.trim(),
      defaultMealType,
      items,
      isFavorite: existingMeal?.isFavorite ?? false,
    });
  };

  const canAddMore = items.length < MAX_SAVED_MEAL_ITEMS;

  return (
    <form className="form-grid" onSubmit={handleSubmit}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <button
          type="button"
          className="text-action-btn"
          onClick={onCancel}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 4, paddingLeft: 0 }}
        >
          <ArrowLeft size={14} />
          Back to Meals
        </button>
        <span className="helper-note tabular">
          {items.length}/{MAX_SAVED_MEAL_ITEMS} items
        </span>
      </div>

      <div className="field">
        <label htmlFor="saved-meal-name" className="field-label">
          Meal Name *
        </label>
        <input
          id="saved-meal-name"
          required
          maxLength={120}
          className="input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g., Usual Weekday Breakfast"
        />
      </div>

      <div className="field">
        <span className="field-label">Default Meal</span>
        <div className="chip-row">
          {MEAL_ORDER.map((m) => (
            <button
              key={m}
              type="button"
              className={`chip-btn ${defaultMealType === m ? 'active' : ''}`}
              onClick={() => setDefaultMealType(m)}
            >
              {MEAL_LABELS[m]}
            </button>
          ))}
        </div>
      </div>

      <div className="builder-summary-card">
        <div>
          <div className="helper-note" style={{ fontWeight: 700, textTransform: 'uppercase', fontSize: '0.68rem' }}>
            Meal Total ({items.length} items)
          </div>
          <div style={{ fontSize: '1.35rem', fontWeight: 800 }} className="tabular">
            {totals.totalCalories} cals
          </div>
          <div className="helper-note tabular">
            P {totals.totalProteinG}g · C {totals.totalCarbsG}g · F {totals.totalFatG}g · Fib{' '}
            {totals.totalFiberG}g · Na {totals.totalSodiumMg}mg
          </div>
        </div>
      </div>

      <div className="field">
        <span className="field-label">Included Foods ({items.length})</span>
        {items.length === 0 ? (
          <div className="empty-state" style={{ padding: '12px 10px' }}>
            Search below to add foods or recipes.
          </div>
        ) : (
          <ul className="builder-item-list">
            {items.map((item, idx) => (
              <li key={`${item.name}-${idx}`} className="builder-item-row">
                <div className="builder-item-info">
                  <div className="food-result-name" style={{ fontSize: '0.84rem' }}>
                    {item.name}
                  </div>
                  <div className="food-result-sub tabular">
                    {item.servingAmount} {item.servingUnit} · P {item.proteinG}g · C {item.carbsG}g
                    · F {item.fatG}g
                  </div>
                </div>
                <span className="meal-item-cal tabular">{Math.round(item.calories)}</span>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={`Remove ${item.name}`}
                  onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                >
                  <Trash2 size={14} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {canAddMore && (
        <div className="builder-picker-box">
          <div className="field-label" style={{ marginBottom: 6 }}>
            Add Item
          </div>

          {pickedFood && activeOption && previewNutrition ? (
            <div className="form-grid" style={{ gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>{pickedFood.name}</div>
                  <div className="helper-note">
                    {pickedFood.brand ? `${pickedFood.brand} · ` : ''}
                    {previewNutrition.calories} cals (P {previewNutrition.proteinG}g / C{' '}
                    {previewNutrition.carbsG}g / F {previewNutrition.fatG}g)
                  </div>
                </div>
                <button type="button" className="text-action-btn" onClick={() => setPickedFood(null)}>
                  Change
                </button>
              </div>

              {pickedOptions.length > 1 && (
                <div className="chip-row" aria-label="Item unit">
                  {pickedOptions.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={`chip-btn ${opt.id === activeOption.id ? 'active' : ''}`}
                      onClick={() => handleSwitchUnit(opt)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}

              <div className="form-grid-2">
                <input
                  type="number"
                  step="any"
                  min="0.05"
                  max="5000"
                  aria-label="Item amount"
                  className="input tabular"
                  value={pickedAmountStr}
                  onChange={(e) => setPickedAmountStr(e.target.value)}
                />
                <button
                  type="button"
                  id="saved-meal-add-item-confirm"
                  className="btn btn-secondary"
                  onClick={handleAddItem}
                >
                  <Plus size={15} />
                  Add {activeOption.label}
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="search-box">
                <Search size={15} />
                <input
                  type="search"
                  className="search-input"
                  style={{ fontSize: '0.86rem', paddingTop: 8, paddingBottom: 8 }}
                  placeholder="Search foods or recipes…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
              <div className="builder-search-results">
                {searchResults.map((food) => (
                  <button
                    key={food.key}
                    type="button"
                    className="builder-search-row"
                    onClick={() => handleSelectItem(food)}
                  >
                    <div style={{ minWidth: 0, textAlign: 'left' }}>
                      <div className="food-result-name" style={{ fontSize: '0.82rem' }}>
                        {food.name}{' '}
                        {food.recipeId && <span className="badge-soft badge-accent">Recipe</span>}
                      </div>
                      <div className="food-result-sub tabular">
                        {Math.round(food.calories)} cals per{' '}
                        {food.servingSize !== 1 ? `${food.servingSize} ` : ''}
                        {food.servingUnit}
                      </div>
                    </div>
                    <Plus size={15} color="var(--accent)" />
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" className="btn btn-secondary" onClick={onCancel}>
          Cancel
        </button>
        <button
          type="submit"
          id="saved-meal-save-btn"
          className="btn btn-primary"
          style={{ flex: 1 }}
          disabled={saving || !name.trim() || items.length === 0}
        >
          <Check size={15} />
          {saving ? 'Saving…' : existingMeal ? 'Update Meal' : 'Save Meal'}
        </button>
      </div>
    </form>
  );
}

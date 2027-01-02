import { useMemo, useState } from 'react';
import { ArrowLeft, Check, Plus, Search, Trash2 } from 'lucide-react';
import {
  ALLOWED_FOOD_CATEGORIES,
  MAX_RECIPE_INGREDIENTS,
  MEAL_LABELS,
  type FoodCategory,
  type FoodItemSnapshot,
  type MealType,
  type NewRecipeInput,
  type Recipe,
} from '../types';
import { clampNumber, roundNutrient } from '../utils/calculations';
import {
  buildServingOptions,
  computeRecipeNutrition,
  convertServingAmount,
  scaleNutrition,
  type ServingOption,
} from '../utils/servings';

export interface PickableFood {
  key: string;
  name: string;
  brand: string;
  servingSize: number;
  servingUnit: string;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  satFatG: number;
  sodiumMg: number;
  fiberG: number;
  gramsPerServing?: number;
  mlPerServing?: number;
  lastDate?: string;
  customId?: string;
  recipeId?: string;
  isFavorite?: boolean;
}

interface RecipeBuilderProps {
  existingRecipe: Recipe | null;
  pickableFoods: PickableFood[];
  mealType: MealType;
  saving: boolean;
  onCancel: () => void;
  onSave: (input: NewRecipeInput, logNow: boolean) => Promise<void>;
}

export function RecipeBuilder({
  existingRecipe,
  pickableFoods,
  mealType,
  saving,
  onCancel,
  onSave,
}: RecipeBuilderProps) {
  const [name, setName] = useState(existingRecipe?.name ?? '');
  const [category, setCategory] = useState<FoodCategory>(existingRecipe?.category ?? 'meals');
  const [servingsStr, setServingsStr] = useState(String(existingRecipe?.servings ?? 4));
  const [servingLabel, setServingLabel] = useState(existingRecipe?.servingLabel ?? 'serving');
  const [totalGramsStr, setTotalGramsStr] = useState(
    existingRecipe?.totalGrams ? String(existingRecipe.totalGrams) : '',
  );
  const [notes, setNotes] = useState(existingRecipe?.notes ?? '');
  const [ingredients, setIngredients] = useState<FoodItemSnapshot[]>(
    existingRecipe?.ingredients ?? [],
  );
  const [logNow, setLogNow] = useState(!existingRecipe);

  // Embedded ingredient picker state
  const [query, setQuery] = useState('');
  const [pickedFood, setPickedFood] = useState<PickableFood | null>(null);
  const [pickedOptions, setPickedOptions] = useState<ServingOption[]>([]);
  const [pickedOptionId, setPickedOptionId] = useState<string>('native');
  const [pickedAmountStr, setPickedAmountStr] = useState<string>('1');

  const safeServings = clampNumber(Number(servingsStr) || 1, 0.5, 100);
  const totalGramsOverride =
    totalGramsStr.trim() !== '' && Number(totalGramsStr) >= 1 ? Number(totalGramsStr) : undefined;

  const { total, perServing, computedTotalGrams } = useMemo(
    () => computeRecipeNutrition(ingredients, safeServings, totalGramsOverride),
    [ingredients, safeServings, totalGramsOverride],
  );

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    const out: PickableFood[] = [];
    const seen = new Set<string>();
    for (const item of pickableFoods) {
      if (item.recipeId) continue; // Avoid recursive self-references in recipes
      const dedupKey = `${item.name.toLowerCase()}|${item.brand.toLowerCase()}`;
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

  const handleSelectIngredient = (food: PickableFood) => {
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

  const handleAddIngredient = () => {
    if (!pickedFood || !activeOption || !previewNutrition) return;
    if (ingredients.length >= MAX_RECIPE_INGREDIENTS) return;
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
    setIngredients((prev) => [...prev, snapshot]);
    setPickedFood(null);
    setQuery('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || ingredients.length === 0) return;
    await onSave(
      {
        name: name.trim(),
        category,
        servings: safeServings,
        servingLabel: servingLabel.trim() || 'serving',
        ingredients,
        totalGrams: totalGramsOverride,
        notes: notes.trim(),
        isFavorite: existingRecipe?.isFavorite ?? false,
      },
      !existingRecipe && logNow,
    );
  };

  const canAddMore = ingredients.length < MAX_RECIPE_INGREDIENTS;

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
          Back to Recipes
        </button>
        <span className="helper-note tabular">
          {ingredients.length}/{MAX_RECIPE_INGREDIENTS} ingredients
        </span>
      </div>

      <div className="field">
        <label htmlFor="recipe-name" className="field-label">
          Recipe Name *
        </label>
        <input
          id="recipe-name"
          required
          maxLength={120}
          className="input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g., Turkey Chili"
        />
      </div>

      <div className="form-grid-3">
        <div className="field">
          <label htmlFor="recipe-servings" className="field-label">
            Yield (servings) *
          </label>
          <input
            id="recipe-servings"
            type="number"
            min="0.5"
            max="100"
            step="0.5"
            required
            className="input tabular"
            value={servingsStr}
            onChange={(e) => setServingsStr(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="recipe-label" className="field-label">
            Serving Label *
          </label>
          <input
            id="recipe-label"
            required
            maxLength={40}
            className="input"
            value={servingLabel}
            onChange={(e) => setServingLabel(e.target.value)}
            placeholder="bowl, slice…"
          />
        </div>
        <div className="field">
          <label htmlFor="recipe-cat" className="field-label">
            Category
          </label>
          <select
            id="recipe-cat"
            className="select"
            value={category}
            onChange={(e) => setCategory(e.target.value as FoodCategory)}
          >
            {ALLOWED_FOOD_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c.charAt(0).toUpperCase() + c.slice(1)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Live nutrition summary */}
      <div className="builder-summary-card">
        <div>
          <div className="helper-note" style={{ fontWeight: 700, textTransform: 'uppercase', fontSize: '0.68rem' }}>
            Per {servingLabel.trim() || 'serving'} ({safeServings} yield)
          </div>
          <div style={{ fontSize: '1.35rem', fontWeight: 800 }} className="tabular">
            {perServing.calories} cals
          </div>
          <div className="helper-note tabular">
            P {perServing.proteinG}g · C {perServing.carbsG}g · F {perServing.fatG}g · Fib{' '}
            {perServing.fiberG}g · Na {perServing.sodiumMg}mg
          </div>
        </div>
        <div className="builder-summary-total tabular">
          Whole recipe: <strong>{total.calories} cals</strong>
          {computedTotalGrams ? ` · ${computedTotalGrams}g` : ''}
        </div>
      </div>

      {/* Current ingredients */}
      <div className="field">
        <span className="field-label">Ingredients ({ingredients.length})</span>
        {ingredients.length === 0 ? (
          <div className="empty-state" style={{ padding: '12px 10px' }}>
            Search below to add ingredients.
          </div>
        ) : (
          <ul className="builder-item-list">
            {ingredients.map((ing, idx) => (
              <li key={`${ing.name}-${idx}`} className="builder-item-row">
                <div className="builder-item-info">
                  <div className="food-result-name" style={{ fontSize: '0.84rem' }}>
                    {ing.name}
                  </div>
                  <div className="food-result-sub tabular">
                    {ing.servingAmount} {ing.servingUnit}
                    {ing.grams ? ` (${ing.grams}g)` : ''} · P {ing.proteinG}g · C {ing.carbsG}g · F{' '}
                    {ing.fatG}g
                  </div>
                </div>
                <span className="meal-item-cal tabular">{Math.round(ing.calories)}</span>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={`Remove ${ing.name}`}
                  onClick={() => setIngredients((prev) => prev.filter((_, i) => i !== idx))}
                >
                  <Trash2 size={14} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Add ingredient picker */}
      {canAddMore && (
        <div className="builder-picker-box">
          <div className="field-label" style={{ marginBottom: 6 }}>
            Add Ingredient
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
                <div className="chip-row" aria-label="Ingredient unit">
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
                  aria-label="Ingredient amount"
                  className="input tabular"
                  value={pickedAmountStr}
                  onChange={(e) => setPickedAmountStr(e.target.value)}
                />
                <button
                  type="button"
                  id="recipe-add-ingredient-confirm"
                  className="btn btn-secondary"
                  onClick={handleAddIngredient}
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
                  placeholder="Search catalog, custom, or recent foods…"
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
                    onClick={() => handleSelectIngredient(food)}
                  >
                    <div style={{ minWidth: 0, textAlign: 'left' }}>
                      <div className="food-result-name" style={{ fontSize: '0.82rem' }}>
                        {food.name}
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

      <div className="form-grid-2">
        <div className="field">
          <label htmlFor="recipe-total-grams" className="field-label">
            Total Weight (g, optional)
          </label>
          <input
            id="recipe-total-grams"
            type="number"
            min="1"
            max="50000"
            step="1"
            className="input tabular"
            value={totalGramsStr}
            onChange={(e) => setTotalGramsStr(e.target.value)}
            placeholder={computedTotalGrams ? `Auto: ${computedTotalGrams}g` : 'Enables g/oz logging'}
          />
        </div>
        <div className="field">
          <label htmlFor="recipe-notes" className="field-label">
            Notes (optional)
          </label>
          <input
            id="recipe-notes"
            maxLength={300}
            className="input"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Prep or yield notes…"
          />
        </div>
      </div>

      {!existingRecipe && (
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.84rem', fontWeight: 600 }}>
          <input type="checkbox" checked={logNow} onChange={(e) => setLogNow(e.target.checked)} />
          Also log 1 {servingLabel.trim() || 'serving'} to {MEAL_LABELS[mealType]} today
        </label>
      )}

      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" className="btn btn-secondary" onClick={onCancel}>
          Cancel
        </button>
        <button
          type="submit"
          id="recipe-save-btn"
          className="btn btn-primary"
          style={{ flex: 1 }}
          disabled={saving || !name.trim() || ingredients.length === 0}
        >
          <Check size={15} />
          {saving ? 'Saving…' : existingRecipe ? 'Update Recipe' : 'Save Recipe'}
        </button>
      </div>
    </form>
  );
}

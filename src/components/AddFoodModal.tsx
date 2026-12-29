import { useMemo, useState } from 'react';
import { Check, Plus, Search, Star, X } from 'lucide-react';
import { FOOD_CATALOG } from '../data/foodCatalog';
import {
  ALLOWED_FOOD_CATEGORIES,
  MEAL_LABELS,
  MEAL_ORDER,
  type CatalogFood,
  type CustomFood,
  type FoodCategory,
  type FoodEntry,
  type MealType,
} from '../types';
import { formatShortDate, roundNutrient } from '../utils/calculations';

interface AddFoodModalProps {
  initialMeal: MealType;
  selectedDate: string;
  editingEntry: FoodEntry | null;
  foodEntries: FoodEntry[];
  customFoods: CustomFood[];
  onClose: () => void;
  onLogFood: (input: {
    date: string;
    mealType: MealType;
    name: string;
    brand: string;
    servingUnit: string;
    servingAmount: number;
    calories: number;
    proteinG: number;
    carbsG: number;
    fatG: number;
    satFatG: number;
    sodiumMg: number;
    fiberG: number;
    isQuickAdd: boolean;
  }) => Promise<boolean>;
  onUpdateEntry: (
    id: string,
    updates: {
      mealType: MealType;
      servingAmount: number;
      calories: number;
      proteinG: number;
      carbsG: number;
      fatG: number;
      satFatG: number;
      sodiumMg: number;
      fiberG: number;
    },
  ) => Promise<boolean>;
  onCreateCustomFood: (input: {
    name: string;
    brand: string;
    category: FoodCategory;
    servingSize: number;
    servingUnit: string;
    calories: number;
    proteinG: number;
    carbsG: number;
    fatG: number;
    satFatG: number;
    sodiumMg: number;
    fiberG: number;
    isFavorite: boolean;
  }) => Promise<string | null>;
  onToggleFavorite: (id: string, nextFav: boolean) => Promise<boolean>;
}

type ModalTab = 'search' | 'quick' | 'create';
type SearchScope = 'all' | 'myfoods' | 'recent';

interface PickableFood {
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
  lastDate?: string;
  customId?: string;
  isFavorite?: boolean;
}

const MULTIPLIERS = [0.5, 1, 1.5, 2];

export function AddFoodModal({
  initialMeal,
  selectedDate,
  editingEntry,
  foodEntries,
  customFoods,
  onClose,
  onLogFood,
  onUpdateEntry,
  onCreateCustomFood,
  onToggleFavorite,
}: AddFoodModalProps) {
  const [tab, setTab] = useState<ModalTab>('search');
  const [scope, setScope] = useState<SearchScope>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [mealType, setMealType] = useState<MealType>(editingEntry?.mealType || initialMeal);
  const [saving, setSaving] = useState(false);

  // Portion adjuster state (either picking a food or editing an existing entry)
  const [picked, setPicked] = useState<PickableFood | null>(() => {
    if (!editingEntry) return null;
    const baseAmount = editingEntry.servingAmount > 0 ? editingEntry.servingAmount : 1;
    return {
      key: editingEntry.id,
      name: editingEntry.name,
      brand: editingEntry.brand,
      servingSize: 1,
      servingUnit: editingEntry.servingUnit,
      calories: editingEntry.calories / baseAmount,
      proteinG: editingEntry.proteinG / baseAmount,
      carbsG: editingEntry.carbsG / baseAmount,
      fatG: editingEntry.fatG / baseAmount,
      satFatG: editingEntry.satFatG / baseAmount,
      sodiumMg: editingEntry.sodiumMg / baseAmount,
      fiberG: editingEntry.fiberG / baseAmount,
    };
  });
  const [multiplier, setMultiplier] = useState<number>(editingEntry ? editingEntry.servingAmount : 1);

  // Quick add state
  const [qaName, setQaName] = useState('Quick Add');
  const [qaCals, setQaCals] = useState('');
  const [qaProtein, setQaProtein] = useState('');
  const [qaCarbs, setQaCarbs] = useState('');
  const [qaFat, setQaFat] = useState('');
  const [qaSatFat, setQaSatFat] = useState('');
  const [qaSodium, setQaSodium] = useState('');
  const [qaFiber, setQaFiber] = useState('');

  // Create custom food state
  const [cfName, setCfName] = useState('');
  const [cfBrand, setCfBrand] = useState('');
  const [cfCategory, setCfCategory] = useState<FoodCategory>('other');
  const [cfServingSize, setCfServingSize] = useState('1');
  const [cfServingUnit, setCfServingUnit] = useState('serving');
  const [cfCals, setCfCals] = useState('');
  const [cfProtein, setCfProtein] = useState('');
  const [cfCarbs, setCfCarbs] = useState('');
  const [cfFat, setCfFat] = useState('');
  const [cfSatFat, setCfSatFat] = useState('');
  const [cfSodium, setCfSodium] = useState('');
  const [cfFiber, setCfFiber] = useState('');
  const [cfLogNow, setCfLogNow] = useState(true);

  const recentFoods = useMemo<PickableFood[]>(() => {
    const seen = new Map<string, PickableFood>();
    const sorted = [...foodEntries].sort((a, b) => b.date.localeCompare(a.date));
    for (const f of sorted) {
      if (f.isQuickAdd) continue;
      const key = `${f.name.toLowerCase()}|${f.brand.toLowerCase()}`;
      if (seen.has(key)) continue;
      const denom = f.servingAmount > 0 ? f.servingAmount : 1;
      seen.set(key, {
        key: `rec-${f.id}`,
        name: f.name,
        brand: f.brand,
        servingSize: 1,
        servingUnit: f.servingUnit,
        calories: f.calories / denom,
        proteinG: f.proteinG / denom,
        carbsG: f.carbsG / denom,
        fatG: f.fatG / denom,
        satFatG: f.satFatG / denom,
        sodiumMg: f.sodiumMg / denom,
        fiberG: f.fiberG / denom,
        lastDate: f.date,
      });
      if (seen.size >= 25) break;
    }
    return Array.from(seen.values());
  }, [foodEntries]);

  const myFoods = useMemo<PickableFood[]>(
    () =>
      customFoods.map((cf) => ({
        key: `custom-${cf.id}`,
        name: cf.name,
        brand: cf.brand,
        servingSize: cf.servingSize,
        servingUnit: cf.servingUnit,
        calories: cf.calories,
        proteinG: cf.proteinG,
        carbsG: cf.carbsG,
        fatG: cf.fatG,
        satFatG: cf.satFatG,
        sodiumMg: cf.sodiumMg,
        fiberG: cf.fiberG,
        customId: cf.id,
        isFavorite: cf.isFavorite,
      })),
    [customFoods],
  );

  const catalogFoods = useMemo<PickableFood[]>(
    () =>
      FOOD_CATALOG.map((c: CatalogFood) => ({
        key: c.id,
        name: c.name,
        brand: c.brand,
        servingSize: c.servingSize,
        servingUnit: c.servingUnit,
        calories: c.calories,
        proteinG: c.proteinG,
        carbsG: c.carbsG,
        fatG: c.fatG,
        satFatG: c.satFatG,
        sodiumMg: c.sodiumMg,
        fiberG: c.fiberG,
      })),
    [],
  );

  const filteredList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let pool: PickableFood[];
    if (scope === 'myfoods') {
      pool = myFoods;
    } else if (scope === 'recent') {
      pool = recentFoods;
    } else {
      pool = [...recentFoods, ...myFoods, ...catalogFoods];
    }
    const dedup = new Set<string>();
    const out: PickableFood[] = [];
    for (const item of pool) {
      const idKey = `${item.name.toLowerCase()}|${item.brand.toLowerCase()}`;
      if (dedup.has(idKey)) continue;
      if (
        q &&
        !item.name.toLowerCase().includes(q) &&
        !item.brand.toLowerCase().includes(q)
      ) {
        continue;
      }
      dedup.add(idKey);
      out.push(item);
      if (out.length >= 40) break;
    }
    return out;
  }, [catalogFoods, myFoods, recentFoods, scope, searchQuery]);

  const handleConfirmPicked = async () => {
    if (!picked || multiplier <= 0) return;
    setSaving(true);
    let ok = false;
    if (editingEntry) {
      ok = await onUpdateEntry(editingEntry.id, {
        mealType,
        servingAmount: multiplier,
        calories: Math.round(picked.calories * multiplier),
        proteinG: roundNutrient(picked.proteinG * multiplier, 1),
        carbsG: roundNutrient(picked.carbsG * multiplier, 1),
        fatG: roundNutrient(picked.fatG * multiplier, 1),
        satFatG: roundNutrient(picked.satFatG * multiplier, 1),
        sodiumMg: Math.round(picked.sodiumMg * multiplier),
        fiberG: roundNutrient(picked.fiberG * multiplier, 1),
      });
    } else {
      ok = await onLogFood({
        date: selectedDate,
        mealType,
        name: picked.name,
        brand: picked.brand,
        servingUnit: `${picked.servingSize !== 1 ? `${picked.servingSize} ` : ''}${picked.servingUnit}`.trim(),
        servingAmount: multiplier,
        calories: Math.round(picked.calories * multiplier),
        proteinG: roundNutrient(picked.proteinG * multiplier, 1),
        carbsG: roundNutrient(picked.carbsG * multiplier, 1),
        fatG: roundNutrient(picked.fatG * multiplier, 1),
        satFatG: roundNutrient(picked.satFatG * multiplier, 1),
        sodiumMg: Math.round(picked.sodiumMg * multiplier),
        fiberG: roundNutrient(picked.fiberG * multiplier, 1),
        isQuickAdd: false,
      });
    }
    setSaving(false);
    if (ok) onClose();
  };

  const handleQuickAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const calories = Number(qaCals);
    if (!Number.isFinite(calories) || calories < 0) return;
    setSaving(true);
    const ok = await onLogFood({
      date: selectedDate,
      mealType,
      name: qaName.trim() || 'Quick Add',
      brand: '',
      servingUnit: 'entry',
      servingAmount: 1,
      calories: Math.round(calories),
      proteinG: roundNutrient(Number(qaProtein) || 0, 1),
      carbsG: roundNutrient(Number(qaCarbs) || 0, 1),
      fatG: roundNutrient(Number(qaFat) || 0, 1),
      satFatG: roundNutrient(Number(qaSatFat) || 0, 1),
      sodiumMg: Math.round(Number(qaSodium) || 0),
      fiberG: roundNutrient(Number(qaFiber) || 0, 1),
      isQuickAdd: true,
    });
    setSaving(false);
    if (ok) onClose();
  };

  const handleCreateCustomSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cfName.trim() || cfCals === '') return;
    setSaving(true);
    const payload = {
      name: cfName.trim(),
      brand: cfBrand.trim(),
      category: cfCategory,
      servingSize: Math.max(0.05, Number(cfServingSize) || 1),
      servingUnit: cfServingUnit.trim() || 'serving',
      calories: Math.max(0, Number(cfCals) || 0),
      proteinG: Math.max(0, Number(cfProtein) || 0),
      carbsG: Math.max(0, Number(cfCarbs) || 0),
      fatG: Math.max(0, Number(cfFat) || 0),
      satFatG: Math.max(0, Number(cfSatFat) || 0),
      sodiumMg: Math.max(0, Number(cfSodium) || 0),
      fiberG: Math.max(0, Number(cfFiber) || 0),
      isFavorite: false,
    };
    const newId = await onCreateCustomFood(payload);
    if (newId && cfLogNow) {
      await onLogFood({
        date: selectedDate,
        mealType,
        name: payload.name,
        brand: payload.brand,
        servingUnit: `${payload.servingSize !== 1 ? `${payload.servingSize} ` : ''}${payload.servingUnit}`.trim(),
        servingAmount: 1,
        calories: Math.round(payload.calories),
        proteinG: roundNutrient(payload.proteinG, 1),
        carbsG: roundNutrient(payload.carbsG, 1),
        fatG: roundNutrient(payload.fatG, 1),
        satFatG: roundNutrient(payload.satFatG, 1),
        sodiumMg: Math.round(payload.sodiumMg),
        fiberG: roundNutrient(payload.fiberG, 1),
        isQuickAdd: false,
      });
    }
    setSaving(false);
    if (newId) onClose();
  };

  const handleQuickLogOneTap = async (food: PickableFood) => {
    setSaving(true);
    const ok = await onLogFood({
      date: selectedDate,
      mealType,
      name: food.name,
      brand: food.brand,
      servingUnit: `${food.servingSize !== 1 ? `${food.servingSize} ` : ''}${food.servingUnit}`.trim(),
      servingAmount: 1,
      calories: Math.round(food.calories),
      proteinG: roundNutrient(food.proteinG, 1),
      carbsG: roundNutrient(food.carbsG, 1),
      fatG: roundNutrient(food.fatG, 1),
      satFatG: roundNutrient(food.satFatG, 1),
      sodiumMg: Math.round(food.sodiumMg),
      fiberG: roundNutrient(food.fiberG, 1),
      isQuickAdd: false,
    });
    setSaving(false);
    if (ok) onClose();
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Log food">
      <div className="modal-sheet">
        <div className="modal-header">
          <h2 className="modal-title">
            {editingEntry ? 'Edit Entry' : picked ? 'Adjust Serving' : 'Add Food'}
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close dialog">
            <X size={20} />
          </button>
        </div>

        <div className="modal-body">
          {/* Meal selector always visible */}
          <div className="chip-row" aria-label="Choose meal">
            {MEAL_ORDER.map((m) => (
              <button
                key={m}
                type="button"
                className={`chip-btn ${mealType === m ? 'active' : ''}`}
                onClick={() => setMealType(m)}
              >
                {MEAL_LABELS[m]}
              </button>
            ))}
          </div>

          {picked ? (
            <div className="card" style={{ padding: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                <div>
                  <div style={{ fontSize: '1.05rem', fontWeight: 800 }}>{picked.name}</div>
                  <div className="helper-note">
                    {picked.brand ? `${picked.brand} · ` : ''}
                    {picked.servingSize !== 1 ? `${picked.servingSize} ` : ''}
                    {picked.servingUnit}
                  </div>
                </div>
                {!editingEntry && (
                  <button type="button" className="text-action-btn" onClick={() => setPicked(null)}>
                    Change
                  </button>
                )}
              </div>

              <div className="chip-row" style={{ marginTop: 14 }}>
                {MULTIPLIERS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={`chip-btn tabular ${Math.abs(multiplier - m) < 0.01 ? 'active' : ''}`}
                    onClick={() => setMultiplier(m)}
                  >
                    {m}x
                  </button>
                ))}
              </div>

              <div className="field" style={{ marginTop: 12 }}>
                <label htmlFor="serving-multiplier" className="field-label">
                  Servings
                </label>
                <input
                  id="serving-multiplier"
                  type="number"
                  step="0.25"
                  min="0.05"
                  max="50"
                  className="input tabular"
                  value={multiplier}
                  onChange={(e) => setMultiplier(Math.max(0.05, Number(e.target.value) || 0.05))}
                />
              </div>

              <div
                style={{
                  marginTop: 16,
                  padding: 12,
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--bg-canvas)',
                  border: '1px solid var(--border-warm)',
                }}
              >
                <div style={{ fontSize: '1.45rem', fontWeight: 800 }} className="tabular">
                  {Math.round(picked.calories * multiplier)} cals
                </div>
                <div className="helper-note tabular" style={{ marginTop: 4 }}>
                  Protein {roundNutrient(picked.proteinG * multiplier, 1)}g · Carbs{' '}
                  {roundNutrient(picked.carbsG * multiplier, 1)}g · Fat{' '}
                  {roundNutrient(picked.fatG * multiplier, 1)}g
                </div>
                <div className="helper-note tabular" style={{ marginTop: 2 }}>
                  Sat Fat {roundNutrient(picked.satFatG * multiplier, 1)}g · Sodium{' '}
                  {Math.round(picked.sodiumMg * multiplier)}mg · Fiber{' '}
                  {roundNutrient(picked.fiberG * multiplier, 1)}g
                </div>
              </div>

              <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
                <button
                  type="button"
                  id="confirm-food-btn"
                  className="btn btn-primary"
                  style={{ flex: 1 }}
                  disabled={saving}
                  onClick={handleConfirmPicked}
                >
                  <Check size={16} />
                  {saving ? 'Saving…' : editingEntry ? 'Update Entry' : `Add to ${MEAL_LABELS[mealType]}`}
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="seg-tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'search'}
                  className={`seg-tab ${tab === 'search' ? 'active' : ''}`}
                  onClick={() => setTab('search')}
                >
                  Search
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'quick'}
                  className={`seg-tab ${tab === 'quick' ? 'active' : ''}`}
                  onClick={() => setTab('quick')}
                >
                  Quick Add
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'create'}
                  className={`seg-tab ${tab === 'create' ? 'active' : ''}`}
                  onClick={() => setTab('create')}
                >
                  New Food
                </button>
              </div>

              {tab === 'search' && (
                <>
                  <div className="search-box">
                    <Search size={17} />
                    <input
                      id="food-search-input"
                      type="search"
                      className="search-input"
                      placeholder="Search foods or brands…"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      autoFocus
                    />
                  </div>

                  <div className="chip-row">
                    <button
                      type="button"
                      className={`chip-btn ${scope === 'all' ? 'active' : ''}`}
                      onClick={() => setScope('all')}
                    >
                      All
                    </button>
                    <button
                      type="button"
                      className={`chip-btn ${scope === 'myfoods' ? 'active' : ''}`}
                      onClick={() => setScope('myfoods')}
                    >
                      My Foods ({myFoods.length})
                    </button>
                    <button
                      type="button"
                      className={`chip-btn ${scope === 'recent' ? 'active' : ''}`}
                      onClick={() => setScope('recent')}
                    >
                      Recent ({recentFoods.length})
                    </button>
                  </div>

                  <div className="food-result-list">
                    {filteredList.length === 0 ? (
                      <div className="empty-state">
                        No matching foods found. Try{' '}
                        <button
                          type="button"
                          className="text-action-btn"
                          onClick={() => {
                            setCfName(searchQuery);
                            setTab('create');
                          }}
                        >
                          creating a new food
                        </button>
                        .
                      </div>
                    ) : (
                      filteredList.map((food) => (
                        <div key={food.key} className="food-result-row">
                          <div
                            className="food-result-main"
                            role="button"
                            tabIndex={0}
                            onClick={() => {
                              setPicked(food);
                              setMultiplier(1);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setPicked(food);
                                setMultiplier(1);
                              }
                            }}
                          >
                            <div className="food-result-name">
                              {food.name}{' '}
                              {food.customId && <span className="badge-soft badge-accent">Custom</span>}
                            </div>
                            <div className="food-result-sub tabular">
                              {food.brand ? `${food.brand} · ` : ''}
                              {Math.round(food.calories)} cals per{' '}
                              {food.servingSize !== 1 ? `${food.servingSize} ` : ''}
                              {food.servingUnit}
                              {food.lastDate ? ` · ${formatShortDate(food.lastDate)}` : ''}
                            </div>
                          </div>
                          {food.customId && (
                            <button
                              type="button"
                              className="icon-btn"
                              aria-label={food.isFavorite ? 'Unfavorite' : 'Favorite'}
                              onClick={() => onToggleFavorite(food.customId!, !food.isFavorite)}
                            >
                              <Star
                                size={15}
                                fill={food.isFavorite ? '#f3b72f' : 'none'}
                                color={food.isFavorite ? '#f3b72f' : 'var(--text-muted)'}
                              />
                            </button>
                          )}
                          <button
                            type="button"
                            className="circle-plus-btn"
                            aria-label={`Quick log ${food.name}`}
                            disabled={saving}
                            onClick={() => handleQuickLogOneTap(food)}
                          >
                            <Plus size={18} />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </>
              )}

              {tab === 'quick' && (
                <form className="form-grid" onSubmit={handleQuickAddSubmit}>
                  <div className="field">
                    <label htmlFor="qa-name" className="field-label">
                      Description
                    </label>
                    <input
                      id="qa-name"
                      className="input"
                      value={qaName}
                      onChange={(e) => setQaName(e.target.value)}
                      placeholder="e.g., Restaurant lunch"
                      maxLength={120}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="qa-cals" className="field-label">
                      Calories *
                    </label>
                    <input
                      id="qa-cals"
                      type="number"
                      min="0"
                      max="10000"
                      required
                      className="input tabular"
                      value={qaCals}
                      onChange={(e) => setQaCals(e.target.value)}
                      placeholder="350"
                    />
                  </div>
                  <div className="form-grid-3">
                    <div className="field">
                      <label htmlFor="qa-protein" className="field-label">Protein (g)</label>
                      <input id="qa-protein" type="number" min="0" step="0.1" className="input tabular" value={qaProtein} onChange={(e) => setQaProtein(e.target.value)} placeholder="0" />
                    </div>
                    <div className="field">
                      <label htmlFor="qa-carbs" className="field-label">Carbs (g)</label>
                      <input id="qa-carbs" type="number" min="0" step="0.1" className="input tabular" value={qaCarbs} onChange={(e) => setQaCarbs(e.target.value)} placeholder="0" />
                    </div>
                    <div className="field">
                      <label htmlFor="qa-fat" className="field-label">Fat (g)</label>
                      <input id="qa-fat" type="number" min="0" step="0.1" className="input tabular" value={qaFat} onChange={(e) => setQaFat(e.target.value)} placeholder="0" />
                    </div>
                  </div>
                  <div className="form-grid-3">
                    <div className="field">
                      <label htmlFor="qa-satfat" className="field-label">Sat Fat (g)</label>
                      <input id="qa-satfat" type="number" min="0" step="0.1" className="input tabular" value={qaSatFat} onChange={(e) => setQaSatFat(e.target.value)} placeholder="0" />
                    </div>
                    <div className="field">
                      <label htmlFor="qa-sodium" className="field-label">Sodium (mg)</label>
                      <input id="qa-sodium" type="number" min="0" step="1" className="input tabular" value={qaSodium} onChange={(e) => setQaSodium(e.target.value)} placeholder="0" />
                    </div>
                    <div className="field">
                      <label htmlFor="qa-fiber" className="field-label">Fiber (g)</label>
                      <input id="qa-fiber" type="number" min="0" step="0.1" className="input tabular" value={qaFiber} onChange={(e) => setQaFiber(e.target.value)} placeholder="0" />
                    </div>
                  </div>
                  <button type="submit" id="quick-add-submit" className="btn btn-primary" disabled={saving}>
                    {saving ? 'Saving…' : `Add to ${MEAL_LABELS[mealType]}`}
                  </button>
                </form>
              )}

              {tab === 'create' && (
                <form className="form-grid" onSubmit={handleCreateCustomSubmit}>
                  <div className="field">
                    <label htmlFor="cf-name" className="field-label">Food Name *</label>
                    <input id="cf-name" required maxLength={120} className="input" value={cfName} onChange={(e) => setCfName(e.target.value)} placeholder="e.g., Homemade Pizza Slice" />
                  </div>
                  <div className="form-grid-2">
                    <div className="field">
                      <label htmlFor="cf-brand" className="field-label">Brand (optional)</label>
                      <input id="cf-brand" maxLength={80} className="input" value={cfBrand} onChange={(e) => setCfBrand(e.target.value)} placeholder="e.g., Homemade" />
                    </div>
                    <div className="field">
                      <label htmlFor="cf-cat" className="field-label">Category</label>
                      <select id="cf-cat" className="select" value={cfCategory} onChange={(e) => setCfCategory(e.target.value as FoodCategory)}>
                        {ALLOWED_FOOD_CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c.charAt(0).toUpperCase() + c.slice(1)}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="form-grid-2">
                    <div className="field">
                      <label htmlFor="cf-size" className="field-label">Serving Amount *</label>
                      <input id="cf-size" type="number" min="0.05" step="0.05" required className="input tabular" value={cfServingSize} onChange={(e) => setCfServingSize(e.target.value)} />
                    </div>
                    <div className="field">
                      <label htmlFor="cf-unit" className="field-label">Unit *</label>
                      <input id="cf-unit" maxLength={40} required className="input" value={cfServingUnit} onChange={(e) => setCfServingUnit(e.target.value)} placeholder="g, cup, slice…" />
                    </div>
                  </div>
                  <div className="field">
                    <label htmlFor="cf-cals" className="field-label">Calories *</label>
                    <input id="cf-cals" type="number" min="0" max="10000" required className="input tabular" value={cfCals} onChange={(e) => setCfCals(e.target.value)} placeholder="Required" />
                  </div>
                  <div className="form-grid-3">
                    <div className="field">
                      <label htmlFor="cf-protein" className="field-label">Protein (g)</label>
                      <input id="cf-protein" type="number" min="0" step="0.1" className="input tabular" value={cfProtein} onChange={(e) => setCfProtein(e.target.value)} placeholder="0" />
                    </div>
                    <div className="field">
                      <label htmlFor="cf-carbs" className="field-label">Carbs (g)</label>
                      <input id="cf-carbs" type="number" min="0" step="0.1" className="input tabular" value={cfCarbs} onChange={(e) => setCfCarbs(e.target.value)} placeholder="0" />
                    </div>
                    <div className="field">
                      <label htmlFor="cf-fat" className="field-label">Fat (g)</label>
                      <input id="cf-fat" type="number" min="0" step="0.1" className="input tabular" value={cfFat} onChange={(e) => setCfFat(e.target.value)} placeholder="0" />
                    </div>
                  </div>
                  <div className="form-grid-3">
                    <div className="field">
                      <label htmlFor="cf-satfat" className="field-label">Sat Fat (g)</label>
                      <input id="cf-satfat" type="number" min="0" step="0.1" className="input tabular" value={cfSatFat} onChange={(e) => setCfSatFat(e.target.value)} placeholder="0" />
                    </div>
                    <div className="field">
                      <label htmlFor="cf-sodium" className="field-label">Sodium (mg)</label>
                      <input id="cf-sodium" type="number" min="0" step="1" className="input tabular" value={cfSodium} onChange={(e) => setCfSodium(e.target.value)} placeholder="0" />
                    </div>
                    <div className="field">
                      <label htmlFor="cf-fiber" className="field-label">Fiber (g)</label>
                      <input id="cf-fiber" type="number" min="0" step="0.1" className="input tabular" value={cfFiber} onChange={(e) => setCfFiber(e.target.value)} placeholder="0" />
                    </div>
                  </div>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.86rem', fontWeight: 600 }}>
                    <input type="checkbox" checked={cfLogNow} onChange={(e) => setCfLogNow(e.target.checked)} />
                    Also log to {MEAL_LABELS[mealType]} today
                  </label>
                  <button type="submit" id="create-food-submit" className="btn btn-primary" disabled={saving}>
                    {saving ? 'Saving…' : 'Save Food'}
                  </button>
                </form>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

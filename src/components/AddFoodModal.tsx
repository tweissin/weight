import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  Check,
  ChefHat,
  ListChecks,
  Minus,
  Pencil,
  Plus,
  Search,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { FOOD_CATALOG } from '../data/foodCatalog';
import {
  ALLOWED_FOOD_CATEGORIES,
  COMMON_SERVING_UNITS,
  MEAL_LABELS,
  MEAL_ORDER,
  type CatalogFood,
  type CustomFood,
  type FoodCategory,
  type FoodEntry,
  type FoodItemSnapshot,
  type MealType,
  type NewFoodEntryInput,
  type NewRecipeInput,
  type NewSavedMealInput,
  type Recipe,
  type SavedMeal,
} from '../types';
import { clampNumber, formatShortDate, roundNutrient } from '../utils/calculations';
import {
  buildServingOptions,
  convertServingAmount,
  scaleNutrition,
  type ServingOption,
} from '../utils/servings';
import { RecipeBuilder, type PickableFood } from './RecipeBuilder';
import { SavedMealBuilder } from './SavedMealBuilder';

export type AddFoodModalTab = 'search' | 'recipes' | 'meals' | 'quick';
type SearchScope = 'all' | 'myfoods' | 'recent';

interface AddFoodModalProps {
  initialMeal: MealType;
  selectedDate: string;
  editingEntry: FoodEntry | null;
  initialTab?: AddFoodModalTab;
  initialSavedMealItems?: FoodItemSnapshot[];
  foodEntries: FoodEntry[];
  customFoods: CustomFood[];
  recipes: Recipe[];
  savedMeals: SavedMeal[];
  onClose: () => void;
  onLogFood: (input: NewFoodEntryInput) => Promise<boolean>;
  onLogFoodBatch: (inputs: NewFoodEntryInput[]) => Promise<boolean>;
  onUpdateEntry: (
    id: string,
    updates: {
      mealType: MealType;
      servingUnit: string;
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
    gramsPerServing?: number;
    mlPerServing?: number;
  }) => Promise<string | null>;
  onToggleFavorite: (id: string, nextFav: boolean) => Promise<boolean>;
  onCreateRecipe: (input: NewRecipeInput) => Promise<string | null>;
  onUpdateRecipe: (id: string, updates: Partial<NewRecipeInput>) => Promise<boolean>;
  onDeleteRecipe: (id: string) => Promise<boolean>;
  onToggleFavoriteRecipe: (id: string, nextFav: boolean) => Promise<boolean>;
  onCreateSavedMeal: (input: NewSavedMealInput) => Promise<string | null>;
  onUpdateSavedMeal: (id: string, updates: Partial<NewSavedMealInput>) => Promise<boolean>;
  onDeleteSavedMeal: (id: string) => Promise<boolean>;
  onToggleFavoriteSavedMeal: (id: string, nextFav: boolean) => Promise<boolean>;
}

interface MultiSelectedItem {
  food: PickableFood;
  qty: number;
}

function findMatchingOptionId(options: ServingOption[], servingUnit: string): string | null {
  const target = servingUnit.trim().toLowerCase();
  const byId = options.find((o) => o.id.toLowerCase() === target);
  if (byId) return byId.id;
  const byLogUnit = options.find((o) => o.logUnit.toLowerCase() === target);
  if (byLogUnit) return byLogUnit.id;
  return null;
}

function resolveInitialEditState(
  entry: FoodEntry,
  customFoods: CustomFood[],
  recipes: Recipe[],
): { food: PickableFood; options: ServingOption[]; optionId: string; amount: number } {
  const nameKey = entry.name.trim().toLowerCase();
  const brandKey = entry.brand.trim().toLowerCase();

  if (!entry.isQuickAdd) {
    const customMatch = customFoods.find(
      (c) => c.name.trim().toLowerCase() === nameKey && c.brand.trim().toLowerCase() === brandKey,
    );
    if (customMatch) {
      const food: PickableFood = {
        key: `edit-custom-${customMatch.id}`,
        name: customMatch.name,
        brand: customMatch.brand,
        servingSize: customMatch.servingSize,
        servingUnit: customMatch.servingUnit,
        calories: customMatch.calories,
        proteinG: customMatch.proteinG,
        carbsG: customMatch.carbsG,
        fatG: customMatch.fatG,
        satFatG: customMatch.satFatG,
        sodiumMg: customMatch.sodiumMg,
        fiberG: customMatch.fiberG,
        gramsPerServing: customMatch.gramsPerServing,
        mlPerServing: customMatch.mlPerServing,
        customId: customMatch.id,
      };
      const options = buildServingOptions(food);
      const matchedOptId = findMatchingOptionId(options, entry.servingUnit);
      if (matchedOptId) {
        return { food, options, optionId: matchedOptId, amount: entry.servingAmount };
      }
    }

    const recipeMatch = recipes.find(
      (r) => r.name.trim().toLowerCase() === nameKey && brandKey === 'recipe',
    );
    if (recipeMatch) {
      const food: PickableFood = {
        key: `edit-recipe-${recipeMatch.id}`,
        name: recipeMatch.name,
        brand: 'Recipe',
        servingSize: 1,
        servingUnit: recipeMatch.servingLabel || 'serving',
        calories: recipeMatch.calories,
        proteinG: recipeMatch.proteinG,
        carbsG: recipeMatch.carbsG,
        fatG: recipeMatch.fatG,
        satFatG: recipeMatch.satFatG,
        sodiumMg: recipeMatch.sodiumMg,
        fiberG: recipeMatch.fiberG,
        gramsPerServing:
          recipeMatch.totalGrams && recipeMatch.servings > 0
            ? recipeMatch.totalGrams / recipeMatch.servings
            : undefined,
        recipeId: recipeMatch.id,
      };
      const options = buildServingOptions(food);
      const matchedOptId = findMatchingOptionId(options, entry.servingUnit);
      if (matchedOptId) {
        return { food, options, optionId: matchedOptId, amount: entry.servingAmount };
      }
    }

    const catalogMatch = FOOD_CATALOG.find(
      (c) => c.name.trim().toLowerCase() === nameKey && c.brand.trim().toLowerCase() === brandKey,
    );
    if (catalogMatch) {
      const food: PickableFood = {
        key: `edit-cat-${catalogMatch.id}`,
        name: catalogMatch.name,
        brand: catalogMatch.brand,
        servingSize: catalogMatch.servingSize,
        servingUnit: catalogMatch.servingUnit,
        calories: catalogMatch.calories,
        proteinG: catalogMatch.proteinG,
        carbsG: catalogMatch.carbsG,
        fatG: catalogMatch.fatG,
        satFatG: catalogMatch.satFatG,
        sodiumMg: catalogMatch.sodiumMg,
        fiberG: catalogMatch.fiberG,
        gramsPerServing: catalogMatch.gramsPerServing,
        mlPerServing: catalogMatch.mlPerServing,
      };
      const options = buildServingOptions(food);
      const matchedOptId = findMatchingOptionId(options, entry.servingUnit);
      if (matchedOptId) {
        return { food, options, optionId: matchedOptId, amount: entry.servingAmount };
      }
    }
  }

  const baseAmount = entry.servingAmount > 0 ? entry.servingAmount : 1;
  const fallbackFood: PickableFood = {
    key: entry.id,
    name: entry.name,
    brand: entry.brand,
    servingSize: 1,
    servingUnit: entry.servingUnit,
    calories: entry.calories / baseAmount,
    proteinG: entry.proteinG / baseAmount,
    carbsG: entry.carbsG / baseAmount,
    fatG: entry.fatG / baseAmount,
    satFatG: entry.satFatG / baseAmount,
    sodiumMg: entry.sodiumMg / baseAmount,
    fiberG: entry.fiberG / baseAmount,
  };
  const fallbackOptions = buildServingOptions(fallbackFood);
  const optId = findMatchingOptionId(fallbackOptions, entry.servingUnit) ?? fallbackOptions[0].id;
  return {
    food: fallbackFood,
    options: fallbackOptions,
    optionId: optId,
    amount: entry.servingAmount,
  };
}

export function AddFoodModal({
  initialMeal,
  selectedDate,
  editingEntry,
  initialTab = 'search',
  initialSavedMealItems,
  foodEntries,
  customFoods,
  recipes,
  savedMeals,
  onClose,
  onLogFood,
  onLogFoodBatch,
  onUpdateEntry,
  onCreateCustomFood,
  onToggleFavorite,
  onCreateRecipe,
  onUpdateRecipe,
  onDeleteRecipe,
  onToggleFavoriteRecipe,
  onCreateSavedMeal,
  onUpdateSavedMeal,
  onDeleteSavedMeal,
  onToggleFavoriteSavedMeal,
}: AddFoodModalProps) {
  const [tab, setTab] = useState<AddFoodModalTab>(
    initialSavedMealItems && initialSavedMealItems.length > 0 ? 'meals' : initialTab,
  );
  const [scope, setScope] = useState<SearchScope>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [recipeQuery, setRecipeQuery] = useState('');
  const [mealQuery, setMealQuery] = useState('');
  const [mealType, setMealType] = useState<MealType>(editingEntry?.mealType || initialMeal);
  const [saving, setSaving] = useState(false);

  // Sub-views
  const [creatingCustomFood, setCreatingCustomFood] = useState(false);
  const [recipeBuilderOpen, setRecipeBuilderOpen] = useState(false);
  const [editingRecipe, setEditingRecipe] = useState<Recipe | null>(null);
  const [mealBuilderOpen, setMealBuilderOpen] = useState(
    Boolean(initialSavedMealItems && initialSavedMealItems.length > 0),
  );
  const [editingSavedMeal, setEditingSavedMeal] = useState<SavedMeal | null>(null);
  const [previewingMeal, setPreviewingMeal] = useState<SavedMeal | null>(null);
  const [previewChecked, setPreviewChecked] = useState<Record<number, boolean>>({});

  // Multi-select state
  const [multiSelectMode, setMultiSelectMode] = useState(false);
  const [multiSelected, setMultiSelected] = useState<Record<string, MultiSelectedItem>>({});

  // Portion adjuster state (picking a food/recipe or editing an existing entry)
  const initialEdit = useMemo(
    () => (editingEntry ? resolveInitialEditState(editingEntry, customFoods, recipes) : null),
    // Only compute once on mount for the initial entry
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [editingEntry?.id],
  );
  const [picked, setPicked] = useState<PickableFood | null>(initialEdit?.food ?? null);
  const [servingOptions, setServingOptions] = useState<ServingOption[]>(initialEdit?.options ?? []);
  const [activeOptionId, setActiveOptionId] = useState<string>(initialEdit?.optionId ?? 'native');
  const [portionAmountStr, setPortionAmountStr] = useState<string>(
    initialEdit ? String(initialEdit.amount) : '1',
  );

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
  const [cfGramsPerServing, setCfGramsPerServing] = useState('');
  const [cfMlPerServing, setCfMlPerServing] = useState('');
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
        gramsPerServing: cf.gramsPerServing,
        mlPerServing: cf.mlPerServing,
        customId: cf.id,
        isFavorite: cf.isFavorite,
      })),
    [customFoods],
  );

  const recipeFoods = useMemo<PickableFood[]>(
    () =>
      recipes.map((r) => ({
        key: `recipe-${r.id}`,
        name: r.name,
        brand: 'Recipe',
        servingSize: 1,
        servingUnit: r.servingLabel || 'serving',
        calories: r.calories,
        proteinG: r.proteinG,
        carbsG: r.carbsG,
        fatG: r.fatG,
        satFatG: r.satFatG,
        sodiumMg: r.sodiumMg,
        fiberG: r.fiberG,
        gramsPerServing:
          typeof r.totalGrams === 'number' && r.totalGrams > 0 && r.servings > 0
            ? roundNutrient(r.totalGrams / r.servings, 1)
            : undefined,
        recipeId: r.id,
        isFavorite: r.isFavorite,
      })),
    [recipes],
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
        gramsPerServing: c.gramsPerServing,
        mlPerServing: c.mlPerServing,
      })),
    [],
  );

  const allBuilderFoods = useMemo(
    () => [...myFoods, ...recipeFoods, ...recentFoods, ...catalogFoods],
    [catalogFoods, myFoods, recentFoods, recipeFoods],
  );

  const filteredList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let pool: PickableFood[];
    if (scope === 'myfoods') {
      pool = myFoods;
    } else if (scope === 'recent') {
      pool = recentFoods;
    } else {
      pool = [...recentFoods, ...myFoods, ...recipeFoods, ...catalogFoods];
    }
    const dedup = new Set<string>();
    const out: PickableFood[] = [];
    for (const item of pool) {
      const idKey = `${item.name.toLowerCase()}|${item.brand.toLowerCase()}|${item.recipeId || ''}`;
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
  }, [catalogFoods, myFoods, recentFoods, recipeFoods, scope, searchQuery]);

  const filteredRecipes = useMemo(() => {
    const q = recipeQuery.trim().toLowerCase();
    if (!q) return recipes;
    return recipes.filter((r) => r.name.toLowerCase().includes(q));
  }, [recipeQuery, recipes]);

  const filteredMeals = useMemo(() => {
    const q = mealQuery.trim().toLowerCase();
    if (!q) return savedMeals;
    return savedMeals.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.items.some((i) => i.name.toLowerCase().includes(q)),
    );
  }, [mealQuery, savedMeals]);

  const activeOption =
    servingOptions.find((o) => o.id === activeOptionId) ?? servingOptions[0] ?? null;
  const portionAmount = clampNumber(Number(portionAmountStr) || 0, 0, 5000);
  const scaledNutrition = useMemo(() => {
    if (!picked || !activeOption) return null;
    const baseServings = portionAmount * activeOption.baseFactor;
    return scaleNutrition(picked, baseServings);
  }, [activeOption, picked, portionAmount]);

  const openPortionAdjuster = (food: PickableFood) => {
    const opts = buildServingOptions(food);
    setPicked(food);
    setServingOptions(opts);
    setActiveOptionId(opts[0]?.id ?? 'native');
    setPortionAmountStr(String(opts[0]?.defaultAmount ?? 1));
  };

  const handleUnitSwitch = (nextOpt: ServingOption) => {
    if (!activeOption) return;
    const converted = convertServingAmount(
      portionAmount > 0 ? portionAmount : activeOption.defaultAmount,
      activeOption,
      nextOpt,
    );
    setActiveOptionId(nextOpt.id);
    setPortionAmountStr(String(converted));
  };

  const handleConfirmPicked = async () => {
    if (!picked || !activeOption || !scaledNutrition || portionAmount <= 0) return;
    setSaving(true);
    const safeAmount = roundNutrient(clampNumber(portionAmount, 0.05, 5000), 2);
    const safeUnit = activeOption.logUnit.slice(0, 40) || 'serving';
    let ok = false;
    if (editingEntry) {
      ok = await onUpdateEntry(editingEntry.id, {
        mealType,
        servingUnit: safeUnit,
        servingAmount: safeAmount,
        calories: scaledNutrition.calories,
        proteinG: scaledNutrition.proteinG,
        carbsG: scaledNutrition.carbsG,
        fatG: scaledNutrition.fatG,
        satFatG: scaledNutrition.satFatG,
        sodiumMg: scaledNutrition.sodiumMg,
        fiberG: scaledNutrition.fiberG,
      });
    } else {
      ok = await onLogFood({
        date: selectedDate,
        mealType,
        name: picked.name,
        brand: picked.brand,
        servingUnit: safeUnit,
        servingAmount: safeAmount,
        calories: scaledNutrition.calories,
        proteinG: scaledNutrition.proteinG,
        carbsG: scaledNutrition.carbsG,
        fatG: scaledNutrition.fatG,
        satFatG: scaledNutrition.satFatG,
        sodiumMg: scaledNutrition.sodiumMg,
        fiberG: scaledNutrition.fiberG,
        isQuickAdd: false,
      });
    }
    setSaving(false);
    if (ok) onClose();
  };

  const handleQuickLogOneTap = async (food: PickableFood) => {
    const opts = buildServingOptions(food);
    const defaultOpt = opts[0];
    const scaled = scaleNutrition(food, defaultOpt.defaultAmount * defaultOpt.baseFactor);
    setSaving(true);
    const ok = await onLogFood({
      date: selectedDate,
      mealType,
      name: food.name,
      brand: food.brand,
      servingUnit: defaultOpt.logUnit.slice(0, 40) || 'serving',
      servingAmount: roundNutrient(clampNumber(defaultOpt.defaultAmount, 0.05, 5000), 2),
      calories: scaled.calories,
      proteinG: scaled.proteinG,
      carbsG: scaled.carbsG,
      fatG: scaled.fatG,
      satFatG: scaled.satFatG,
      sodiumMg: scaled.sodiumMg,
      fiberG: scaled.fiberG,
      isQuickAdd: false,
    });
    setSaving(false);
    if (ok) onClose();
  };

  const toggleMultiItem = (food: PickableFood) => {
    setMultiSelected((prev) => {
      const next = { ...prev };
      if (next[food.key]) {
        delete next[food.key];
      } else {
        next[food.key] = { food, qty: 1 };
      }
      return next;
    });
  };

  const adjustMultiQty = (key: string, delta: number) => {
    setMultiSelected((prev) => {
      const existing = prev[key];
      if (!existing) return prev;
      const nextQty = roundNutrient(clampNumber(existing.qty + delta, 0.5, 20), 2);
      return { ...prev, [key]: { ...existing, qty: nextQty } };
    });
  };

  const multiItems = Object.values(multiSelected);
  const multiTotalCals = useMemo(
    () =>
      multiItems.reduce((sum, item) => sum + Math.round(item.food.calories * item.qty), 0),
    [multiItems],
  );

  const handleLogMultiSelected = async () => {
    if (multiItems.length === 0) return;
    setSaving(true);
    const inputs: NewFoodEntryInput[] = multiItems.map(({ food, qty }) => {
      const opts = buildServingOptions(food);
      const defaultOpt = opts[0];
      const scaled = scaleNutrition(food, qty);
      return {
        date: selectedDate,
        mealType,
        name: food.name,
        brand: food.brand,
        servingUnit: defaultOpt.logUnit.slice(0, 40) || 'serving',
        servingAmount: roundNutrient(clampNumber(defaultOpt.defaultAmount * qty, 0.05, 5000), 2),
        calories: scaled.calories,
        proteinG: scaled.proteinG,
        carbsG: scaled.carbsG,
        fatG: scaled.fatG,
        satFatG: scaled.satFatG,
        sodiumMg: scaled.sodiumMg,
        fiberG: scaled.fiberG,
        isQuickAdd: false,
      };
    });
    const ok = await onLogFoodBatch(inputs);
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
    const gramsVal =
      cfGramsPerServing.trim() !== '' && Number(cfGramsPerServing) >= 0.1
        ? roundNutrient(clampNumber(Number(cfGramsPerServing), 0.1, 10000), 1)
        : undefined;
    const mlVal =
      cfMlPerServing.trim() !== '' && Number(cfMlPerServing) >= 0.1
        ? roundNutrient(clampNumber(Number(cfMlPerServing), 0.1, 10000), 1)
        : undefined;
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
      gramsPerServing: gramsVal,
      mlPerServing: mlVal,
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

  const handleSaveRecipe = async (input: NewRecipeInput, logNow: boolean) => {
    setSaving(true);
    if (editingRecipe) {
      const ok = await onUpdateRecipe(editingRecipe.id, input);
      setSaving(false);
      if (ok) {
        setRecipeBuilderOpen(false);
        setEditingRecipe(null);
      }
      return;
    }
    const newId = await onCreateRecipe(input);
    if (newId && logNow) {
      const totals = input.ingredients.reduce(
        (acc, ing) => ({
          calories: acc.calories + ing.calories,
          proteinG: acc.proteinG + ing.proteinG,
          carbsG: acc.carbsG + ing.carbsG,
          fatG: acc.fatG + ing.fatG,
          satFatG: acc.satFatG + ing.satFatG,
          sodiumMg: acc.sodiumMg + ing.sodiumMg,
          fiberG: acc.fiberG + ing.fiberG,
        }),
        { calories: 0, proteinG: 0, carbsG: 0, fatG: 0, satFatG: 0, sodiumMg: 0, fiberG: 0 },
      );
      const perServing = scaleNutrition(totals, 1 / clampNumber(input.servings, 0.5, 100));
      await onLogFood({
        date: selectedDate,
        mealType,
        name: input.name,
        brand: 'Recipe',
        servingUnit: input.servingLabel.slice(0, 40) || 'serving',
        servingAmount: 1,
        ...perServing,
        isQuickAdd: false,
      });
      setSaving(false);
      onClose();
      return;
    }
    setSaving(false);
    if (newId) {
      setRecipeBuilderOpen(false);
      setEditingRecipe(null);
    }
  };

  const handleSaveMeal = async (input: NewSavedMealInput) => {
    setSaving(true);
    if (editingSavedMeal) {
      const ok = await onUpdateSavedMeal(editingSavedMeal.id, input);
      setSaving(false);
      if (ok) {
        setMealBuilderOpen(false);
        setEditingSavedMeal(null);
      }
      return;
    }
    const newId = await onCreateSavedMeal(input);
    setSaving(false);
    if (newId) {
      setMealBuilderOpen(false);
      setEditingSavedMeal(null);
    }
  };

  const handleLogSavedMeal = async (meal: SavedMeal, subset?: FoodItemSnapshot[]) => {
    const targetItems = subset ?? meal.items;
    if (targetItems.length === 0) return;
    setSaving(true);
    const ok = await onLogFoodBatch(
      targetItems.map((item) => ({
        date: selectedDate,
        mealType,
        name: item.name,
        brand: item.brand,
        servingUnit: item.servingUnit,
        servingAmount: item.servingAmount,
        calories: item.calories,
        proteinG: item.proteinG,
        carbsG: item.carbsG,
        fatG: item.fatG,
        satFatG: item.satFatG,
        sodiumMg: item.sodiumMg,
        fiberG: item.fiberG,
        isQuickAdd: false,
      })),
    );
    setSaving(false);
    if (ok) onClose();
  };

  const openMealPreview = (meal: SavedMeal) => {
    const checked: Record<number, boolean> = {};
    meal.items.forEach((_, idx) => {
      checked[idx] = true;
    });
    setPreviewChecked(checked);
    setPreviewingMeal(meal);
  };

  const modalTitle = editingEntry
    ? 'Edit Entry'
    : picked
      ? 'Adjust Serving'
      : creatingCustomFood
        ? 'New Custom Food'
        : recipeBuilderOpen
          ? editingRecipe
            ? 'Edit Recipe'
            : 'New Recipe'
          : mealBuilderOpen
            ? editingSavedMeal
              ? 'Edit Saved Meal'
              : 'Save Meal'
            : previewingMeal
              ? previewingMeal.name
              : 'Add Food';

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Log food">
      <div className="modal-sheet">
        <div className="modal-header">
          <h2 className="modal-title">{modalTitle}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close dialog">
            <X size={20} />
          </button>
        </div>

        <div className="modal-body">
          {/* Meal selector always visible unless inside builders */}
          {!recipeBuilderOpen && !mealBuilderOpen && (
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
          )}

          {picked && activeOption && scaledNutrition ? (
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

              {servingOptions.length > 1 && (
                <div className="field" style={{ marginTop: 12 }}>
                  <span className="field-label">Unit</span>
                  <div className="chip-row" aria-label="Choose serving unit">
                    {servingOptions.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className={`chip-btn ${opt.id === activeOption.id ? 'active' : ''}`}
                        onClick={() => handleUnitSwitch(opt)}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="chip-row" style={{ marginTop: 12 }}>
                {activeOption.quickAmounts.map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    className={`chip-btn tabular ${Math.abs(portionAmount - amt) < 0.01 ? 'active' : ''}`}
                    onClick={() => setPortionAmountStr(String(amt))}
                  >
                    {amt} {activeOption.id === 'native' ? 'x' : activeOption.label}
                  </button>
                ))}
              </div>

              <div className="field" style={{ marginTop: 12 }}>
                <label htmlFor="serving-multiplier" className="field-label">
                  Amount ({activeOption.label})
                </label>
                <input
                  id="serving-multiplier"
                  type="number"
                  step="any"
                  min="0.05"
                  max="5000"
                  className="input tabular"
                  value={portionAmountStr}
                  onChange={(e) => setPortionAmountStr(e.target.value)}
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
                  {scaledNutrition.calories} cals
                </div>
                <div className="helper-note tabular" style={{ marginTop: 4 }}>
                  Protein {scaledNutrition.proteinG}g · Carbs {scaledNutrition.carbsG}g · Fat{' '}
                  {scaledNutrition.fatG}g
                </div>
                <div className="helper-note tabular" style={{ marginTop: 2 }}>
                  Sat Fat {scaledNutrition.satFatG}g · Sodium {scaledNutrition.sodiumMg}mg · Fiber{' '}
                  {scaledNutrition.fiberG}g
                </div>
              </div>

              <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
                <button
                  type="button"
                  id="confirm-food-btn"
                  className="btn btn-primary"
                  style={{ flex: 1 }}
                  disabled={saving || portionAmount <= 0}
                  onClick={handleConfirmPicked}
                >
                  <Check size={16} />
                  {saving ? 'Saving…' : editingEntry ? 'Update Entry' : `Add to ${MEAL_LABELS[mealType]}`}
                </button>
              </div>
            </div>
          ) : (
            <>
              {!creatingCustomFood && !recipeBuilderOpen && !mealBuilderOpen && !previewingMeal && (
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
                    aria-selected={tab === 'recipes'}
                    className={`seg-tab ${tab === 'recipes' ? 'active' : ''}`}
                    onClick={() => setTab('recipes')}
                  >
                    Recipes
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'meals'}
                    className={`seg-tab ${tab === 'meals' ? 'active' : ''}`}
                    onClick={() => setTab('meals')}
                  >
                    Meals
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === 'quick'}
                    className={`seg-tab ${tab === 'quick' ? 'active' : ''}`}
                    onClick={() => setTab('quick')}
                  >
                    Quick
                  </button>
                </div>
              )}

              {/* SEARCH TAB */}
              {tab === 'search' && !creatingCustomFood && (
                <>
                  <div className="search-box">
                    <Search size={17} />
                    <input
                      id="food-search-input"
                      type="search"
                      className="search-input"
                      placeholder="Search foods, recipes, or brands…"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      autoFocus
                    />
                  </div>

                  <div className="chip-row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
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
                    <div className="chip-row">
                      <button
                        type="button"
                        id="toggle-multiselect-btn"
                        className={`chip-btn ${multiSelectMode ? 'active' : ''}`}
                        onClick={() => {
                          setMultiSelectMode((prev) => {
                            if (prev) setMultiSelected({});
                            return !prev;
                          });
                        }}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                      >
                        <ListChecks size={13} />
                        Multi
                      </button>
                      <button
                        type="button"
                        id="open-new-food-btn"
                        className="chip-btn"
                        onClick={() => {
                          setCfName(searchQuery);
                          setCreatingCustomFood(true);
                        }}
                      >
                        + New Food
                      </button>
                    </div>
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
                            setCreatingCustomFood(true);
                          }}
                        >
                          creating a new food
                        </button>
                        .
                      </div>
                    ) : (
                      filteredList.map((food) => {
                        const selected = multiSelected[food.key];
                        return (
                          <div
                            key={food.key}
                            className={`food-result-row ${selected ? 'selected' : ''}`}
                          >
                            {multiSelectMode && (
                              <input
                                type="checkbox"
                                className="row-checkbox"
                                aria-label={`Select ${food.name}`}
                                checked={Boolean(selected)}
                                onChange={() => toggleMultiItem(food)}
                              />
                            )}
                            <div
                              className="food-result-main"
                              role="button"
                              tabIndex={0}
                              onClick={() => {
                                if (multiSelectMode) {
                                  toggleMultiItem(food);
                                } else {
                                  openPortionAdjuster(food);
                                }
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  if (multiSelectMode) {
                                    toggleMultiItem(food);
                                  } else {
                                    openPortionAdjuster(food);
                                  }
                                }
                              }}
                            >
                              <div className="food-result-name">
                                {food.name}{' '}
                                {food.customId && <span className="badge-soft badge-accent">Custom</span>}
                                {food.recipeId && <span className="badge-soft badge-accent">Recipe</span>}
                              </div>
                              <div className="food-result-sub tabular">
                                {food.brand && !food.recipeId ? `${food.brand} · ` : ''}
                                {Math.round(food.calories)} cals per{' '}
                                {food.servingSize !== 1 ? `${food.servingSize} ` : ''}
                                {food.servingUnit}
                                {food.lastDate ? ` · ${formatShortDate(food.lastDate)}` : ''}
                              </div>
                            </div>

                            {multiSelectMode && selected ? (
                              <div className="mini-stepper">
                                <button
                                  type="button"
                                  className="mini-step-btn"
                                  aria-label={`Decrease ${food.name}`}
                                  onClick={() => adjustMultiQty(food.key, -0.5)}
                                >
                                  <Minus size={12} />
                                </button>
                                <span className="tabular" style={{ minWidth: 26, textAlign: 'center', fontSize: '0.78rem', fontWeight: 700 }}>
                                  {selected.qty}×
                                </span>
                                <button
                                  type="button"
                                  className="mini-step-btn"
                                  aria-label={`Increase ${food.name}`}
                                  onClick={() => adjustMultiQty(food.key, 0.5)}
                                >
                                  <Plus size={12} />
                                </button>
                              </div>
                            ) : (
                              <>
                                {food.customId && !multiSelectMode && (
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
                                {!multiSelectMode && (
                                  <button
                                    type="button"
                                    className="circle-plus-btn"
                                    aria-label={`Quick log ${food.name}`}
                                    disabled={saving}
                                    onClick={() => handleQuickLogOneTap(food)}
                                  >
                                    <Plus size={18} />
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>

                  {multiSelectMode && multiItems.length > 0 && (
                    <div className="multi-select-bar">
                      <div className="multi-select-meta tabular">
                        <strong>{multiItems.length}</strong> selected · {multiTotalCals} cals
                        <button
                          type="button"
                          className="text-action-btn"
                          style={{ marginLeft: 6 }}
                          onClick={() => setMultiSelected({})}
                        >
                          Clear
                        </button>
                      </div>
                      <button
                        type="button"
                        id="multi-log-submit-btn"
                        className="btn btn-primary btn-sm"
                        disabled={saving}
                        onClick={handleLogMultiSelected}
                      >
                        {saving
                          ? 'Logging…'
                          : `Log ${multiItems.length} to ${MEAL_LABELS[mealType]}`}
                      </button>
                    </div>
                  )}
                </>
              )}

              {/* CREATE CUSTOM FOOD SUB-VIEW */}
              {tab === 'search' && creatingCustomFood && (
                <form className="form-grid" onSubmit={handleCreateCustomSubmit}>
                  <button
                    type="button"
                    className="text-action-btn"
                    onClick={() => setCreatingCustomFood(false)}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 4, justifySelf: 'start', paddingLeft: 0 }}
                  >
                    <ArrowLeft size={14} />
                    Back to Search
                  </button>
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
                      <input id="cf-size" type="number" min="0.05" step="any" required className="input tabular" value={cfServingSize} onChange={(e) => setCfServingSize(e.target.value)} />
                    </div>
                    <div className="field">
                      <label htmlFor="cf-unit" className="field-label">Unit *</label>
                      <input id="cf-unit" maxLength={40} required className="input" value={cfServingUnit} onChange={(e) => setCfServingUnit(e.target.value)} placeholder="g, oz, cup, each…" />
                    </div>
                  </div>
                  <div className="chip-row" aria-label="Common serving units">
                    {COMMON_SERVING_UNITS.map((unit) => (
                      <button
                        key={unit}
                        type="button"
                        className={`chip-btn ${cfServingUnit.trim().toLowerCase() === unit ? 'active' : ''}`}
                        onClick={() => setCfServingUnit(unit)}
                      >
                        {unit}
                      </button>
                    ))}
                  </div>
                  <div className="form-grid-2">
                    <div className="field">
                      <label htmlFor="cf-grams" className="field-label">Grams per serving (optional)</label>
                      <input id="cf-grams" type="number" min="0.1" max="10000" step="0.1" className="input tabular" value={cfGramsPerServing} onChange={(e) => setCfGramsPerServing(e.target.value)} placeholder="Unlocks g/oz" />
                    </div>
                    <div className="field">
                      <label htmlFor="cf-ml" className="field-label">ml per serving (optional)</label>
                      <input id="cf-ml" type="number" min="0.1" max="10000" step="0.1" className="input tabular" value={cfMlPerServing} onChange={(e) => setCfMlPerServing(e.target.value)} placeholder="Unlocks cup/tbsp/ml" />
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

              {/* RECIPES TAB */}
              {tab === 'recipes' && recipeBuilderOpen && (
                <RecipeBuilder
                  existingRecipe={editingRecipe}
                  pickableFoods={allBuilderFoods}
                  mealType={mealType}
                  saving={saving}
                  onCancel={() => {
                    setRecipeBuilderOpen(false);
                    setEditingRecipe(null);
                  }}
                  onSave={handleSaveRecipe}
                />
              )}

              {tab === 'recipes' && !recipeBuilderOpen && (
                <>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <div className="search-box" style={{ flex: 1 }}>
                      <Search size={17} />
                      <input
                        type="search"
                        className="search-input"
                        placeholder="Search recipes…"
                        value={recipeQuery}
                        onChange={(e) => setRecipeQuery(e.target.value)}
                      />
                    </div>
                    <button
                      type="button"
                      id="new-recipe-btn"
                      className="btn btn-primary btn-sm"
                      onClick={() => {
                        setEditingRecipe(null);
                        setRecipeBuilderOpen(true);
                      }}
                    >
                      <Plus size={14} />
                      New Recipe
                    </button>
                  </div>

                  <div className="food-result-list">
                    {filteredRecipes.length === 0 ? (
                      <div className="empty-state">
                        <ChefHat size={24} style={{ opacity: 0.5, marginBottom: 6 }} />
                        <div>No recipes yet. Combine ingredients to auto-calculate per-serving macros.</div>
                      </div>
                    ) : (
                      filteredRecipes.map((recipe) => {
                        const asPickable = recipeFoods.find((rf) => rf.recipeId === recipe.id)!;
                        return (
                          <div key={recipe.id} className="food-result-row">
                            <div
                              className="food-result-main"
                              role="button"
                              tabIndex={0}
                              onClick={() => openPortionAdjuster(asPickable)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  openPortionAdjuster(asPickable);
                                }
                              }}
                            >
                              <div className="food-result-name">{recipe.name}</div>
                              <div className="food-result-sub tabular">
                                {recipe.calories} cals / {recipe.servingLabel} · {recipe.servings}{' '}
                                servings · {recipe.ingredients.length} ing
                                {recipe.totalGrams ? ` · ${recipe.totalGrams}g total` : ''}
                              </div>
                            </div>
                            <button
                              type="button"
                              className="icon-btn"
                              aria-label={recipe.isFavorite ? 'Unfavorite recipe' : 'Favorite recipe'}
                              onClick={() => onToggleFavoriteRecipe(recipe.id, !recipe.isFavorite)}
                            >
                              <Star
                                size={15}
                                fill={recipe.isFavorite ? '#f3b72f' : 'none'}
                                color={recipe.isFavorite ? '#f3b72f' : 'var(--text-muted)'}
                              />
                            </button>
                            <button
                              type="button"
                              className="icon-btn"
                              aria-label={`Edit ${recipe.name}`}
                              onClick={() => {
                                setEditingRecipe(recipe);
                                setRecipeBuilderOpen(true);
                              }}
                            >
                              <Pencil size={14} />
                            </button>
                            <button
                              type="button"
                              className="icon-btn"
                              aria-label={`Delete ${recipe.name}`}
                              onClick={() => onDeleteRecipe(recipe.id)}
                            >
                              <Trash2 size={14} />
                            </button>
                            <button
                              type="button"
                              className="circle-plus-btn"
                              aria-label={`Log 1 ${recipe.servingLabel} of ${recipe.name}`}
                              disabled={saving}
                              onClick={() => handleQuickLogOneTap(asPickable)}
                            >
                              <Plus size={18} />
                            </button>
                          </div>
                        );
                      })
                    )}
                  </div>
                </>
              )}

              {/* MEALS TAB */}
              {tab === 'meals' && mealBuilderOpen && (
                <SavedMealBuilder
                  existingMeal={editingSavedMeal}
                  initialItems={editingSavedMeal ? undefined : initialSavedMealItems}
                  initialMealType={mealType}
                  pickableFoods={allBuilderFoods}
                  saving={saving}
                  onCancel={() => {
                    setMealBuilderOpen(false);
                    setEditingSavedMeal(null);
                  }}
                  onSave={handleSaveMeal}
                />
              )}

              {tab === 'meals' && !mealBuilderOpen && previewingMeal && (
                <div className="form-grid">
                  <button
                    type="button"
                    className="text-action-btn"
                    onClick={() => setPreviewingMeal(null)}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 4, justifySelf: 'start', paddingLeft: 0 }}
                  >
                    <ArrowLeft size={14} />
                    Back to Meals
                  </button>

                  <div className="food-result-list">
                    {previewingMeal.items.map((item, idx) => {
                      const isChecked = previewChecked[idx] !== false;
                      return (
                        <label
                          key={`${item.name}-${idx}`}
                          className={`food-result-row ${isChecked ? 'selected' : ''}`}
                          style={{ cursor: 'pointer' }}
                        >
                          <input
                            type="checkbox"
                            className="row-checkbox"
                            checked={isChecked}
                            onChange={() =>
                              setPreviewChecked((prev) => ({ ...prev, [idx]: !isChecked }))
                            }
                          />
                          <div className="food-result-main">
                            <div className="food-result-name">{item.name}</div>
                            <div className="food-result-sub tabular">
                              {item.servingAmount} {item.servingUnit} · P {item.proteinG}g · C{' '}
                              {item.carbsG}g · F {item.fatG}g
                            </div>
                          </div>
                          <span className="meal-item-cal tabular">{Math.round(item.calories)}</span>
                        </label>
                      );
                    })}
                  </div>

                  {(() => {
                    const selectedItems = previewingMeal.items.filter(
                      (_, idx) => previewChecked[idx] !== false,
                    );
                    const totalCals = selectedItems.reduce((sum, i) => sum + i.calories, 0);
                    return (
                      <button
                        type="button"
                        id="log-saved-meal-subset-btn"
                        className="btn btn-primary"
                        disabled={saving || selectedItems.length === 0}
                        onClick={() => handleLogSavedMeal(previewingMeal, selectedItems)}
                      >
                        <Check size={16} />
                        {saving
                          ? 'Logging…'
                          : `Log ${selectedItems.length} items (${Math.round(totalCals)} cals) to ${MEAL_LABELS[mealType]}`}
                      </button>
                    );
                  })()}
                </div>
              )}

              {tab === 'meals' && !mealBuilderOpen && !previewingMeal && (
                <>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <div className="search-box" style={{ flex: 1 }}>
                      <Search size={17} />
                      <input
                        type="search"
                        className="search-input"
                        placeholder="Search saved meals…"
                        value={mealQuery}
                        onChange={(e) => setMealQuery(e.target.value)}
                      />
                    </div>
                    <button
                      type="button"
                      id="new-saved-meal-btn"
                      className="btn btn-primary btn-sm"
                      onClick={() => {
                        setEditingSavedMeal(null);
                        setMealBuilderOpen(true);
                      }}
                    >
                      <Plus size={14} />
                      New Meal
                    </button>
                  </div>

                  <div className="food-result-list">
                    {filteredMeals.length === 0 ? (
                      <div className="empty-state">
                        <Bookmark size={24} style={{ opacity: 0.5, marginBottom: 6 }} />
                        <div>No saved meals yet. Tap "Save Meal" on any logged meal card or create one here.</div>
                      </div>
                    ) : (
                      filteredMeals.map((meal) => (
                        <div key={meal.id} className="food-result-row">
                          <div
                            className="food-result-main"
                            role="button"
                            tabIndex={0}
                            onClick={() => openMealPreview(meal)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                openMealPreview(meal);
                              }
                            }}
                          >
                            <div className="food-result-name">{meal.name}</div>
                            <div className="food-result-sub tabular">
                              {meal.totalCalories} cals · {meal.items.length} items ·{' '}
                              {MEAL_LABELS[meal.defaultMealType]}
                            </div>
                            <div className="food-result-sub" style={{ opacity: 0.85, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {meal.items.map((i) => i.name).join(', ')}
                            </div>
                          </div>
                          <button
                            type="button"
                            className="icon-btn"
                            aria-label={meal.isFavorite ? 'Unfavorite meal' : 'Favorite meal'}
                            onClick={() => onToggleFavoriteSavedMeal(meal.id, !meal.isFavorite)}
                          >
                            <Star
                              size={15}
                              fill={meal.isFavorite ? '#f3b72f' : 'none'}
                              color={meal.isFavorite ? '#f3b72f' : 'var(--text-muted)'}
                            />
                          </button>
                          <button
                            type="button"
                            className="icon-btn"
                            aria-label={`Edit ${meal.name}`}
                            onClick={() => {
                              setEditingSavedMeal(meal);
                              setMealBuilderOpen(true);
                            }}
                          >
                            <Pencil size={14} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn"
                            aria-label={`Delete ${meal.name}`}
                            onClick={() => onDeleteSavedMeal(meal.id)}
                          >
                            <Trash2 size={14} />
                          </button>
                          <button
                            type="button"
                            className="circle-plus-btn"
                            aria-label={`Log ${meal.name}`}
                            disabled={saving}
                            onClick={() => handleLogSavedMeal(meal)}
                          >
                            <Plus size={18} />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </>
              )}

              {/* QUICK ADD TAB */}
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
            </>
          )}
        </div>
      </div>
    </div>
  );
}

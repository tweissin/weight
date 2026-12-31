import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  signInWithGoogle,
  signOutUser,
} from '../firebase';
import {
  DEFAULT_PROFILE,
  type CustomFood,
  type DailyStatus,
  type ExerciseEntry,
  type FoodEntry,
  type MealType,
  type NewCustomFoodInput,
  type NewExerciseEntryInput,
  type NewFoodEntryInput,
  type WeightLogEntry,
  type WeightProfileData,
} from '../types';
import {
  calculateRecommendedBudget,
  clampNumber,
  getTodayStr,
  roundNutrient,
  shiftDateStr,
} from '../utils/calculations';

interface AppContextValue {
  user: User | null;
  authReady: boolean;
  dataLoading: boolean;
  authNotice: { message: string; needsExternalBrowser: boolean } | null;
  errorBanner: string | null;
  clearAuthNotice: () => void;
  clearErrorBanner: () => void;
  handleSignIn: () => Promise<User | null>;
  handleSignOut: () => Promise<void>;

  selectedDate: string;
  setSelectedDate: (date: string) => void;

  profile: WeightProfileData;
  hasSavedProfile: boolean;
  foodEntries: FoodEntry[];
  exerciseEntries: ExerciseEntry[];
  weightEntries: WeightLogEntry[];
  dailyStatuses: DailyStatus[];
  customFoods: CustomFood[];

  saveProfile: (next: Omit<WeightProfileData, 'ownerId'>) => Promise<boolean>;
  addFoodEntry: (input: NewFoodEntryInput) => Promise<boolean>;
  updateFoodEntry: (id: string, updates: Partial<NewFoodEntryInput>) => Promise<boolean>;
  deleteFoodEntry: (id: string) => Promise<boolean>;
  copyMealFromYesterday: (date: string, mealType: MealType) => Promise<boolean>;
  addExerciseEntry: (input: NewExerciseEntryInput) => Promise<boolean>;
  deleteExerciseEntry: (id: string) => Promise<boolean>;
  logWeight: (date: string, weightLbs: number, note: string) => Promise<boolean>;
  deleteWeightEntry: (id: string) => Promise<boolean>;
  toggleDoneLogging: (date: string, nextValue: boolean) => Promise<boolean>;
  adjustWater: (date: string, deltaOz: number) => Promise<boolean>;
  createCustomFood: (input: NewCustomFoodInput) => Promise<string | null>;
  updateCustomFood: (id: string, updates: Partial<NewCustomFoodInput>) => Promise<boolean>;
  deleteCustomFood: (id: string) => Promise<boolean>;
  toggleFavoriteFood: (id: string, nextFav: boolean) => Promise<boolean>;
}

const AppContext = createContext<AppContextValue | null>(null);

function formatUserFriendlyError(err: unknown, rawMessage: string): string {
  const lower = rawMessage.toLowerCase();
  if (lower.includes('missing or insufficient permissions') || lower.includes('permission-denied')) {
    return 'Access denied for this account. Make sure you are signed in with an authorized Google account.';
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return rawMessage || 'Could not save changes. Please try again.';
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [dataLoading, setDataLoading] = useState(false);
  const [authNotice, setAuthNotice] = useState<{
    message: string;
    needsExternalBrowser: boolean;
  } | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const [selectedDate, setSelectedDate] = useState<string>(() => getTodayStr());

  const [profile, setProfile] = useState<WeightProfileData>(DEFAULT_PROFILE);
  const [hasSavedProfile, setHasSavedProfile] = useState(false);
  const [foodEntries, setFoodEntries] = useState<FoodEntry[]>([]);
  const [exerciseEntries, setExerciseEntries] = useState<ExerciseEntry[]>([]);
  const [weightEntries, setWeightEntries] = useState<WeightLogEntry[]>([]);
  const [dailyStatuses, setDailyStatuses] = useState<DailyStatus[]>([]);
  const [customFoods, setCustomFoods] = useState<CustomFood[]>([]);

  // In-flight locks to keep deterministic-ID create vs update checks race-free.
  const lockRef = useRef<Record<string, boolean>>({});
  const withLock = useCallback(async <T,>(key: string, fn: () => Promise<T>): Promise<T | null> => {
    if (lockRef.current[key]) return null;
    lockRef.current[key] = true;
    try {
      return await fn();
    } finally {
      delete lockRef.current[key];
    }
  }, []);

  const clearAuthNotice = useCallback(() => setAuthNotice(null), []);
  const clearErrorBanner = useCallback(() => setErrorBanner(null), []);

  const resetData = useCallback(() => {
    setProfile(DEFAULT_PROFILE);
    setHasSavedProfile(false);
    setFoodEntries([]);
    setExerciseEntries([]);
    setWeightEntries([]);
    setDailyStatuses([]);
    setCustomFoods([]);
  }, []);

  const handleSignIn = useCallback(async (): Promise<User | null> => {
    setAuthNotice(null);
    setErrorBanner(null);
    const result = await signInWithGoogle();
    if (result.user) {
      return result.user;
    }
    if (result.errorCode && result.errorCode !== 'redirecting-localhost') {
      setAuthNotice({
        message: result.errorMessage || 'Google Sign-In did not complete.',
        needsExternalBrowser: result.needsExternalBrowser,
      });
    }
    return null;
  }, []);

  const handleSignOut = useCallback(async (): Promise<void> => {
    setAuthNotice(null);
    setErrorBanner(null);
    await signOutUser();
  }, []);

  const ensureSignedIn = useCallback(async (): Promise<User | null> => {
    if (auth.currentUser) return auth.currentUser;
    return handleSignIn();
  }, [handleSignIn]);

  // Attach Firestore listeners strictly inside onAuthStateChanged when signed in.
  useEffect(() => {
    let unsubs: Unsubscribe[] = [];

    const unsubscribeAuth = onAuthStateChanged(auth, (nextUser) => {
      unsubs.forEach((fn) => fn());
      unsubs = [];

      setUser(nextUser);
      setAuthReady(true);

      if (!nextUser) {
        setDataLoading(false);
        resetData();
        return;
      }

      setDataLoading(true);
      setErrorBanner(null);
      const uid = nextUser.uid;
      let loadedCount = 0;
      const markLoaded = () => {
        loadedCount += 1;
        if (loadedCount >= 6) setDataLoading(false);
      };

      const onSnapError = (op: OperationType, path: string) => (err: unknown) => {
        const info = handleFirestoreError(err, op, path);
        setErrorBanner(formatUserFriendlyError(err, info.error));
        setDataLoading(false);
      };

      // 1. User Profile
      const profileRef = doc(db, 'weight_profiles', uid);
      unsubs.push(
        onSnapshot(
          profileRef,
          (snap) => {
            if (snap.exists()) {
              const data = snap.data() as WeightProfileData;
              setProfile({
                ...DEFAULT_PROFILE,
                ...data,
                ownerId: uid,
              });
              setHasSavedProfile(true);
            } else {
              setProfile({
                ...DEFAULT_PROFILE,
                ownerId: uid,
                displayName: (nextUser.displayName || 'Me').slice(0, 80),
              });
              setHasSavedProfile(false);
            }
            markLoaded();
          },
          onSnapError(OperationType.GET, `weight_profiles/${uid}`),
        ),
      );

      // 2. Food Entries (single where clause; sort client-side)
      unsubs.push(
        onSnapshot(
          query(collection(db, 'weight_food_entries'), where('ownerId', '==', uid)),
          (snap) => {
            const list: FoodEntry[] = snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<FoodEntry, 'id'>),
            }));
            list.sort((a, b) => (a.date === b.date ? a.name.localeCompare(b.name) : b.date.localeCompare(a.date)));
            setFoodEntries(list);
            markLoaded();
          },
          onSnapError(OperationType.LIST, 'weight_food_entries'),
        ),
      );

      // 3. Exercise Entries
      unsubs.push(
        onSnapshot(
          query(collection(db, 'weight_exercise_entries'), where('ownerId', '==', uid)),
          (snap) => {
            const list: ExerciseEntry[] = snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<ExerciseEntry, 'id'>),
            }));
            list.sort((a, b) => (a.date === b.date ? a.name.localeCompare(b.name) : b.date.localeCompare(a.date)));
            setExerciseEntries(list);
            markLoaded();
          },
          onSnapError(OperationType.LIST, 'weight_exercise_entries'),
        ),
      );

      // 4. Weight Entries
      unsubs.push(
        onSnapshot(
          query(collection(db, 'weight_entries'), where('ownerId', '==', uid)),
          (snap) => {
            const list: WeightLogEntry[] = snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<WeightLogEntry, 'id'>),
            }));
            list.sort((a, b) => a.date.localeCompare(b.date));
            setWeightEntries(list);
            markLoaded();
          },
          onSnapError(OperationType.LIST, 'weight_entries'),
        ),
      );

      // 5. Daily Statuses (Done Logging + Water)
      unsubs.push(
        onSnapshot(
          query(collection(db, 'weight_daily_status'), where('ownerId', '==', uid)),
          (snap) => {
            const list: DailyStatus[] = snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<DailyStatus, 'id'>),
            }));
            list.sort((a, b) => a.date.localeCompare(b.date));
            setDailyStatuses(list);
            markLoaded();
          },
          onSnapError(OperationType.LIST, 'weight_daily_status'),
        ),
      );

      // 6. Custom Foods
      unsubs.push(
        onSnapshot(
          query(collection(db, 'weight_custom_foods'), where('ownerId', '==', uid)),
          (snap) => {
            const list: CustomFood[] = snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<CustomFood, 'id'>),
            }));
            list.sort((a, b) => a.name.localeCompare(b.name));
            setCustomFoods(list);
            markLoaded();
          },
          onSnapError(OperationType.LIST, 'weight_custom_foods'),
        ),
      );
    });

    return () => {
      unsubscribeAuth();
      unsubs.forEach((fn) => fn());
    };
  }, [resetData]);

  const saveProfile = useCallback(
    async (next: Omit<WeightProfileData, 'ownerId'>): Promise<boolean> => {
      const currentUser = await ensureSignedIn();
      if (!currentUser) return false;
      const uid = currentUser.uid;
      const result = await withLock(`profile_${uid}`, async () => {
        const ref = doc(db, 'weight_profiles', uid);
        const sanitized = {
          displayName: (next.displayName || currentUser.displayName || 'Me').trim().slice(0, 80) || 'Me',
          unitSystem: next.unitSystem,
          sex: next.sex,
          age: Math.round(clampNumber(next.age, 13, 120)),
          heightCm: roundNutrient(clampNumber(next.heightCm, 90, 260), 1),
          startWeightLbs: roundNutrient(clampNumber(next.startWeightLbs, 50, 1000), 1),
          startDate: next.startDate,
          currentWeightLbs: roundNutrient(clampNumber(next.currentWeightLbs, 50, 1000), 1),
          goalWeightLbs: roundNutrient(clampNumber(next.goalWeightLbs, 50, 1000), 1),
          activityLevel: next.activityLevel,
          weeklyPaceLbs: roundNutrient(clampNumber(next.weeklyPaceLbs, -2, 2), 2),
          dailyCalorieBudget: Math.round(clampNumber(next.dailyCalorieBudget, 1000, 8000)),
          customBudgetOverride: Boolean(next.customBudgetOverride),
          addExerciseBonus: Boolean(next.addExerciseBonus),
          proteinGoalG: Math.round(clampNumber(next.proteinGoalG, 20, 400)),
          satFatLimitG: Math.round(clampNumber(next.satFatLimitG, 5, 100)),
          sodiumLimitMg: Math.round(clampNumber(next.sodiumLimitMg, 500, 6000)),
          fiberGoalG: Math.round(clampNumber(next.fiberGoalG, 5, 120)),
          carbsPct: Math.round(clampNumber(next.carbsPct, 5, 80)),
          fatPct: Math.round(clampNumber(next.fatPct, 5, 80)),
          proteinPct: Math.round(clampNumber(next.proteinPct, 5, 80)),
          dailyWaterGoalOz: Math.round(clampNumber(next.dailyWaterGoalOz, 8, 300)),
        };

        // Guarantee macro split stays within [5, 80] and sums strictly to 100
        let pPct = Math.round(clampNumber(sanitized.proteinPct, 5, 80));
        let fPct = Math.round(clampNumber(sanitized.fatPct, 5, 80));
        if (pPct + fPct > 95) {
          fPct = Math.max(5, 95 - pPct);
        }
        let cPct = 100 - pPct - fPct;
        if (cPct > 80) {
          const overflow = cPct - 80;
          cPct = 80;
          pPct = Math.min(80, pPct + overflow);
          if (pPct + cPct + fPct !== 100) {
            fPct = 100 - pPct - cPct;
          }
        }
        sanitized.proteinPct = pPct;
        sanitized.fatPct = fPct;
        sanitized.carbsPct = cPct;

        try {
          const snap = await getDoc(ref);
          if (snap.exists()) {
            await updateDoc(ref, {
              ...sanitized,
              updatedAt: serverTimestamp(),
            });
          } else {
            await setDoc(ref, {
              ownerId: uid,
              ...sanitized,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          setErrorBanner(null);
          return true;
        } catch (err) {
          const info = handleFirestoreError(err, OperationType.WRITE, `weight_profiles/${uid}`);
          setErrorBanner(formatUserFriendlyError(err, info.error));
          return false;
        }
      });
      return Boolean(result);
    },
    [ensureSignedIn, withLock],
  );

  const addFoodEntry = useCallback(
    async (input: NewFoodEntryInput): Promise<boolean> => {
      const cleanName = input.name.trim().slice(0, 120);
      if (!cleanName) {
        setErrorBanner('Food name cannot be blank.');
        return false;
      }
      const currentUser = await ensureSignedIn();
      if (!currentUser) return false;
      try {
        await addDoc(collection(db, 'weight_food_entries'), {
          ownerId: currentUser.uid,
          date: input.date,
          mealType: input.mealType,
          name: cleanName,
          brand: input.brand.trim().slice(0, 80),
          servingUnit: input.servingUnit.trim().slice(0, 40) || 'serving',
          servingAmount: roundNutrient(clampNumber(input.servingAmount, 0.05, 1000), 2),
          calories: Math.round(clampNumber(input.calories, 0, 10000)),
          proteinG: roundNutrient(clampNumber(input.proteinG, 0, 1000), 1),
          carbsG: roundNutrient(clampNumber(input.carbsG, 0, 1000), 1),
          fatG: roundNutrient(clampNumber(input.fatG, 0, 1000), 1),
          satFatG: roundNutrient(clampNumber(input.satFatG, 0, 500), 1),
          sodiumMg: Math.round(clampNumber(input.sodiumMg, 0, 50000)),
          fiberG: roundNutrient(clampNumber(input.fiberG, 0, 500), 1),
          isQuickAdd: Boolean(input.isQuickAdd),
          version: 1,
          source: 'web',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setErrorBanner(null);
        return true;
      } catch (err) {
        const info = handleFirestoreError(err, OperationType.CREATE, 'weight_food_entries');
        setErrorBanner(formatUserFriendlyError(err, info.error));
        return false;
      }
    },
    [ensureSignedIn],
  );

  const updateFoodEntry = useCallback(
    async (id: string, updates: Partial<NewFoodEntryInput>): Promise<boolean> => {
      const currentUser = await ensureSignedIn();
      if (!currentUser) return false;
      try {
        const payload: Record<string, unknown> = {
          updatedAt: serverTimestamp(),
        };
        if (updates.date !== undefined) payload.date = updates.date;
        if (updates.mealType !== undefined) payload.mealType = updates.mealType;
        if (updates.name !== undefined) payload.name = updates.name.trim().slice(0, 120);
        if (updates.brand !== undefined) payload.brand = updates.brand.trim().slice(0, 80);
        if (updates.servingUnit !== undefined) payload.servingUnit = updates.servingUnit.trim().slice(0, 40) || 'serving';
        if (updates.servingAmount !== undefined) payload.servingAmount = roundNutrient(clampNumber(updates.servingAmount, 0.05, 1000), 2);
        if (updates.calories !== undefined) payload.calories = Math.round(clampNumber(updates.calories, 0, 10000));
        if (updates.proteinG !== undefined) payload.proteinG = roundNutrient(clampNumber(updates.proteinG, 0, 1000), 1);
        if (updates.carbsG !== undefined) payload.carbsG = roundNutrient(clampNumber(updates.carbsG, 0, 1000), 1);
        if (updates.fatG !== undefined) payload.fatG = roundNutrient(clampNumber(updates.fatG, 0, 1000), 1);
        if (updates.satFatG !== undefined) payload.satFatG = roundNutrient(clampNumber(updates.satFatG, 0, 500), 1);
        if (updates.sodiumMg !== undefined) payload.sodiumMg = Math.round(clampNumber(updates.sodiumMg, 0, 50000));
        if (updates.fiberG !== undefined) payload.fiberG = roundNutrient(clampNumber(updates.fiberG, 0, 500), 1);
        if (updates.isQuickAdd !== undefined) payload.isQuickAdd = Boolean(updates.isQuickAdd);
        const ref = doc(db, 'weight_food_entries', id);
        await runTransaction(db, async (tx) => {
          const snap = await tx.get(ref);
          if (!snap.exists()) {
            throw new Error('Food entry no longer exists.');
          }
          const existing = snap.data();
          const curVer =
            typeof existing.version === 'number' && Number.isInteger(existing.version) && existing.version >= 1
              ? existing.version
              : 1;
          tx.update(ref, {
            ...payload,
            version: curVer + 1,
          });
        });
        setErrorBanner(null);
        return true;
      } catch (err) {
        const info = handleFirestoreError(err, OperationType.UPDATE, `weight_food_entries/${id}`);
        setErrorBanner(formatUserFriendlyError(err, info.error));
        return false;
      }
    },
    [ensureSignedIn],
  );

  const deleteFoodEntry = useCallback(
    async (id: string): Promise<boolean> => {
      const currentUser = await ensureSignedIn();
      if (!currentUser) return false;
      try {
        await deleteDoc(doc(db, 'weight_food_entries', id));
        setErrorBanner(null);
        return true;
      } catch (err) {
        const info = handleFirestoreError(err, OperationType.DELETE, `weight_food_entries/${id}`);
        setErrorBanner(formatUserFriendlyError(err, info.error));
        return false;
      }
    },
    [ensureSignedIn],
  );

  const copyMealFromYesterday = useCallback(
    async (date: string, mealType: MealType): Promise<boolean> => {
      const currentUser = await ensureSignedIn();
      if (!currentUser) return false;
      const yesterday = shiftDateStr(date, -1);
      const source = foodEntries.filter((f) => f.date === yesterday && f.mealType === mealType);
      if (source.length === 0) return false;
      for (const item of source) {
        const ok = await addFoodEntry({
          date,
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
          isQuickAdd: item.isQuickAdd,
        });
        if (!ok) return false;
      }
      return true;
    },
    [addFoodEntry, ensureSignedIn, foodEntries],
  );

  const addExerciseEntry = useCallback(
    async (input: NewExerciseEntryInput): Promise<boolean> => {
      const cleanName = input.name.trim().slice(0, 100);
      if (!cleanName) {
        setErrorBanner('Exercise name cannot be blank.');
        return false;
      }
      const currentUser = await ensureSignedIn();
      if (!currentUser) return false;
      try {
        await addDoc(collection(db, 'weight_exercise_entries'), {
          ownerId: currentUser.uid,
          date: input.date,
          name: cleanName,
          category: input.category,
          durationMin: Math.round(clampNumber(input.durationMin, 1, 1440)),
          caloriesBurned: Math.round(clampNumber(input.caloriesBurned, 0, 10000)),
          intensity: input.intensity,
          version: 1,
          source: 'web',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setErrorBanner(null);
        return true;
      } catch (err) {
        const info = handleFirestoreError(err, OperationType.CREATE, 'weight_exercise_entries');
        setErrorBanner(formatUserFriendlyError(err, info.error));
        return false;
      }
    },
    [ensureSignedIn],
  );

  const deleteExerciseEntry = useCallback(
    async (id: string): Promise<boolean> => {
      const currentUser = await ensureSignedIn();
      if (!currentUser) return false;
      try {
        await deleteDoc(doc(db, 'weight_exercise_entries', id));
        setErrorBanner(null);
        return true;
      } catch (err) {
        const info = handleFirestoreError(err, OperationType.DELETE, `weight_exercise_entries/${id}`);
        setErrorBanner(formatUserFriendlyError(err, info.error));
        return false;
      }
    },
    [ensureSignedIn],
  );

  const logWeight = useCallback(
    async (date: string, weightLbs: number, note: string): Promise<boolean> => {
      const currentUser = await ensureSignedIn();
      if (!currentUser) return false;
      const uid = currentUser.uid;
      const entryId = `${uid}_${date}`;
      const cleanWeight = roundNutrient(clampNumber(weightLbs, 50, 1000), 1);
      const cleanNote = note.trim().slice(0, 200);

      const ok = await withLock(`weight_${entryId}`, async () => {
        try {
          const ref = doc(db, 'weight_entries', entryId);
          await runTransaction(db, async (tx) => {
            const snap = await tx.get(ref);
            if (snap.exists()) {
              const cur = snap.data() as { version?: unknown };
              const curVer =
                typeof cur.version === 'number' && Number.isInteger(cur.version) && cur.version >= 1
                  ? cur.version
                  : 1;
              tx.update(ref, {
                weightLbs: cleanWeight,
                note: cleanNote,
                version: curVer + 1,
                updatedAt: serverTimestamp(),
              });
            } else {
              tx.set(ref, {
                ownerId: uid,
                date,
                weightLbs: cleanWeight,
                note: cleanNote,
                version: 1,
                source: 'web',
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            }
          });

          // Update profile current weight if this weigh-in is the latest date and profile exists
          const maxExistingDate = weightEntries.reduce((max, e) => (e.date > max ? e.date : max), '');
          if (hasSavedProfile && date >= maxExistingDate) {
            const profileRef = doc(db, 'weight_profiles', uid);
            const profileUpdates: Record<string, unknown> = {
              currentWeightLbs: cleanWeight,
              updatedAt: serverTimestamp(),
            };
            if (!profile.customBudgetOverride) {
              profileUpdates.dailyCalorieBudget = Math.round(
                clampNumber(
                  calculateRecommendedBudget({
                    currentWeightLbs: cleanWeight,
                    heightCm: profile.heightCm,
                    age: profile.age,
                    sex: profile.sex,
                    activityLevel: profile.activityLevel,
                    weeklyPaceLbs: profile.weeklyPaceLbs,
                  }),
                  1000,
                  8000,
                ),
              );
            }
            await updateDoc(profileRef, profileUpdates);
          }

          setErrorBanner(null);
          return true;
        } catch (err) {
          const info = handleFirestoreError(err, OperationType.WRITE, `weight_entries/${entryId}`);
          setErrorBanner(formatUserFriendlyError(err, info.error));
          return false;
        }
      });
      return Boolean(ok);
    },
    [ensureSignedIn, hasSavedProfile, profile, weightEntries, withLock],
  );

  const deleteWeightEntry = useCallback(
    async (id: string): Promise<boolean> => {
      const currentUser = await ensureSignedIn();
      if (!currentUser) return false;
      try {
        await deleteDoc(doc(db, 'weight_entries', id));
        setErrorBanner(null);
        return true;
      } catch (err) {
        const info = handleFirestoreError(err, OperationType.DELETE, `weight_entries/${id}`);
        setErrorBanner(formatUserFriendlyError(err, info.error));
        return false;
      }
    },
    [ensureSignedIn],
  );

  const toggleDoneLogging = useCallback(
    async (date: string, nextValue: boolean): Promise<boolean> => {
      const currentUser = await ensureSignedIn();
      if (!currentUser) return false;
      const uid = currentUser.uid;
      const statusId = `${uid}_${date}`;
      const ok = await withLock(`status_${statusId}`, async () => {
        try {
          const ref = doc(db, 'weight_daily_status', statusId);
          await runTransaction(db, async (tx) => {
            const snap = await tx.get(ref);
            if (snap.exists()) {
              const cur = snap.data() as { version?: unknown };
              const curVer =
                typeof cur.version === 'number' && Number.isInteger(cur.version) && cur.version >= 1
                  ? cur.version
                  : 1;
              tx.update(ref, {
                isDoneLogging: Boolean(nextValue),
                version: curVer + 1,
                updatedAt: serverTimestamp(),
              });
            } else {
              tx.set(ref, {
                ownerId: uid,
                date,
                isDoneLogging: Boolean(nextValue),
                waterOz: 0,
                waterGoalOz: Math.round(clampNumber(profile.dailyWaterGoalOz, 8, 300)),
                version: 1,
                source: 'web',
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            }
          });
          setErrorBanner(null);
          return true;
        } catch (err) {
          const info = handleFirestoreError(err, OperationType.WRITE, `weight_daily_status/${statusId}`);
          setErrorBanner(formatUserFriendlyError(err, info.error));
          return false;
        }
      });
      return Boolean(ok);
    },
    [ensureSignedIn, profile.dailyWaterGoalOz, withLock],
  );

  const adjustWater = useCallback(
    async (date: string, deltaOz: number): Promise<boolean> => {
      const currentUser = await ensureSignedIn();
      if (!currentUser) return false;
      const uid = currentUser.uid;
      const statusId = `${uid}_${date}`;
      const ok = await withLock(`status_${statusId}`, async () => {
        try {
          const ref = doc(db, 'weight_daily_status', statusId);
          await runTransaction(db, async (tx) => {
            const snap = await tx.get(ref);
            if (snap.exists()) {
              const curData = snap.data() as { waterOz?: unknown; version?: unknown };
              const cur = Number(curData.waterOz || 0);
              const curVer =
                typeof curData.version === 'number' && Number.isInteger(curData.version) && curData.version >= 1
                  ? curData.version
                  : 1;
              tx.update(ref, {
                waterOz: Math.round(clampNumber(cur + deltaOz, 0, 500)),
                waterGoalOz: Math.round(clampNumber(profile.dailyWaterGoalOz, 8, 300)),
                version: curVer + 1,
                updatedAt: serverTimestamp(),
              });
            } else {
              tx.set(ref, {
                ownerId: uid,
                date,
                isDoneLogging: false,
                waterOz: Math.round(clampNumber(deltaOz, 0, 500)),
                waterGoalOz: Math.round(clampNumber(profile.dailyWaterGoalOz, 8, 300)),
                version: 1,
                source: 'web',
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            }
          });
          setErrorBanner(null);
          return true;
        } catch (err) {
          const info = handleFirestoreError(err, OperationType.WRITE, `weight_daily_status/${statusId}`);
          setErrorBanner(formatUserFriendlyError(err, info.error));
          return false;
        }
      });
      return Boolean(ok);
    },
    [ensureSignedIn, profile.dailyWaterGoalOz, withLock],
  );

  const createCustomFood = useCallback(
    async (input: NewCustomFoodInput): Promise<string | null> => {
      const cleanName = input.name.trim().slice(0, 120);
      if (!cleanName) {
        setErrorBanner('Food name cannot be blank.');
        return null;
      }
      const currentUser = await ensureSignedIn();
      if (!currentUser) return null;
      try {
        const ref = await addDoc(collection(db, 'weight_custom_foods'), {
          ownerId: currentUser.uid,
          name: cleanName,
          brand: input.brand.trim().slice(0, 80),
          category: input.category,
          servingSize: roundNutrient(clampNumber(input.servingSize, 0.05, 5000), 2),
          servingUnit: input.servingUnit.trim().slice(0, 40) || 'serving',
          calories: Math.round(clampNumber(input.calories, 0, 10000)),
          proteinG: roundNutrient(clampNumber(input.proteinG, 0, 1000), 1),
          carbsG: roundNutrient(clampNumber(input.carbsG, 0, 1000), 1),
          fatG: roundNutrient(clampNumber(input.fatG, 0, 1000), 1),
          satFatG: roundNutrient(clampNumber(input.satFatG, 0, 500), 1),
          sodiumMg: Math.round(clampNumber(input.sodiumMg, 0, 50000)),
          fiberG: roundNutrient(clampNumber(input.fiberG, 0, 500), 1),
          isFavorite: Boolean(input.isFavorite),
          version: 1,
          source: 'web',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setErrorBanner(null);
        return ref.id;
      } catch (err) {
        const info = handleFirestoreError(err, OperationType.CREATE, 'weight_custom_foods');
        setErrorBanner(formatUserFriendlyError(err, info.error));
        return null;
      }
    },
    [ensureSignedIn],
  );

  const updateCustomFood = useCallback(
    async (id: string, updates: Partial<NewCustomFoodInput>): Promise<boolean> => {
      const currentUser = await ensureSignedIn();
      if (!currentUser) return false;
      try {
        const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
        if (updates.name !== undefined) payload.name = updates.name.trim().slice(0, 120);
        if (updates.brand !== undefined) payload.brand = updates.brand.trim().slice(0, 80);
        if (updates.category !== undefined) payload.category = updates.category;
        if (updates.servingSize !== undefined) payload.servingSize = roundNutrient(clampNumber(updates.servingSize, 0.05, 5000), 2);
        if (updates.servingUnit !== undefined) payload.servingUnit = updates.servingUnit.trim().slice(0, 40) || 'serving';
        if (updates.calories !== undefined) payload.calories = Math.round(clampNumber(updates.calories, 0, 10000));
        if (updates.proteinG !== undefined) payload.proteinG = roundNutrient(clampNumber(updates.proteinG, 0, 1000), 1);
        if (updates.carbsG !== undefined) payload.carbsG = roundNutrient(clampNumber(updates.carbsG, 0, 1000), 1);
        if (updates.fatG !== undefined) payload.fatG = roundNutrient(clampNumber(updates.fatG, 0, 1000), 1);
        if (updates.satFatG !== undefined) payload.satFatG = roundNutrient(clampNumber(updates.satFatG, 0, 500), 1);
        if (updates.sodiumMg !== undefined) payload.sodiumMg = Math.round(clampNumber(updates.sodiumMg, 0, 50000));
        if (updates.fiberG !== undefined) payload.fiberG = roundNutrient(clampNumber(updates.fiberG, 0, 500), 1);
        if (updates.isFavorite !== undefined) payload.isFavorite = Boolean(updates.isFavorite);
        const ref = doc(db, 'weight_custom_foods', id);
        await runTransaction(db, async (tx) => {
          const snap = await tx.get(ref);
          if (!snap.exists()) {
            throw new Error('Custom food no longer exists.');
          }
          const existing = snap.data();
          const curVer =
            typeof existing.version === 'number' && Number.isInteger(existing.version) && existing.version >= 1
              ? existing.version
              : 1;
          tx.update(ref, {
            ...payload,
            version: curVer + 1,
          });
        });
        setErrorBanner(null);
        return true;
      } catch (err) {
        const info = handleFirestoreError(err, OperationType.UPDATE, `weight_custom_foods/${id}`);
        setErrorBanner(formatUserFriendlyError(err, info.error));
        return false;
      }
    },
    [ensureSignedIn],
  );

  const deleteCustomFood = useCallback(
    async (id: string): Promise<boolean> => {
      const currentUser = await ensureSignedIn();
      if (!currentUser) return false;
      try {
        await deleteDoc(doc(db, 'weight_custom_foods', id));
        setErrorBanner(null);
        return true;
      } catch (err) {
        const info = handleFirestoreError(err, OperationType.DELETE, `weight_custom_foods/${id}`);
        setErrorBanner(formatUserFriendlyError(err, info.error));
        return false;
      }
    },
    [ensureSignedIn],
  );

  const toggleFavoriteFood = useCallback(
    async (id: string, nextFav: boolean): Promise<boolean> => {
      return updateCustomFood(id, { isFavorite: nextFav });
    },
    [updateCustomFood],
  );

  const value = useMemo<AppContextValue>(
    () => ({
      user,
      authReady,
      dataLoading,
      authNotice,
      errorBanner,
      clearAuthNotice,
      clearErrorBanner,
      handleSignIn,
      handleSignOut,
      selectedDate,
      setSelectedDate,
      profile,
      hasSavedProfile,
      foodEntries,
      exerciseEntries,
      weightEntries,
      dailyStatuses,
      customFoods,
      saveProfile,
      addFoodEntry,
      updateFoodEntry,
      deleteFoodEntry,
      copyMealFromYesterday,
      addExerciseEntry,
      deleteExerciseEntry,
      logWeight,
      deleteWeightEntry,
      toggleDoneLogging,
      adjustWater,
      createCustomFood,
      updateCustomFood,
      deleteCustomFood,
      toggleFavoriteFood,
    }),
    [
      user,
      authReady,
      dataLoading,
      authNotice,
      errorBanner,
      clearAuthNotice,
      clearErrorBanner,
      handleSignIn,
      handleSignOut,
      selectedDate,
      profile,
      hasSavedProfile,
      foodEntries,
      exerciseEntries,
      weightEntries,
      dailyStatuses,
      customFoods,
      saveProfile,
      addFoodEntry,
      updateFoodEntry,
      deleteFoodEntry,
      copyMealFromYesterday,
      addExerciseEntry,
      deleteExerciseEntry,
      logWeight,
      deleteWeightEntry,
      toggleDoneLogging,
      adjustWater,
      createCustomFood,
      updateCustomFood,
      deleteCustomFood,
      toggleFavoriteFood,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}

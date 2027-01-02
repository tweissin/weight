import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  LayoutGrid,
  LogOut,
  Plus,
  Scale,
  TrendingDown,
  User as UserIcon,
} from 'lucide-react';
import { AuthBanner } from './components/AuthBanner';
import { AddFoodModal, type AddFoodModalTab } from './components/AddFoodModal';
import { DashboardView } from './components/DashboardView';
import { GoalsView } from './components/GoalsView';
import { LogExerciseModal } from './components/LogExerciseModal';
import { LogView } from './components/LogView';
import { RecordWeightModal } from './components/RecordWeightModal';
import { AppProvider, useApp } from './context/AppContext';
import type { ActiveTab, FoodEntry, FoodItemSnapshot, GoalTimeframe, MealType } from './types';
import { formatHeaderDate, getTodayStr, shiftDateStr } from './utils/calculations';

function AppShell() {
  const {
    user,
    authReady,
    dataLoading,
    handleSignIn,
    handleSignOut,
    selectedDate,
    setSelectedDate,
    profile,
    hasSavedProfile,
    foodEntries,
    weightEntries,
    customFoods,
    recipes,
    savedMeals,
    addFoodEntry,
    addFoodEntriesBatch,
    updateFoodEntry,
    addExerciseEntry,
    logWeight,
    createCustomFood,
    toggleFavoriteFood,
    createRecipe,
    updateRecipe,
    deleteRecipe,
    toggleFavoriteRecipe,
    createSavedMeal,
    updateSavedMeal,
    deleteSavedMeal,
    toggleFavoriteSavedMeal,
  } = useApp();

  const [activeTab, setActiveTab] = useState<ActiveTab>('log');
  const [goalsInitialTf, setGoalsInitialTf] = useState<GoalTimeframe>('All');

  const [foodModalOpen, setFoodModalOpen] = useState(false);
  const [foodModalMeal, setFoodModalMeal] = useState<MealType>('breakfast');
  const [foodModalInitialTab, setFoodModalInitialTab] = useState<AddFoodModalTab>('search');
  const [initialSavedMealItems, setInitialSavedMealItems] = useState<FoodItemSnapshot[] | undefined>(
    undefined,
  );
  const [editingEntry, setEditingEntry] = useState<FoodEntry | null>(null);
  const [exerciseModalOpen, setExerciseModalOpen] = useState(false);
  const [weightModalOpen, setWeightModalOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const triggerSignIn = useCallback(async () => {
    setSigningIn(true);
    try {
      await handleSignIn();
    } finally {
      setSigningIn(false);
    }
  }, [handleSignIn]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
  }, []);

  useEffect(() => {
    if (!toastMsg) return;
    const t = window.setTimeout(() => setToastMsg(null), 2600);
    return () => window.clearTimeout(t);
  }, [toastMsg]);

  useEffect(() => {
    if (!accountMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAccountMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [accountMenuOpen]);

  const openAddFood = (meal: MealType) => {
    setEditingEntry(null);
    setFoodModalInitialTab('search');
    setInitialSavedMealItems(undefined);
    setFoodModalMeal(meal);
    setFoodModalOpen(true);
  };

  const openEditFood = (entry: FoodEntry) => {
    setEditingEntry(entry);
    setFoodModalInitialTab('search');
    setInitialSavedMealItems(undefined);
    setFoodModalMeal(entry.mealType);
    setFoodModalOpen(true);
  };

  const openSaveMealFromEntries = (meal: MealType, entries: FoodEntry[]) => {
    setEditingEntry(null);
    setFoodModalMeal(meal);
    setFoodModalInitialTab('meals');
    setInitialSavedMealItems(
      entries.map((e) => ({
        name: e.name,
        brand: e.brand,
        servingAmount: e.servingAmount,
        servingUnit: e.servingUnit,
        calories: e.calories,
        proteinG: e.proteinG,
        carbsG: e.carbsG,
        fatG: e.fatG,
        satFatG: e.satFatG,
        sodiumMg: e.sodiumMg,
        fiberG: e.fiberG,
      })),
    );
    setFoodModalOpen(true);
  };

  const openGoalsPlan = () => {
    setGoalsInitialTf('Plan');
    setActiveTab('goals');
  };

  const isToday = selectedDate === getTodayStr();

  if (!authReady) {
    return (
      <main className="auth-gate" id="auth-loading">
        <div className="auth-gate-card">
          <img
            src="/weight/favicon.svg"
            alt="Calora logo"
            className="auth-gate-logo"
          />
          <h1 className="auth-gate-title">Calora</h1>
          <p className="auth-gate-subtitle">Checking sign-in…</p>
        </div>
      </main>
    );
  }

  if (!user) {
    return (
      <main className="auth-gate" id="auth-gate">
        <div className="auth-gate-card">
          <img
            src="/weight/favicon.svg"
            alt="Calora logo"
            className="auth-gate-logo"
          />
          <h1 className="auth-gate-title">Calora</h1>
          <p className="auth-gate-subtitle">
            Personal weight, calorie &amp; nutrition tracker
          </p>
          <div className="auth-gate-banners">
            <AuthBanner />
          </div>
          <button
            type="button"
            id="auth-gate-signin-btn"
            className="btn btn-primary auth-gate-btn"
            onClick={triggerSignIn}
            disabled={signingIn}
          >
            {signingIn ? 'Signing in…' : 'Sign in with Google'}
          </button>
          <p className="auth-gate-note">
            Uses the same Google account as /shopping and /finance
          </p>
        </div>
      </main>
    );
  }

  return (
    <div className="app-shell">
      {/* Desktop Left Rail */}
      <aside className="side-rail" aria-label="Main navigation">
        <div className="rail-brand">
          <img
            src="/weight/favicon.svg"
            alt="Calora logo"
            className="rail-brand-mark"
          />
          <span className="rail-brand-name">Calora</span>
        </div>

        <nav className="rail-nav">
          <button
            type="button"
            id="rail-dashboard-btn"
            className={`rail-nav-btn ${activeTab === 'dashboard' ? 'active' : ''}`}
            onClick={() => setActiveTab('dashboard')}
          >
            <LayoutGrid size={19} />
            Dashboard
          </button>
          <button
            type="button"
            id="rail-log-btn"
            className={`rail-nav-btn ${activeTab === 'log' ? 'active' : ''}`}
            onClick={() => setActiveTab('log')}
          >
            <ClipboardList size={19} />
            Log
          </button>
          <button
            type="button"
            id="rail-goals-btn"
            className={`rail-nav-btn ${activeTab === 'goals' ? 'active' : ''}`}
            onClick={() => {
              setGoalsInitialTf('All');
              setActiveTab('goals');
            }}
          >
            <TrendingDown size={19} />
            Goals
          </button>
        </nav>

        <div className="rail-footer">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {user.photoURL ? (
              <img src={user.photoURL} alt="" className="account-avatar" />
            ) : (
              <UserIcon size={18} />
            )}
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: '0.82rem', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {user.displayName || 'Signed in'}
              </div>
              <div className="helper-note" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {user.email}
              </div>
            </div>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleSignOut}>
            <LogOut size={14} />
            Sign out
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="main-column">
        <header className="top-header">
          <div className="top-header-inner">
            <div className="header-left">
              <button
                type="button"
                id="header-scale-btn"
                className="scale-quick-btn"
                aria-label="Record weight"
                onClick={() => setWeightModalOpen(true)}
              >
                <Scale size={18} />
              </button>

              {activeTab === 'goals' ? (
                <div className="header-title-inline">Goals</div>
              ) : (
                <div className="date-nav" role="group" aria-label="Choose date">
                  <button
                    type="button"
                    id="date-prev-btn"
                    className="date-nav-arrow"
                    aria-label="Previous day"
                    onClick={() => setSelectedDate(shiftDateStr(selectedDate, -1))}
                  >
                    <ChevronLeft size={18} />
                  </button>
                  <label className="date-picker-label" aria-label="Selected date">
                    <Calendar size={15} />
                    <span>{formatHeaderDate(selectedDate)}</span>
                    <input
                      id="date-picker-input"
                      type="date"
                      className="date-input-hidden"
                      value={selectedDate}
                      onChange={(e) => {
                        if (e.target.value) setSelectedDate(e.target.value);
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    id="date-next-btn"
                    className="date-nav-arrow"
                    aria-label="Next day"
                    onClick={() => setSelectedDate(shiftDateStr(selectedDate, 1))}
                  >
                    <ChevronRight size={18} />
                  </button>
                </div>
              )}

              {activeTab !== 'goals' && !isToday && (
                <button
                  type="button"
                  id="jump-today-btn"
                  className="today-pill"
                  onClick={() => setSelectedDate(getTodayStr())}
                >
                  Today
                </button>
              )}
            </div>

            <div className="header-right">
              <button
                type="button"
                id="header-log-food-btn"
                className="header-log-btn"
                onClick={() => openAddFood('breakfast')}
              >
                <Plus size={16} />
                Log Food
              </button>

              <div className="account-menu-wrap" ref={accountMenuRef}>
                <button
                  type="button"
                  id="account-menu-btn"
                  className="account-btn"
                  onClick={() => setAccountMenuOpen((open) => !open)}
                  aria-expanded={accountMenuOpen}
                  aria-haspopup="menu"
                  aria-label="Account menu"
                  title={`Signed in as ${user.email}`}
                >
                  <span className="account-avatar-wrap">
                    {user.photoURL ? (
                      <img src={user.photoURL} alt="" className="account-avatar" />
                    ) : (
                      <UserIcon size={17} />
                    )}
                    <span className="account-status-dot" aria-hidden="true" />
                  </span>
                  <span className="account-label">Account</span>
                </button>

                {accountMenuOpen && (
                  <div
                    id="account-menu-popover"
                    className="account-popover"
                    role="menu"
                    aria-label="Account options"
                  >
                    <div>
                      <div className="account-popover-status">Signed in</div>
                      <div className="account-popover-name">{user.displayName || 'Google Account'}</div>
                      <div className="account-popover-email">{user.email}</div>
                    </div>
                    <button
                      type="button"
                      id="account-signout-btn"
                      className="btn btn-secondary btn-sm"
                      role="menuitem"
                      onClick={async () => {
                        setAccountMenuOpen(false);
                        await handleSignOut();
                      }}
                    >
                      <LogOut size={14} />
                      Sign out
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>

        <main className="content-wrap">
          <AuthBanner />

          {dataLoading && (
            <div className="card" style={{ textAlign: 'center', color: 'var(--text-secondary)' }}>
              Syncing your logs…
            </div>
          )}

          {activeTab === 'dashboard' && (
            <DashboardView
              onOpenLog={() => setActiveTab('log')}
              onOpenGoals={() => {
                setGoalsInitialTf('All');
                setActiveTab('goals');
              }}
            />
          )}

          {activeTab === 'log' && (
            <LogView
              onOpenAddFood={openAddFood}
              onEditFoodEntry={openEditFood}
              onSaveMealFromEntries={openSaveMealFromEntries}
              onOpenExerciseModal={() => setExerciseModalOpen(true)}
              onOpenGoalsPlan={openGoalsPlan}
              onToast={showToast}
            />
          )}

          {activeTab === 'goals' && (
            <GoalsView
              initialTimeframe={goalsInitialTf}
              onOpenRecordWeight={() => setWeightModalOpen(true)}
              onToast={showToast}
            />
          )}
        </main>
      </div>

      {/* Mobile Floating Add Food Button */}
      {activeTab === 'log' && (
        <button
          type="button"
          id="fab-add-food"
          className="fab-add"
          aria-label="Add food"
          onClick={() => openAddFood('breakfast')}
        >
          <Plus size={24} />
        </button>
      )}

      {/* Mobile Bottom Navigation */}
      <nav className="bottom-nav" aria-label="Bottom navigation">
        <button
          type="button"
          id="nav-dashboard-btn"
          className={`bottom-nav-btn ${activeTab === 'dashboard' ? 'active' : ''}`}
          onClick={() => setActiveTab('dashboard')}
        >
          <LayoutGrid size={20} />
          <span>Dashboard</span>
        </button>
        <button
          type="button"
          id="nav-log-btn"
          className={`bottom-nav-btn ${activeTab === 'log' ? 'active' : ''}`}
          onClick={() => setActiveTab('log')}
        >
          <ClipboardList size={20} />
          <span>Log</span>
        </button>
        <button
          type="button"
          id="nav-goals-btn"
          className={`bottom-nav-btn ${activeTab === 'goals' ? 'active' : ''}`}
          onClick={() => {
            setGoalsInitialTf('All');
            setActiveTab('goals');
          }}
        >
          <TrendingDown size={20} />
          <span>Goals</span>
        </button>
      </nav>

      {/* Modals */}
      {foodModalOpen && (
        <AddFoodModal
          initialMeal={foodModalMeal}
          selectedDate={selectedDate}
          editingEntry={editingEntry}
          initialTab={foodModalInitialTab}
          initialSavedMealItems={initialSavedMealItems}
          foodEntries={foodEntries}
          customFoods={customFoods}
          recipes={recipes}
          savedMeals={savedMeals}
          onClose={() => {
            setFoodModalOpen(false);
            setEditingEntry(null);
            setInitialSavedMealItems(undefined);
          }}
          onLogFood={async (input) => {
            const ok = await addFoodEntry(input);
            if (ok) showToast(`Logged ${input.name}`);
            return ok;
          }}
          onLogFoodBatch={async (inputs) => {
            const ok = await addFoodEntriesBatch(inputs);
            if (ok) showToast(`Logged ${inputs.length} item${inputs.length === 1 ? '' : 's'}`);
            return ok;
          }}
          onUpdateEntry={async (id, updates) => {
            const ok = await updateFoodEntry(id, updates);
            if (ok) showToast('Entry updated');
            return ok;
          }}
          onCreateCustomFood={async (input) => {
            const id = await createCustomFood(input);
            if (id) showToast(`Saved ${input.name}`);
            return id;
          }}
          onToggleFavorite={toggleFavoriteFood}
          onCreateRecipe={async (input) => {
            const id = await createRecipe(input);
            if (id) showToast(`Saved recipe ${input.name}`);
            return id;
          }}
          onUpdateRecipe={async (id, updates) => {
            const ok = await updateRecipe(id, updates);
            if (ok) showToast('Recipe updated');
            return ok;
          }}
          onDeleteRecipe={async (id) => {
            const ok = await deleteRecipe(id);
            if (ok) showToast('Recipe removed');
            return ok;
          }}
          onToggleFavoriteRecipe={toggleFavoriteRecipe}
          onCreateSavedMeal={async (input) => {
            const id = await createSavedMeal(input);
            if (id) showToast(`Saved meal ${input.name}`);
            return id;
          }}
          onUpdateSavedMeal={async (id, updates) => {
            const ok = await updateSavedMeal(id, updates);
            if (ok) showToast('Saved meal updated');
            return ok;
          }}
          onDeleteSavedMeal={async (id) => {
            const ok = await deleteSavedMeal(id);
            if (ok) showToast('Saved meal removed');
            return ok;
          }}
          onToggleFavoriteSavedMeal={toggleFavoriteSavedMeal}
        />
      )}

      {exerciseModalOpen && (
        <LogExerciseModal
          selectedDate={selectedDate}
          currentWeightLbs={profile.currentWeightLbs}
          onClose={() => setExerciseModalOpen(false)}
          onSave={async (input) => {
            const ok = await addExerciseEntry(input);
            if (ok) showToast(`Logged ${input.name}`);
            return ok;
          }}
        />
      )}

      {weightModalOpen && (
        <RecordWeightModal
          initialDate={selectedDate}
          currentWeightLbs={
            weightEntries.length > 0
              ? weightEntries[weightEntries.length - 1].weightLbs
              : hasSavedProfile
                ? profile.currentWeightLbs
                : null
          }
          unitSystem={profile.unitSystem}
          onClose={() => setWeightModalOpen(false)}
          onSave={async (date, wLbs, note) => {
            const ok = await logWeight(date, wLbs, note);
            if (ok) showToast('Weight recorded');
            return ok;
          }}
        />
      )}

      {toastMsg && (
        <div className="toast" role="status" aria-live="polite">
          {toastMsg}
        </div>
      )}
    </div>
  );
}

export function App() {
  return (
    <AppProvider>
      <AppShell />
    </AppProvider>
  );
}
export default App;

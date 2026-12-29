import { useMemo, useState } from 'react';
import { Dumbbell, X } from 'lucide-react';
import { EXERCISE_PRESETS } from '../data/exerciseCatalog';
import type { ExerciseCategory, ExerciseIntensity, ExercisePreset } from '../types';
import { calculateExerciseCalories } from '../utils/calculations';

interface LogExerciseModalProps {
  selectedDate: string;
  currentWeightLbs: number;
  onClose: () => void;
  onSave: (input: {
    date: string;
    name: string;
    category: ExerciseCategory;
    durationMin: number;
    caloriesBurned: number;
    intensity: ExerciseIntensity;
  }) => Promise<boolean>;
}

export function LogExerciseModal({
  selectedDate,
  currentWeightLbs,
  onClose,
  onSave,
}: LogExerciseModalProps) {
  const [selectedPreset, setSelectedPreset] = useState<ExercisePreset | null>(EXERCISE_PRESETS[0]);
  const [name, setName] = useState(EXERCISE_PRESETS[0].name);
  const [category, setCategory] = useState<ExerciseCategory>(EXERCISE_PRESETS[0].category);
  const [intensity, setIntensity] = useState<ExerciseIntensity>(EXERCISE_PRESETS[0].defaultIntensity);
  const [durationMin, setDurationMin] = useState(30);
  const [manualCalories, setManualCalories] = useState<string>('');
  const [saving, setSaving] = useState(false);

  const estimatedCalories = useMemo(() => {
    if (!selectedPreset) return 150;
    const met =
      intensity === 'light'
        ? selectedPreset.metLight
        : intensity === 'moderate'
          ? selectedPreset.metModerate
          : selectedPreset.metVigorous;
    return calculateExerciseCalories(met, currentWeightLbs, Math.max(1, durationMin));
  }, [currentWeightLbs, durationMin, intensity, selectedPreset]);

  const effectiveCalories =
    manualCalories.trim() !== '' ? Math.max(0, Number(manualCalories) || 0) : estimatedCalories;

  const pickPreset = (preset: ExercisePreset) => {
    setSelectedPreset(preset);
    setName(preset.name);
    setCategory(preset.category);
    setIntensity(preset.defaultIntensity);
    setManualCalories('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || durationMin <= 0) return;
    setSaving(true);
    const ok = await onSave({
      date: selectedDate,
      name: name.trim(),
      category,
      durationMin: Math.round(durationMin),
      caloriesBurned: Math.round(effectiveCalories),
      intensity,
    });
    setSaving(false);
    if (ok) onClose();
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Log exercise">
      <div className="modal-sheet">
        <div className="modal-header">
          <h2 className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Dumbbell size={18} color="var(--accent)" />
            Log Exercise
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close dialog">
            <X size={20} />
          </button>
        </div>

        <form className="modal-body" onSubmit={handleSubmit}>
          <div className="chip-row" aria-label="Exercise presets">
            {EXERCISE_PRESETS.slice(0, 12).map((p) => (
              <button
                key={p.id}
                type="button"
                className={`chip-btn ${selectedPreset?.id === p.id ? 'active' : ''}`}
                onClick={() => pickPreset(p)}
              >
                {p.name}
              </button>
            ))}
          </div>

          <div className="field">
            <label htmlFor="ex-name" className="field-label">Activity</label>
            <input
              id="ex-name"
              required
              maxLength={100}
              className="input"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setSelectedPreset(null);
              }}
            />
          </div>

          <div className="form-grid-2">
            <div className="field">
              <label htmlFor="ex-duration" className="field-label">Duration (min)</label>
              <input
                id="ex-duration"
                type="number"
                min="1"
                max="1440"
                required
                className="input tabular"
                value={durationMin}
                onChange={(e) => setDurationMin(Math.max(1, Number(e.target.value) || 1))}
              />
            </div>
            <div className="field">
              <label htmlFor="ex-intensity" className="field-label">Intensity</label>
              <select
                id="ex-intensity"
                className="select"
                value={intensity}
                onChange={(e) => setIntensity(e.target.value as ExerciseIntensity)}
              >
                <option value="light">Light</option>
                <option value="moderate">Moderate</option>
                <option value="vigorous">Vigorous</option>
              </select>
            </div>
          </div>

          <div className="form-grid-2">
            <div className="field">
              <label htmlFor="ex-category" className="field-label">Category</label>
              <select
                id="ex-category"
                className="select"
                value={category}
                onChange={(e) => setCategory(e.target.value as ExerciseCategory)}
              >
                <option value="cardio">Cardio</option>
                <option value="strength">Strength</option>
                <option value="flexibility">Flexibility</option>
                <option value="sports">Sports</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="ex-cals" className="field-label">
                Calories Burned (est. {estimatedCalories})
              </label>
              <input
                id="ex-cals"
                type="number"
                min="0"
                max="10000"
                className="input tabular"
                value={manualCalories}
                onChange={(e) => setManualCalories(e.target.value)}
                placeholder={String(estimatedCalories)}
              />
            </div>
          </div>

          <button type="submit" id="save-exercise-btn" className="btn btn-primary" disabled={saving}>
            {saving ? 'Saving…' : `Log ${Math.round(effectiveCalories)} cals Burned`}
          </button>
        </form>
      </div>
    </div>
  );
}

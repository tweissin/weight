import { useState } from 'react';
import { Scale, X } from 'lucide-react';
import type { UnitSystem } from '../types';
import { kgToLbs, lbsToKg } from '../utils/calculations';

interface RecordWeightModalProps {
  initialDate: string;
  currentWeightLbs: number | null;
  unitSystem: UnitSystem;
  onClose: () => void;
  onSave: (date: string, weightLbs: number, note: string) => Promise<boolean>;
}

export function RecordWeightModal({
  initialDate,
  currentWeightLbs,
  unitSystem,
  onClose,
  onSave,
}: RecordWeightModalProps) {
  const [date, setDate] = useState(initialDate);
  const [weightInput, setWeightInput] = useState(
    currentWeightLbs === null
      ? ''
      : unitSystem === 'metric'
        ? lbsToKg(currentWeightLbs).toFixed(1)
        : currentWeightLbs.toFixed(1),
  );
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(weightInput);
    if (!Number.isFinite(num) || num <= 0) return;
    const weightLbs = unitSystem === 'metric' ? kgToLbs(num) : num;
    setSaving(true);
    const ok = await onSave(date, weightLbs, note);
    setSaving(false);
    if (ok) onClose();
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Record weight">
      <div className="modal-sheet" style={{ maxWidth: 420 }}>
        <div className="modal-header">
          <h2 className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Scale size={18} color="var(--accent)" />
            Record Weight
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close dialog">
            <X size={20} />
          </button>
        </div>

        <form className="modal-body" onSubmit={handleSubmit}>
          <div className="field">
            <label htmlFor="weight-date" className="field-label">Date</label>
            <input
              id="weight-date"
              type="date"
              required
              className="input tabular"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="weight-value" className="field-label">
              Weight ({unitSystem === 'metric' ? 'kg' : 'lbs'})
            </label>
            <input
              id="weight-value"
              type="number"
              step="0.1"
              min={unitSystem === 'metric' ? 23 : 50}
              max={unitSystem === 'metric' ? 450 : 1000}
              required
              autoFocus
              className="input tabular"
              style={{ fontSize: '1.25rem', fontWeight: 800 }}
              value={weightInput}
              placeholder={unitSystem === 'metric' ? 'e.g. 85.0' : 'e.g. 185.0'}
              onChange={(e) => setWeightInput(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="weight-note" className="field-label">Note (optional)</label>
            <input
              id="weight-note"
              type="text"
              maxLength={200}
              className="input"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g., Morning weigh-in"
            />
          </div>

          <button type="submit" id="save-weight-btn" className="btn btn-brown" disabled={saving}>
            {saving ? 'Saving…' : 'Save Weight'}
          </button>
        </form>
      </div>
    </div>
  );
}

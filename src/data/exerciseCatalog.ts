import type { ExercisePreset } from '../types';

export const EXERCISE_PRESETS: ExercisePreset[] = [
  { id: 'ex-walk', name: 'Brisk Walking', category: 'cardio', defaultIntensity: 'moderate', metLight: 2.8, metModerate: 3.8, metVigorous: 5.0 },
  { id: 'ex-run', name: 'Running / Jogging', category: 'cardio', defaultIntensity: 'vigorous', metLight: 6.5, metModerate: 8.3, metVigorous: 11.0 },
  { id: 'ex-cycling', name: 'Cycling (Outdoor)', category: 'cardio', defaultIntensity: 'moderate', metLight: 4.0, metModerate: 6.8, metVigorous: 10.0 },
  { id: 'ex-spin', name: 'Stationary Bike', category: 'cardio', defaultIntensity: 'moderate', metLight: 3.5, metModerate: 6.8, metVigorous: 9.5 },
  { id: 'ex-strength', name: 'Strength Training', category: 'strength', defaultIntensity: 'moderate', metLight: 3.0, metModerate: 5.0, metVigorous: 6.5 },
  { id: 'ex-hiit', name: 'HIIT / Circuit Training', category: 'cardio', defaultIntensity: 'vigorous', metLight: 5.5, metModerate: 8.0, metVigorous: 10.5 },
  { id: 'ex-swim', name: 'Swimming Laps', category: 'cardio', defaultIntensity: 'moderate', metLight: 4.8, metModerate: 7.0, metVigorous: 9.8 },
  { id: 'ex-hike', name: 'Hiking', category: 'cardio', defaultIntensity: 'moderate', metLight: 4.5, metModerate: 6.0, metVigorous: 7.8 },
  { id: 'ex-elliptical', name: 'Elliptical Machine', category: 'cardio', defaultIntensity: 'moderate', metLight: 4.0, metModerate: 5.0, metVigorous: 7.2 },
  { id: 'ex-rowing', name: 'Rowing Machine', category: 'cardio', defaultIntensity: 'moderate', metLight: 4.8, metModerate: 7.0, metVigorous: 9.5 },
  { id: 'ex-yoga', name: 'Yoga', category: 'flexibility', defaultIntensity: 'light', metLight: 2.3, metModerate: 3.0, metVigorous: 4.0 },
  { id: 'ex-pilates', name: 'Pilates', category: 'flexibility', defaultIntensity: 'moderate', metLight: 2.8, metModerate: 3.8, metVigorous: 4.8 },
  { id: 'ex-stretch', name: 'Stretching / Mobility', category: 'flexibility', defaultIntensity: 'light', metLight: 2.0, metModerate: 2.5, metVigorous: 3.0 },
  { id: 'ex-pickleball', name: 'Pickleball', category: 'sports', defaultIntensity: 'moderate', metLight: 3.8, metModerate: 5.5, metVigorous: 7.3 },
  { id: 'ex-tennis', name: 'Tennis', category: 'sports', defaultIntensity: 'vigorous', metLight: 5.0, metModerate: 7.3, metVigorous: 8.5 },
  { id: 'ex-basketball', name: 'Basketball', category: 'sports', defaultIntensity: 'vigorous', metLight: 4.5, metModerate: 6.5, metVigorous: 8.5 },
  { id: 'ex-stairs', name: 'Stair Climber', category: 'cardio', defaultIntensity: 'vigorous', metLight: 5.5, metModerate: 8.0, metVigorous: 9.8 },
  { id: 'ex-jump-rope', name: 'Jump Rope', category: 'cardio', defaultIntensity: 'vigorous', metLight: 7.0, metModerate: 9.8, metVigorous: 12.0 },
  { id: 'ex-dance', name: 'Dance Cardio', category: 'cardio', defaultIntensity: 'moderate', metLight: 3.5, metModerate: 5.5, metVigorous: 7.3 },
  { id: 'ex-yardwork', name: 'Active Yard Work / Chores', category: 'other', defaultIntensity: 'moderate', metLight: 2.8, metModerate: 4.0, metVigorous: 5.5 },
];

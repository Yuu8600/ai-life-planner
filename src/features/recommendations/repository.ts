import type { RecommendationPolicy } from './policy';
export const EFFORT_OPTIONS = [
  { value: 'light', label: '軽め' },
  { value: 'normal', label: 'ふつう' },
  { value: 'focus', label: '集中できる' },
] as const;

export type Effort = (typeof EFFORT_OPTIONS)[number]['value'];
export type AvailableMinutes = 15 | 30 | 60 | 120;
export type TargetKind = 'task' | 'step';
export type Outcome = 'completed' | 'skipped';
export type TimeMode = 'auto' | 'manual';
export type Conditions = {
  minutes: AvailableMinutes | null;
  effort: Effort;
  timeMode?: TimeMode;
  energySaverDate?: string | null;
};

export const DEFAULT_CONDITIONS: Conditions = { minutes: null, effort: 'normal' };

export function parseStoredConditions(raw: unknown): Conditions {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return DEFAULT_CONDITIONS;
  const value = raw as Record<string, unknown>;
  return {
    minutes:
      value.minutes === 30 || value.minutes === 60 || value.minutes === 120 ? value.minutes : null,
    effort: isEffort(value.effort) ? value.effort : 'normal',
    ...(value.timeMode === 'auto' ? { timeMode: 'auto' as const } : {}),
    ...(typeof value.energySaverDate === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value.energySaverDate)
      ? { energySaverDate: value.energySaverDate }
      : {}),
  };
}

export function isEnergySaverActive(conditions: Conditions, date: string): boolean {
  return conditions.energySaverDate === date;
}

export type StepInput = {
  title: string;
  minutes: number | null;
  effort: Effort | null;
  repeatable: boolean;
};

export type ActionStep = StepInput & {
  id: string;
  taskId: string;
  completed: boolean;
  createdAt: string;
};

export type RecommendationResult = {
  date: string;
  kind: TargetKind;
  targetId: string;
  taskId: string;
  goalId: string | null;
  title: string;
  outcome: Outcome;
};

export type DailyUndo = {
  kind: TargetKind;
  id: string;
  expected: Outcome | 'reopen';
};

export interface RecommendationRepository {
  listPolicies?(date: string): Promise<RecommendationPolicy[]>;
  setPolicyActive?(id: string, revision: number, active: boolean): Promise<void>;
  listSteps(taskId?: string): Promise<ActionStep[]>;
  listResults(from: string, through: string): Promise<RecommendationResult[]>;
  addStep(taskId: string, input: StepInput): Promise<ActionStep>;
  updateStep(id: string, input: StepInput): Promise<ActionStep>;
  removeStep(id: string): Promise<void>;
  undo(date: string, kind: TargetKind, id: string, expected: Outcome | 'reopen'): Promise<void>;
  undoBatch?(date: string, items: DailyUndo[]): Promise<void>;
  record(date: string, kind: TargetKind, id: string, outcome: Outcome): Promise<Outcome>;
}

export function isEffort(value: unknown): value is Effort {
  return EFFORT_OPTIONS.some((option) => option.value === value);
}

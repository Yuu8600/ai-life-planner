import type { Task } from '@/features/tasks';
import { addLocalDays } from '@/features/today';
import { taskDeadline } from './recommend';
import type { ActionStep, RecommendationResult } from './repository';

export type StalledTaskInfo = {
  task: Task;
  skipDays: number;
  lastSkippedDate: string;
};

export type BreakdownPreset = {
  id: 'open' | 'outline' | 'timer5';
  title: string;
  minutes: 5;
  effort: 'light';
};

const priorityOrder = { high: 0, medium: 1, low: 2 };

export function detectStalledTasks(input: {
  date: string;
  timezone: string;
  tasks: readonly Task[];
  steps: readonly ActionStep[];
  results: readonly RecommendationResult[];
}): StalledTaskInfo[] {
  const windowStart = addLocalDays(input.date, -6);
  const lastCompletedByTask = new Map<string, string>();
  for (const result of input.results) {
    if (
      result.outcome === 'completed' &&
      result.date <= input.date &&
      result.date > (lastCompletedByTask.get(result.taskId) ?? '')
    )
      lastCompletedByTask.set(result.taskId, result.date);
  }
  const skippedByTask = new Map<string, Set<string>>();
  for (const result of input.results) {
    if (
      result.outcome !== 'skipped' ||
      result.date < windowStart ||
      result.date > input.date ||
      result.date <= (lastCompletedByTask.get(result.taskId) ?? '')
    )
      continue;
    const days = skippedByTask.get(result.taskId) ?? new Set<string>();
    days.add(result.date);
    skippedByTask.set(result.taskId, days);
  }
  const decomposed = new Set(
    input.steps
      .filter((step) => !step.completed && step.minutes !== null && step.minutes <= 15)
      .map((step) => step.taskId),
  );
  return input.tasks
    .flatMap((task): StalledTaskInfo[] => {
      const days = skippedByTask.get(task.id);
      if (
        task.status === 'completed' ||
        task.status === 'skipped' ||
        !days ||
        days.size < 2 ||
        decomposed.has(task.id)
      )
        return [];
      return [{ task, skipDays: days.size, lastSkippedDate: [...days].sort().at(-1)! }];
    })
    .sort(
      (a, b) =>
        b.skipDays - a.skipDays ||
        (taskDeadline(a.task, input.timezone) ?? '9999-12-31').localeCompare(
          taskDeadline(b.task, input.timezone) ?? '9999-12-31',
        ) ||
        priorityOrder[a.task.priority] - priorityOrder[b.task.priority] ||
        b.lastSkippedDate.localeCompare(a.lastSkippedDate) ||
        a.task.createdAt.localeCompare(b.task.createdAt) ||
        a.task.id.localeCompare(b.task.id),
    );
}

export function buildBreakdownPresets(taskTitle: string): BreakdownPreset[] {
  // Count code points so shortening never leaves half of a surrogate pair.
  const characters = Array.from(taskTitle.trim());
  const shortTitle =
    characters.length > 20 ? characters.slice(0, 19).join('') + '…' : characters.join('');
  return [
    { id: 'open', title: `「${shortTitle}」の画面・資料を開くだけ`, minutes: 5, effort: 'light' },
    {
      id: 'outline',
      title: `「${shortTitle}」の最初の1行・箇条書きだけ書く`,
      minutes: 5,
      effort: 'light',
    },
    { id: 'timer5', title: `「${shortTitle}」を5分だけ進める`, minutes: 5, effort: 'light' },
  ];
}

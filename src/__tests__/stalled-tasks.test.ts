import type { Task } from '@/features/tasks';
import type { ActionStep, RecommendationResult } from '@/features/recommendations/repository';
import { buildBreakdownPresets, detectStalledTasks } from '@/features/recommendations/stalledTasks';

const date = '2026-12-01';
function task(id: string, changes: Partial<Task> = {}): Task {
  return {
    id,
    title: id,
    userId: 'user',
    goalId: null,
    deadline: null,
    estimatedMinutes: 60,
    createdAt: '2026-11-01',
    updatedAt: date,
    priority: 'medium',
    status: 'pending',
    ...changes,
  };
}
function result(
  taskId: string,
  day: string,
  changes: Partial<RecommendationResult> = {},
): RecommendationResult {
  return {
    taskId,
    targetId: taskId,
    kind: 'task',
    date: day,
    title: taskId,
    goalId: null,
    outcome: 'skipped',
    ...changes,
  };
}
const skips = (id: string) => [result(id, '2026-11-30'), result(id, date)];
function run(tasks: Task[], results: RecommendationResult[], steps: ActionStep[] = []) {
  return detectStalledTasks({ date, timezone: 'Asia/Tokyo', tasks, steps, results });
}

it('sorts by distinct skip days, local deadline, priority, recency, creation and id deterministically', () => {
  const tasks = [
    task('many'),
    task('overdue', { localDeadline: '2026-11-29' }),
    task('utc', { deadline: '2026-11-30T16:00:00Z' }),
    task('high', { priority: 'high' }),
    task('recent'),
    task('old'),
    task('created', { createdAt: '2026-10-01' }),
    task('z'),
  ];
  const results = tasks.flatMap((t) =>
    t.id === 'old' ? [result(t.id, '2026-11-28'), result(t.id, '2026-11-29')] : skips(t.id),
  );
  results.push(result('many', '2026-11-25'));
  const expected = ['many', 'overdue', 'utc', 'high', 'created', 'recent', 'z', 'old'];
  expect(run(tasks, results).map((item) => item.task.id)).toEqual(expected);
  expect(run([...tasks].reverse(), [...results].reverse()).map((item) => item.task.id)).toEqual(
    expected,
  );
});

it('counts task and step skips on the same date only once and excludes out-of-window and future dates', () => {
  const results = [
    result('a', date),
    result('a', date, { kind: 'step', targetId: 's' }),
    result('a', '2026-11-24'),
    result('a', '2026-12-02'),
  ];
  expect(run([task('a')], results)).toEqual([]);
  expect(run([task('a')], [...results, result('a', '2026-11-25')])[0]).toMatchObject({
    skipDays: 2,
    lastSkippedDate: date,
  });
});

it.each(['task', 'step'] as const)(
  'resets skips through the latest %s completion, including same-day skips',
  (kind) => {
    const done = result('a', date, {
      kind,
      targetId: kind === 'step' ? 's' : 'a',
      outcome: 'completed',
    });
    expect(run([task('a')], [...skips('a'), done])).toEqual([]);
    expect(run([task('a')], [...skips('a'), { ...done, date: '2026-11-30' }])).toEqual([]);
    expect(run([task('a')], [...skips('a'), { ...done, date: '2026-11-29' }])).toHaveLength(1);
    expect(run([task('a')], [...skips('a'), { ...done, date: '2026-12-02' }])).toHaveLength(1);
  },
);

it('excludes finished tasks and existing unfinished small steps, but retains overdue tasks', () => {
  const tasks = [
    task('done', { status: 'completed' }),
    task('skipped', { status: 'skipped' }),
    task('small'),
    task('finishedStep'),
    task('longStep'),
    task('unknownStep'),
    task('overdue', { localDeadline: '2026-11-01' }),
  ];
  const steps = ['small', 'finishedStep', 'longStep', 'unknownStep'].map((taskId): ActionStep => ({
    taskId,
    id: taskId + '-s',
    title: taskId,
    createdAt: date,
    repeatable: false,
    effort: 'light',
    minutes: taskId === 'longStep' ? 30 : taskId === 'unknownStep' ? null : 15,
    completed: taskId === 'finishedStep',
  }));
  expect(
    run(
      tasks,
      tasks.flatMap((t) => skips(t.id)),
      steps,
    ).map((t) => t.task.id),
  ).toEqual(['overdue', 'finishedStep', 'longStep', 'unknownStep']);
});

it('creates three short light presets and safely shortens long Unicode titles', () => {
  expect(buildBreakdownPresets('  資料  ')).toEqual([
    { id: 'open', title: '「資料」の画面・資料を開くだけ', minutes: 5, effort: 'light' },
    { id: 'outline', title: '「資料」の最初の1行・箇条書きだけ書く', minutes: 5, effort: 'light' },
    { id: 'timer5', title: '「資料」を5分だけ進める', minutes: 5, effort: 'light' },
  ]);
  for (const preset of buildBreakdownPresets('😀'.repeat(21))) {
    expect(preset.title).toContain('😀'.repeat(19) + '…');
    expect(preset.title.length).toBeLessThanOrEqual(200);
    expect(preset).toMatchObject({ minutes: 5, effort: 'light' });
  }
  expect(buildBreakdownPresets('あ'.repeat(20))[0].title).not.toContain('…');
});

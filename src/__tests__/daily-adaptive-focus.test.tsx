import { act, fireEvent, render, within } from '@testing-library/react-native';
import { Alert, Platform } from 'react-native';
import type { ComponentProps } from 'react';
import type { Task, TaskRepository } from '@/features/tasks';
import { TodayRecommendationsScreen } from '@/features/recommendations/TodayRecommendationsScreen';
import {
  QuickModeBar,
  type QuickModeBarProps,
} from '@/features/recommendations/components/QuickModeBar';
import { QuickBreakdownModal } from '@/features/recommendations/components/QuickBreakdownModal';
import { StalledTaskBanner } from '@/features/recommendations/components/StalledTaskBanner';
import { buildBreakdownPresets } from '@/features/recommendations/stalledTasks';
import {
  DEFAULT_CONDITIONS,
  type ActionStep,
  type RecommendationRepository,
  type RecommendationResult,
} from '@/features/recommendations/repository';
import { ThemeProvider, clearDarkTheme, clearLightTheme } from '@/shared/theme';
import { ChatScreen } from '@/features/ai-chat/v2/ChatScreen';
import type { ChatRepository } from '@/features/ai-chat/v2/repository';

const date = '2026-12-01';
const nativePlatform = Platform.OS;
const mockFeedback = jest.fn();
jest.mock('@/shared/feedback/SuccessFeedback', () => ({ useSuccessFeedback: () => mockFeedback }));
afterEach(() => {
  Platform.OS = nativePlatform;
  jest.restoreAllMocks();
  mockFeedback.mockClear();
});
function task(id: string, changes: Partial<Task> = {}): Task {
  return {
    id,
    title: id,
    userId: 'user',
    goalId: null,
    deadline: null,
    estimatedMinutes: 30,
    createdAt: '2026-11-01',
    updatedAt: date,
    priority: 'medium',
    status: 'pending',
    ...changes,
  };
}
function skip(id: string, day = '2026-11-30'): RecommendationResult {
  return {
    date: day,
    kind: 'task',
    taskId: id,
    targetId: id,
    title: id,
    goalId: null,
    outcome: 'skipped',
  };
}
function setup(
  tasks: Task[],
  initialResults: RecommendationResult[] = [],
  overrides: Partial<ComponentProps<typeof TodayRecommendationsScreen>> = {},
) {
  let steps: ActionStep[] = [];
  let results = initialResults;
  const taskRepository: TaskRepository = {
    list: jest.fn(async () => tasks),
    listGoalOptions: jest.fn(async () => []),
    findById: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
  };
  const repository: RecommendationRepository = {
    listSteps: jest.fn(async () => [...steps]),
    listResults: jest.fn(async () => [...results]),
    addStep: jest.fn(async (taskId, input) => {
      const saved = { ...input, id: 'new-step', taskId, createdAt: date, completed: false };
      steps = [...steps, saved];
      return saved;
    }),
    undo: jest.fn(async (_date, kind, id) => {
      results = results.filter(
        (item) => !(item.date === _date && item.kind === kind && item.targetId === id),
      );
    }),
    record: jest.fn(),
    updateStep: jest.fn(),
    removeStep: jest.fn(),
  };
  return {
    date,
    timezone: 'Asia/Tokyo',
    revision: 0,
    initialConditions: DEFAULT_CONDITIONS,
    taskRepository,
    repository,
    saveConditions: jest.fn(),
    openSettings: jest.fn(),
    openTasks: jest.fn(),
    openStep: jest.fn(),
    ...overrides,
  };
}
const autoButton = /^予定に合わせる /;
const energyButton = '今日は省エネをオンにする';
const submitLabel = 'この一歩を追加して今日に表示';
function captureDismiss(screen: Awaited<ReturnType<typeof render>>) {
  const dismiss = screen.getByTestId('quick-breakdown-modal-presentation').props
    .onDismiss as () => void;
  return async () => {
    if (Platform.OS === 'ios') await act(dismiss);
  };
}

it('applies the next calendar limit and returns to manual time without extra persisted keys', async () => {
  const props = setup([task('30分の仕事'), task('20分の仕事', { estimatedMinutes: 20 })], [], {
    calendarWindow: { minutes: 25, until: 1000 },
  });
  const screen = await render(<TodayRecommendationsScreen {...props} />);
  await fireEvent.press(screen.getByRole('button', { name: autoButton }));
  expect(screen.queryByRole('button', { name: '30分の仕事の詳細を開く' })).toBeNull();
  expect(screen.getByRole('button', { name: '20分の仕事の詳細を開く' })).toBeTruthy();
  expect(props.saveConditions).toHaveBeenLastCalledWith({
    ...DEFAULT_CONDITIONS,
    timeMode: 'auto',
  });
  expect(screen.getAllByRole('radio').every((item) => !item.props.accessibilityState.checked)).toBe(
    true,
  );
  await fireEvent.press(screen.getByRole('radio', { name: '使える時間 1時間' }));
  expect(props.saveConditions).toHaveBeenLastCalledWith({ minutes: 60, effort: 'normal' });
  expect(screen.getByRole('button', { name: '30分の仕事の詳細を開く' })).toBeTruthy();
});

it('keeps auto enabled during missing or occupied calendar data and applies later calendar updates', async () => {
  const props = setup([task('仕事')], [], { calendarPermissionMissing: true });
  const screen = await render(<TodayRecommendationsScreen {...props} />);
  await fireEvent.press(screen.getByRole('button', { name: '予定に合わせる 予定未連携' }));
  expect(screen.getByRole('button', { name: '仕事の詳細を開く' })).toBeTruthy();
  expect(screen.getByRole('radio', { name: '使える時間 指定なし' })).toBeChecked();
  await screen.rerender(
    <TodayRecommendationsScreen
      {...props}
      calendarPermissionMissing={false}
      calendarWindow={{ minutes: 10, until: 1000, occupiedNow: true }}
    />,
  );
  expect(screen.getByText('現在は予定の時間帯')).toBeTruthy();
  expect(screen.getByRole('button', { name: '仕事の詳細を開く' })).toBeTruthy();
  await screen.rerender(
    <TodayRecommendationsScreen {...props} calendarWindow={{ minutes: 10, until: 1000 }} />,
  );
  expect(screen.getByText('次の予定まで10分に収まる候補がありません。')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: '時間制限を外して表示' }));
  expect(props.saveConditions).toHaveBeenLastCalledWith(DEFAULT_CONDITIONS);
});

it('enables energy saver in one tap, preserves deadlines, limits initial choices and expires the next day', async () => {
  const props = setup([
    task('長い仕事'),
    task('今日期限', { localDeadline: date }),
    ...['a', 'b', 'c'].map((id) => task(id, { estimatedMinutes: 10 })),
  ]);
  const screen = await render(<TodayRecommendationsScreen {...props} />);
  await fireEvent.press(screen.getByRole('button', { name: energyButton }));
  expect(screen.getByText('✓ 省エネ中')).toBeTruthy();
  expect(
    screen.getByText('省エネ中：15分以内の軽め候補に絞っています（明日自動で解除）'),
  ).toBeTruthy();
  expect(screen.queryByRole('button', { name: '長い仕事の詳細を開く' })).toBeNull();
  expect(screen.getByText('省エネ中（期限優先）')).toBeTruthy();
  expect(within(screen.getByTestId('today-recommendations')).getAllByRole('checkbox')).toHaveLength(
    1,
  );
  expect(mockFeedback).toHaveBeenCalledTimes(1);
  expect(props.saveConditions).toHaveBeenLastCalledWith({
    ...DEFAULT_CONDITIONS,
    energySaverDate: date,
  });
  await screen.unmount();
  const nextDay = await render(
    <TodayRecommendationsScreen
      {...props}
      date="2026-12-02"
      initialConditions={{ ...DEFAULT_CONDITIONS, energySaverDate: date }}
    />,
  );
  expect(nextDay.queryByTestId('energy-saver-banner')).toBeNull();
  expect(nextDay.getByText('今日は省エネ')).toBeTruthy();
  expect(nextDay.getByRole('button', { name: '長い仕事の詳細を開く' })).toBeTruthy();
});

it('preserves auto and energy independently while toggling and selecting manual time', async () => {
  const props = setup([task('短い仕事', { estimatedMinutes: 5 })], [], {
    calendarWindow: { minutes: 10, until: 1000 },
  });
  const screen = await render(<TodayRecommendationsScreen {...props} />);
  await fireEvent.press(screen.getByRole('button', { name: autoButton }));
  await fireEvent.press(screen.getByRole('button', { name: energyButton }));
  expect(props.saveConditions).toHaveBeenLastCalledWith({
    ...DEFAULT_CONDITIONS,
    timeMode: 'auto',
    energySaverDate: date,
  });
  await fireEvent.press(screen.getByRole('button', { name: '今日は省エネを解除する' }));
  expect(props.saveConditions).toHaveBeenLastCalledWith({
    ...DEFAULT_CONDITIONS,
    timeMode: 'auto',
  });
  await fireEvent.press(screen.getByRole('button', { name: energyButton }));
  await fireEvent.press(screen.getByRole('button', { name: autoButton }));
  expect(props.saveConditions).toHaveBeenLastCalledWith({
    ...DEFAULT_CONDITIONS,
    energySaverDate: date,
  });
  await fireEvent.press(screen.getByRole('radio', { name: '使える時間 1時間' }));
  expect(props.saveConditions).toHaveBeenLastCalledWith({
    minutes: 60,
    effort: 'normal',
    energySaverDate: date,
  });
});

it('offers an inline five-minute breakdown and a mode reset when energy saver has no candidates', async () => {
  const props = setup([task('長い仕事')]);
  const screen = await render(<TodayRecommendationsScreen {...props} />);
  await fireEvent.press(screen.getByRole('button', { name: energyButton }));
  expect(screen.getByText('省エネ条件（15分以内・軽め）に合う候補がありません。')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: '「長い仕事」を5分の一歩に分ける' }));
  expect(screen.getByTestId('quick-breakdown-modal')).toBeTruthy();
  const dismiss = captureDismiss(screen);
  await fireEvent.press(screen.getByRole('button', { name: '閉じる' }));
  await dismiss();
  await fireEvent.press(screen.getByRole('button', { name: '省エネモードを解除する' }));
  expect(screen.getByRole('button', { name: '長い仕事の詳細を開く' })).toBeTruthy();
  expect(props.openStep).not.toHaveBeenCalled();
});

it('adds a preset, revives a skipped task immediately, and removes its stalled badge', async () => {
  const parent = task('資料を作る');
  const props = setup([parent], [skip(parent.id), skip(parent.id, date)]);
  const screen = await render(<TodayRecommendationsScreen {...props} />);
  await fireEvent.press(
    within(screen.getByTestId('stalled-task-banner')).getByRole('button', {
      name: /5分の一歩に分ける/,
    }),
  );
  const dismiss = captureDismiss(screen);
  const selected = buildBreakdownPresets(parent.title)[1];
  await fireEvent.press(screen.getByRole('button', { name: `${selected.title} 5分を選ぶ` }));
  await fireEvent.press(screen.getByRole('button', { name: submitLabel }));
  expect(props.repository.addStep).toHaveBeenCalledWith(parent.id, {
    title: selected.title,
    minutes: 5,
    effort: 'light',
    repeatable: false,
  });
  expect(props.repository.undo).toHaveBeenCalledWith(date, 'task', parent.id, 'skipped');
  expect(jest.mocked(props.repository.addStep).mock.invocationCallOrder[0]).toBeLessThan(
    jest.mocked(props.repository.undo).mock.invocationCallOrder[0],
  );
  await dismiss();
  expect(screen.getByText(`「${selected.title}」を今日の一歩に追加しました。`)).toBeTruthy();
  expect(screen.getByRole('button', { name: `${selected.title}の詳細を開く` })).toBeTruthy();
  expect(screen.queryByTestId('stalled-task-banner')).toBeNull();
  expect(screen.queryByText('あとで 2回')).toBeNull();
});

it('treats a failed undo as a saved step and resynchronizes the actual skipped result', async () => {
  const props = setup([task('仕事')], [skip('仕事'), skip('仕事', date)]);
  jest.mocked(props.repository.undo).mockRejectedValueOnce(new Error('undo failed'));
  const screen = await render(<TodayRecommendationsScreen {...props} />);
  await fireEvent.press(screen.getByRole('button', { name: '「仕事」を5分の一歩に分ける' }));
  const dismiss = captureDismiss(screen);
  await fireEvent.press(screen.getByRole('button', { name: submitLabel }));
  await dismiss();
  expect(props.repository.addStep).toHaveBeenCalledTimes(1);
  expect(screen.getByText(/を今日の一歩に追加しました。/)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'あとでにしたタスクを表示（1件）' })).toBeTruthy();
});

it('retains edited input on a failed save and blocks duplicate saves and closing while submitting', async () => {
  const props = setup([task('仕事')], [skip('仕事'), skip('仕事', '2026-11-29')]);
  jest.mocked(props.repository.addStep).mockRejectedValueOnce(new Error('保存できませんでした'));
  const screen = await render(<TodayRecommendationsScreen {...props} />);
  await fireEvent.press(screen.getByRole('button', { name: '「仕事」を5分の一歩に分ける' }));
  await fireEvent.changeText(screen.getByLabelText('最初の一歩の名前'), '編集した一歩');
  await fireEvent.press(screen.getByRole('radio', { name: '目安時間 10分' }));
  await fireEvent.press(screen.getByRole('button', { name: submitLabel }));
  expect(screen.getByLabelText('最初の一歩の名前').props.value).toBe('編集した一歩');
  expect(
    screen.getByText('タスクデータを処理できませんでした。時間をおいて再度お試しください。'),
  ).toBeTruthy();
  let finish!: (step: ActionStep) => void;
  jest.mocked(props.repository.addStep).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const submit = screen.getByRole('button', { name: submitLabel });
  await fireEvent.press(submit);
  await fireEvent.press(submit);
  expect(props.repository.addStep).toHaveBeenCalledTimes(2);
  expect(screen.getByRole('button', { name: '閉じる' })).toBeDisabled();
  await fireEvent.press(screen.getByRole('button', { name: '閉じる' }));
  expect(screen.getByTestId('quick-breakdown-modal')).toBeTruthy();
  await act(() =>
    finish({
      id: 'saved',
      taskId: '仕事',
      title: '編集した一歩',
      minutes: 10,
      effort: 'light',
      repeatable: false,
      completed: false,
      createdAt: date,
    }),
  );
});

it('dismisses one stalled suggestion at a time and resets dismissals on a date change', async () => {
  const props = setup(
    [task('a'), task('b')],
    [skip('a'), skip('a', '2026-11-29'), skip('b'), skip('b', '2026-11-29')],
  );
  const screen = await render(<TodayRecommendationsScreen {...props} />);
  expect(
    within(screen.getByTestId('stalled-task-banner')).getByText('「a」を小さく分けませんか？'),
  ).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: '今はそのままにする' }));
  expect(
    within(screen.getByTestId('stalled-task-banner')).getByText('「b」を小さく分けませんか？'),
  ).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: '先送りタスクの提案を今日は閉じる' }));
  expect(screen.queryByTestId('stalled-task-banner')).toBeNull();
  await screen.rerender(<TodayRecommendationsScreen {...props} date="2026-12-02" />);
  expect(screen.getByTestId('stalled-task-banner')).toBeTruthy();
});

it.each(['ios', 'android', 'web'] as const)(
  'waits for modal dismissal before the next modal or AI route on %s',
  async (platform) => {
    Platform.OS = platform;
    const parent = task('仕事');
    const askTaskBreakdownAI = jest.fn();
    const props = setup([parent], [skip(parent.id), skip(parent.id, '2026-11-29')], {
      askTaskBreakdownAI,
    });
    const screen = await render(<TodayRecommendationsScreen {...props} />);
    await fireEvent.press(screen.getByRole('button', { name: '仕事の詳細を開く' }));
    expect(
      within(screen.getByTestId('candidate-details')).getByText('直近7日で2日あとで'),
    ).toBeTruthy();
    const dismissCandidate = screen.getByTestId('candidate-details-presentation').props
      .onDismiss as () => void;
    await fireEvent.press(
      within(screen.getByTestId('candidate-details')).getByRole('button', {
        name: '5分の一歩に分ける',
      }),
    );
    if (platform === 'ios') {
      expect(screen.queryByTestId('quick-breakdown-modal')).toBeNull();
      await act(dismissCandidate);
    }
    expect(screen.getByTestId('quick-breakdown-modal')).toBeTruthy();
    const dismiss = captureDismiss(screen);
    await fireEvent.press(
      screen.getByRole('button', { name: 'AIに小さな行動を3〜5件考えてもらう' }),
    );
    if (platform === 'ios') {
      expect(askTaskBreakdownAI).not.toHaveBeenCalled();
      await dismiss();
    }
    expect(askTaskBreakdownAI).toHaveBeenCalledTimes(1);
    expect(askTaskBreakdownAI).toHaveBeenCalledWith(parent, 2);
    expect(props.repository.addStep).not.toHaveBeenCalled();
  },
);

it('keeps the initial preset clean, guards edited input on close, and validates the title', async () => {
  const onClose = jest.fn(),
    onSubmit = jest.fn();
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const screen = await render(
    <QuickBreakdownModal
      task={task('仕事')}
      visible
      submitting={false}
      onClose={onClose}
      onSubmit={onSubmit}
    />,
  );
  expect(screen.queryByRole('button', { name: 'AIに小さな行動を3〜5件考えてもらう' })).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: '閉じる' }));
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(alert).not.toHaveBeenCalled();
  await fireEvent.changeText(screen.getByLabelText('最初の一歩の名前'), '自分で考えた一歩');
  await fireEvent.press(screen.getByRole('button', { name: '閉じる' }));
  expect(alert).toHaveBeenCalledWith('変更を破棄しますか？', expect.any(String), expect.any(Array));
  expect(onClose).toHaveBeenCalledTimes(1);
  await fireEvent.changeText(screen.getByLabelText('最初の一歩の名前'), 'あ'.repeat(201));
  await fireEvent.press(screen.getByRole('button', { name: submitLabel }));
  expect(onSubmit).not.toHaveBeenCalled();
  expect(
    screen.getAllByText('最初の一歩の名前を1〜200文字で入力してください。').length,
  ).toBeGreaterThan(0);
  await fireEvent.changeText(screen.getByLabelText('最初の一歩の名前'), '   ');
  expect(screen.getByRole('button', { name: submitLabel })).toBeDisabled();
  await fireEvent.changeText(screen.getByLabelText('最初の一歩の名前'), '  自分の一歩  ');
  await fireEvent.press(screen.getByRole('radio', { name: '目安時間 15分' }));
  await fireEvent.press(screen.getByRole('button', { name: submitLabel }));
  expect(onSubmit).toHaveBeenCalledWith({ title: '自分の一歩', minutes: 15 });
});

const calendarStates: [Partial<QuickModeBarProps>, string][] = [
  [{ calendarPermissionMissing: true }, '予定未連携'],
  [
    { calendarPermissionMissing: true, calendarWindow: { minutes: null, until: null } },
    '未連携（アプリ内予定のみ）',
  ],
  [
    { calendarPermissionMissing: true, calendarWindow: { minutes: 25, until: 1000 } },
    '次の予定まで 25分',
  ],
  [{ calendarLoading: true }, '予定を確認中…'],
  [{}, '予定を取得できません'],
  [{ calendarWindow: { minutes: null, until: null, occupiedNow: true } }, '現在は予定の時間帯'],
  [{ calendarWindow: { minutes: null, until: null } }, 'このあとの予定はありません'],
  [{ calendarWindow: { minutes: 0, until: 1000 } }, '次の予定まで 1分未満'],
  [{ calendarWindow: { minutes: 25, until: 1000 } }, '次の予定まで 25分'],
];
it.each(calendarStates)('shows the exact calendar state for %j', async (state, expected) => {
  const screen = await render(
    <QuickModeBar
      autoCalendar
      energySaver={false}
      onToggleAutoCalendar={jest.fn()}
      onToggleEnergySaver={jest.fn()}
      {...state}
    />,
  );
  expect(
    screen.getByRole('button', { name: `予定に合わせる ${expected}` }).props.accessibilityState,
  ).toEqual({ selected: true, disabled: false });
  expect(screen.getByText(expected)).toBeTruthy();
});

it.each([clearLightTheme, clearDarkTheme])(
  'uses theme tokens and bounded long text in $name',
  async (theme) => {
    const parent = task('非常に長いタスク名'.repeat(40));
    const screen = await render(
      <ThemeProvider theme={theme}>
        <QuickModeBar
          autoCalendar
          energySaver
          disabled
          onToggleAutoCalendar={jest.fn()}
          onToggleEnergySaver={jest.fn()}
          calendarWindow={{ minutes: 25, until: 1000 }}
        />
        <StalledTaskBanner
          stalled={{ task: parent, skipDays: 3, lastSkippedDate: date }}
          onBreakdown={jest.fn()}
          onDismiss={jest.fn()}
        />
      </ThemeProvider>,
    );
    const calendar = screen.getByRole('button', { name: autoButton });
    expect(calendar).toHaveStyle({
      backgroundColor: theme.colors.primarySoft,
      borderColor: theme.colors.primaryBorder,
      flex: 1,
      minWidth: 0,
      minHeight: 56,
    });
    expect(calendar).toBeDisabled();
    expect(screen.getByRole('button', { name: '今日は省エネを解除する' })).toHaveStyle({
      backgroundColor: theme.colors.availableSoft,
      borderColor: theme.colors.availableBorder,
    });
    expect(screen.getByTestId('stalled-task-banner')).toHaveStyle({
      backgroundColor: theme.colors.warningSoft,
      borderColor: theme.colors.borderSubtle,
    });
    expect(screen.getByText(`「${parent.title}」を小さく分けませんか？`).props.numberOfLines).toBe(
      2,
    );
    expect(screen.getByText('● 予定に合わせる')).toHaveStyle({ flexShrink: 1 });
    expect(screen.getByText('● 予定に合わせる').props.numberOfLines).toBe(1);
  },
);

it.each([undefined, 1, 3])(
  'prefills a bounded breakdown prompt without sending when skip days are %s',
  async (skipDays) => {
    const repository: ChatRepository = {
      listThreads: jest.fn(async () => []),
      createThread: jest.fn(),
      open: jest.fn(),
      listOlder: jest.fn(),
      send: jest.fn(),
      usage: jest.fn(async () => ({ configured: true, remainingMicros: 500000, month: '2026-12' })),
      edit: jest.fn(),
      approve: jest.fn(),
    };
    const screen = await render(
      <ChatScreen
        repository={repository}
        reviewPlan={jest.fn()}
        focus={{ kind: 'task', id: 't', title: 'あ'.repeat(250) }}
        taskBreakdownIntent
        taskBreakdownSkipDays={skipDays}
      />,
    );
    const note = skipDays && skipDays >= 2 ? `直近7日で${skipDays}日あとでにしているため、` : '';
    expect(screen.getByPlaceholderText('メッセージを入力').props.value).toBe(
      `「${'あ'.repeat(200)}」は${note}着手のハードルが高いです。5〜15分で始められる小さな行動を3〜5件提案してください。`,
    );
    expect(repository.send).not.toHaveBeenCalled();
  },
);

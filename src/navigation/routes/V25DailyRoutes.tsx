import { useMemo, useState } from 'react';
import { useRouter } from 'expo-router';
import { Platform, Pressable, Text, View } from 'react-native';

import { useAuth } from '@/features/auth';
import {
  DayAgenda,
  nextCalendarWindow,
  type AgendaWindowInput,
  type FixedEvent,
} from '@/features/calendar';
import { CalendarDateNavigator } from '@/features/calendar/components/CalendarDateNavigator';
import { EventEditor } from '@/features/planner/v2/EventEditor';
import { TodayRecommendationsScreen } from '@/features/recommendations/TodayRecommendationsScreen';
import {
  DEFAULT_CONDITIONS,
  parseStoredConditions,
  type Conditions,
} from '@/features/recommendations/repository';
import { addLocalDays, getLocalDate, getUtcDayBounds, type LocalDate } from '@/features/today';
import { ActionButton } from '@/shared/components/ActionButton';
import { AppScreen } from '@/shared/components/AppScreen';
import { Card } from '@/shared/components/Card';
import { DeadlineCalendar } from '@/shared/components/DeadlineCalendar';
import { ModalFrame } from '@/shared/components/ModalFrame';
import { ScreenHeader } from '@/shared/components/ScreenHeader';
import { StatePanel } from '@/shared/components/StatePanel';
import { useTheme } from '@/shared/theme';
import { createExpoCalendarRepository } from '@/services/calendar/ExpoCalendarRepository';
import { createSupabaseFixedEventRepository } from '@/services/supabase/repositories/SupabaseFixedEventRepository';
import { createSupabaseRecommendationRepository } from '@/services/supabase/repositories/SupabaseRecommendationRepository';
import { createSupabaseSettingsRepository } from '@/services/supabase/repositories/SupabaseSettingsRepository';
import { createSupabaseTaskRepository } from '@/services/supabase/repositories/SupabaseTaskRepository';

import { useV25Date } from './useV25Date';

function readConditions(key: string): Conditions {
  try {
    return parseStoredConditions(JSON.parse(localStorage.getItem(key) ?? 'null'));
  } catch {
    // A fresh installation or unavailable storage can use the default selections.
  }
  return DEFAULT_CONDITIONS;
}

function DailyRoute({ mode, userId }: { mode: 'today' | 'calendar'; userId: string }) {
  const router = useRouter();
  const { colors, controls, spacing, typography } = useTheme();
  const { settings, fixed, calendar, repository, taskRepository } = useMemo(
    () => ({
      settings: createSupabaseSettingsRepository(userId),
      fixed: createSupabaseFixedEventRepository(userId),
      calendar: createExpoCalendarRepository(),
      repository: createSupabaseRecommendationRepository(userId),
      taskRepository: createSupabaseTaskRepository(userId),
    }),
    [userId],
  );
  const {
    date: today,
    timezone,
    revision,
    error,
    refresh,
    now,
    planningSettings,
  } = useV25Date(settings);
  const [schedule, setSchedule] = useState<AgendaWindowInput>();
  const openChat = (day: string) =>
    router.push({
      pathname: '/ai',
      params: {
        date: day,
        prepareCalendar: mode === 'calendar' ? '1' : undefined,
        entry: String(Date.now()),
      },
    });
  const [selected, setSelected] = useState<LocalDate>();
  const [dateDraft, setDateDraft] = useState<string>();
  const [editingEvent, setEditingEvent] = useState<FixedEvent>();
  const [editDate, setEditDate] = useState<string>();
  const key = `v25-recommendation-conditions:${userId}`;
  const [initialConditions] = useState(() =>
    mode === 'today' ? readConditions(key) : DEFAULT_CONDITIONS,
  );
  const settingsButton = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="設定"
      onPress={() => router.push('/settings')}
      style={({ pressed }) => ({
        minHeight: 38,
        paddingHorizontal: spacing.md,
        borderRadius: 999,
        backgroundColor: pressed ? colors.primarySoft : colors.surface,
        borderWidth: 1,
        borderColor: colors.borderSubtle,
        justifyContent: 'center',
        alignItems: 'center',
      })}
    >
      <Text style={{ ...typography.label, color: colors.textPrimary }}>設定</Text>
    </Pressable>
  );

  if (!today || !timezone) {
    return (
      <AppScreen
        header={<ScreenHeader title={mode === 'today' ? '今日' : '予定'} action={settingsButton} />}
      >
        <StatePanel
          testID="daily-profile-state"
          title={error ? '表示日を確認できませんでした' : '読み込み中'}
          message={error || '設定したタイムゾーンを確認しています。'}
          isLoading={!error}
          actionLabel={error ? '再試行' : undefined}
          onPressAction={error ? refresh : undefined}
        />
      </AppScreen>
    );
  }
  const date = mode === 'calendar' ? (selected ?? today) : today;
  const scheduleForDate =
    schedule?.date === date && schedule.timezone === timezone ? schedule : undefined;
  const agenda = (
    <DayAgenda
      date={date}
      timezone={timezone}
      revision={revision}
      calendar={calendar}
      fixed={fixed}
      now={mode === 'today' ? +now : undefined}
      onSchedule={mode === 'today' ? setSchedule : undefined}
      summary={mode === 'today'}
      planningSettings={mode === 'calendar' ? planningSettings : undefined}
      onEditEvent={
        mode === 'calendar'
          ? (event) => {
              setEditingEvent(event);
              setEditDate(getLocalDate(event.startAt, timezone));
            }
          : undefined
      }
      onOpenCalendar={mode === 'today' ? () => router.navigate('/calendar') : undefined}
    />
  );
  if (mode === 'today') {
    return (
      <TodayRecommendationsScreen
        timezone={timezone}
        date={date}
        revision={revision}
        repository={repository}
        taskRepository={taskRepository}
        agenda={agenda}
        calendarLoading={scheduleForDate?.loading ?? true}
        calendarPermissionMissing={scheduleForDate?.permissionMissing ?? false}
        calendarWindow={
          scheduleForDate && scheduleForDate.availability !== 'none'
            ? {
                ...nextCalendarWindow(
                  scheduleForDate.intervals,
                  +now,
                  Date.parse(getUtcDayBounds(date, timezone).endAt),
                ),
                availability: scheduleForDate.availability,
              }
            : undefined
        }
        openCalendar={() => router.navigate('/calendar')}
        openChat={() => openChat(date)}
        askTaskAI={(task) =>
          router.push({
            pathname: '/ai',
            params: {
              date,
              intent: 'edit',
              focusKind: 'task',
              focusId: task.id,
              focusTitle: task.title,
              entry: String(Date.now()),
            },
          })
        }
        askTaskBreakdownAI={(task, skipDays) =>
          router.push({
            pathname: '/ai',
            params: {
              date,
              intent: 'breakdown',
              focusKind: 'task',
              focusId: task.id,
              focusTitle: task.title,
              skipDays: skipDays ? String(skipDays) : undefined,
              entry: String(Date.now()),
            },
          })
        }
        initialConditions={initialConditions}
        saveConditions={(value) => {
          try {
            localStorage.setItem(key, JSON.stringify(value));
          } catch {
            // Keep using the selected values in this session.
          }
        }}
        openSettings={() => router.push('/settings')}
        openTasks={(filter) =>
          router.navigate({
            pathname: '/tasks',
            params: { filter, entry: String(Date.now()) },
          })
        }
        openStep={(taskId, minutes) =>
          router.push({ pathname: '/action-steps', params: { taskId, minutes: String(minutes) } })
        }
      />
    );
  }
  return (
    <AppScreen
      contentContainerStyle={{ gap: spacing.md }}
      header={<ScreenHeader title="予定" action={settingsButton} />}
    >
      <CalendarDateNavigator
        selectedDate={date}
        timeZone={timezone}
        isToday={date === today}
        onNext={() => setSelected(addLocalDays(date, 1))}
        onPrevious={() => setSelected(addLocalDays(date, -1))}
        onToday={() => setSelected(undefined)}
        onSelectDate={() => setDateDraft(date)}
      />
      {agenda}
      <View style={{ gap: spacing.sm }}>
        <ActionButton
          label="アプリ内に予定を追加"
          variant="primary"
          onPress={() => {
            setEditingEvent(undefined);
            setEditDate(date);
          }}
        />
        <Card style={{ padding: 0, overflow: 'hidden' }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="この日の予定をAIに相談"
            onPress={() => openChat(date)}
            style={({ pressed }) => ({
              minHeight: controls.buttonHeight,
              paddingHorizontal: spacing.lg,
              paddingVertical: spacing.md,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              backgroundColor: pressed ? colors.primarySoft : colors.surface,
            })}
          >
            <Text style={{ ...typography.bodyStrong, color: colors.primary }}>
              この日の予定をAIに相談
            </Text>
            <Text style={{ ...typography.sectionTitle, color: colors.textSecondary }}>›</Text>
          </Pressable>
        </Card>
      </View>
      <View style={{ alignItems: 'center', gap: spacing.xs, paddingTop: spacing.xs }}>
        <ActionButton
          label="時間割を組む"
          variant="ghost"
          onPress={() => router.push({ pathname: '/advanced-planner', params: { date } })}
        />
        <Text style={{ ...typography.caption, color: colors.textSecondary, textAlign: 'center' }}>
          作業時刻を細かく決めたいときだけ使えます
        </Text>
      </View>
      {dateDraft ? (
        Platform.OS === 'android' ? (
          <DeadlineCalendar
            label="表示する日付"
            value={dateDraft}
            onChange={(day) => {
              setSelected(day as LocalDate);
              setDateDraft(undefined);
            }}
            onDismiss={() => setDateDraft(undefined)}
          />
        ) : (
          <ModalFrame
            title="表示する日付"
            onClose={() => setDateDraft(undefined)}
            footer={
              <ActionButton
                label="この日を開く"
                onPress={() => {
                  setSelected(dateDraft as LocalDate);
                  setDateDraft(undefined);
                }}
              />
            }
          >
            <DeadlineCalendar label="表示する日付" value={dateDraft} onChange={setDateDraft} />
          </ModalFrame>
        )
      ) : null}
      {editDate ? (
        <EventEditor
          fixedOnly
          initialEvent={
            editingEvent ? { ...editingEvent, kind: 'fixed', before: 0, after: 0 } : undefined
          }
          date={editDate}
          timezone={timezone}
          close={() => setEditDate(undefined)}
          save={async (event) => {
            try {
              if (editingEvent) {
                if (!fixed.update) throw new Error('予定の編集に対応していません。');
                await fixed.update(editingEvent, event);
              } else await fixed.add(editDate, event);
              refresh();
            } catch (error) {
              throw new Error(
                error instanceof Error
                  ? error.message
                  : '予定を保存できませんでした。再試行してください。',
              );
            }
          }}
        />
      ) : null}
    </AppScreen>
  );
}

export function TodayRoute() {
  const userId = useAuth().session?.user.id;
  return userId ? <DailyRoute key={userId} mode="today" userId={userId} /> : null;
}

export function CalendarRoute() {
  const userId = useAuth().session?.user.id;
  return userId ? <DailyRoute key={userId} mode="calendar" userId={userId} /> : null;
}

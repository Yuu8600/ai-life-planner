import { Pressable, Text, View } from 'react-native';
import type { AgendaAvailability } from '@/features/calendar';
import { useTheme } from '@/shared/theme';

export type QuickModeBarProps = {
  autoCalendar: boolean;
  onToggleAutoCalendar: () => void;
  energySaver: boolean;
  onToggleEnergySaver: () => void;
  calendarLoading?: boolean;
  calendarPermissionMissing?: boolean;
  calendarWindow?: {
    minutes: number | null;
    until: number | null;
    availability?: AgendaAvailability;
    occupiedNow?: boolean;
  };
  disabled?: boolean;
};

export function QuickModeBar({
  autoCalendar,
  onToggleAutoCalendar,
  energySaver,
  onToggleEnergySaver,
  calendarLoading,
  calendarPermissionMissing,
  calendarWindow,
  disabled = false,
}: QuickModeBarProps) {
  const { colors, controls, spacing, radius, typography } = useTheme();
  const subText =
    calendarPermissionMissing && calendarWindow?.minutes == null
      ? calendarWindow === undefined
        ? '予定未連携'
        : '未連携（アプリ内予定のみ）'
      : calendarWindow === undefined
        ? calendarLoading
          ? '予定を確認中…'
          : '予定を取得できません'
        : calendarWindow.occupiedNow
          ? '現在は予定の時間帯'
          : calendarWindow.minutes === null
            ? 'このあとの予定はありません'
            : calendarWindow.minutes === 0
              ? '次の予定まで 1分未満'
              : `次の予定まで ${calendarWindow.minutes}分`;
  const autoApplied =
    autoCalendar && !calendarWindow?.occupiedNow && (calendarWindow?.minutes ?? 0) > 0;
  const modes = [
    {
      key: 'calendar',
      selected: autoCalendar,
      onPress: onToggleAutoCalendar,
      label: `予定に合わせる ${subText}`,
      title: autoCalendar ? '● 予定に合わせる' : '予定に合わせる',
      subtitle: subText,
      foreground: colors.primary,
      background: colors.primarySoft,
      border: colors.primaryBorder,
      subColor: autoApplied ? colors.primary : colors.textSecondary,
    },
    {
      key: 'energy',
      selected: energySaver,
      onPress: onToggleEnergySaver,
      label: energySaver ? '今日は省エネを解除する' : '今日は省エネをオンにする',
      title: energySaver ? '✓ 省エネ中' : '今日は省エネ',
      subtitle: energySaver ? '15分以内・軽めのみ' : '15分以内・軽めに絞る',
      foreground: colors.available,
      background: colors.availableSoft,
      border: colors.availableBorder,
      subColor: energySaver ? colors.available : colors.textSecondary,
    },
  ];
  return (
    <View testID="quick-mode-bar" style={{ flexDirection: 'row', gap: spacing.sm }}>
      {modes.map((mode) => (
        <Pressable
          key={mode.key}
          accessibilityRole="button"
          accessibilityLabel={mode.label}
          accessibilityState={{ selected: mode.selected, disabled }}
          disabled={disabled}
          onPress={mode.onPress}
          style={({ pressed }) => ({
            flex: 1,
            minWidth: 0,
            minHeight: controls.minimumTarget + spacing.md,
            paddingHorizontal: spacing.md,
            paddingVertical: spacing.sm + 2,
            borderRadius: radius.control,
            borderWidth: 1,
            justifyContent: 'center',
            gap: spacing.xs / 2,
            backgroundColor: mode.selected ? mode.background : colors.surfaceSubtle,
            borderColor: mode.selected ? mode.border : colors.borderSubtle,
            opacity: disabled ? 0.5 : pressed ? 0.78 : 1,
            transform: pressed && !disabled ? [{ scale: 0.99 }] : undefined,
          })}
        >
          <Text
            numberOfLines={1}
            style={{
              ...typography.label,
              flexShrink: 1,
              minWidth: 0,
              fontWeight: mode.selected ? '700' : '600',
              color: mode.selected ? mode.foreground : colors.textPrimary,
            }}
          >
            {mode.title}
          </Text>
          <Text
            numberOfLines={1}
            style={{ ...typography.caption, flexShrink: 1, minWidth: 0, color: mode.subColor }}
          >
            {mode.subtitle}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

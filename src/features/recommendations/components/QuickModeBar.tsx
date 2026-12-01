import { Platform, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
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
        ? 'カレンダー未連携'
        : 'アプリ内予定のみ'
      : calendarWindow === undefined
        ? calendarLoading
          ? '予定を確認中…'
          : '予定を確認できず'
        : calendarWindow.occupiedNow
          ? 'いま予定の時間中'
          : calendarWindow.minutes === null
            ? 'このあと予定なし'
            : calendarWindow.minutes === 0
              ? 'あと1分未満'
              : `次の予定まで${calendarWindow.minutes}分`;
  const autoApplied =
    autoCalendar && !calendarWindow?.occupiedNow && (calendarWindow?.minutes ?? 0) > 0;
  const calendarSubtitle = autoCalendar
    ? autoApplied && calendarWindow?.minutes != null
      ? `次の予定まで${calendarWindow.minutes}分に自動調整中`
      : `${subText}・予定が入ると自動調整`
    : subText;

  const modes = [
    {
      key: 'calendar',
      selected: autoCalendar,
      onPress: onToggleAutoCalendar,
      label: `予定に合わせる ${subText}`,
      title: '予定に合わせる',
      subtitle: calendarSubtitle,
      foreground: colors.primary,
      background: colors.primarySoft,
      track: colors.primary,
      subColor: autoApplied ? colors.primary : colors.textSecondary,
    },
    {
      key: 'energy',
      selected: energySaver,
      onPress: onToggleEnergySaver,
      label: energySaver ? '今日は省エネを解除する' : '今日は省エネをオンにする',
      title: '今日は省エネ',
      subtitle: energySaver ? '15分以内・軽めのみ（明日自動で解除）' : '15分以内・軽めだけ表示',
      foreground: colors.available,
      background: colors.availableSoft,
      track: colors.available,
      subColor: energySaver ? colors.available : colors.textSecondary,
    },
  ];

  return (
    <View
      testID="quick-mode-bar"
      style={{
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: colors.borderSubtle,
        backgroundColor: colors.surface,
        overflow: 'hidden',
      }}
    >
      {modes.map((mode, index) => (
        <Pressable
          key={mode.key}
          accessibilityRole="switch"
          accessibilityLabel={mode.label}
          accessibilityState={{ checked: mode.selected, disabled }}
          disabled={disabled}
          onPress={mode.onPress}
          style={({ pressed }) => ({
            minHeight: controls.minimumTarget + spacing.md,
            paddingHorizontal: spacing.md,
            paddingVertical: spacing.sm + 2,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: spacing.md,
            backgroundColor: mode.selected
              ? mode.background
              : pressed
                ? colors.surfaceSubtle
                : colors.surface,
            opacity: disabled ? 0.5 : 1,
            ...(index > 0
              ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.borderSubtle }
              : {}),
          })}
        >
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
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
          </View>
          <Switch
            value={mode.selected}
            disabled={disabled}
            onValueChange={mode.onPress}
            trackColor={{ false: colors.borderControl, true: mode.track }}
            thumbColor={Platform.OS === 'android' ? colors.surface : undefined}
            ios_backgroundColor={colors.surfaceSubtle}
            accessibilityElementsHidden
            importantForAccessibility="no"
          />
        </Pressable>
      ))}
    </View>
  );
}

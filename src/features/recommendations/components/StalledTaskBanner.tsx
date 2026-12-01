import { Pressable, Text, View } from 'react-native';
import { Badge } from '@/shared/components/Badge';
import { useTheme } from '@/shared/theme';
import type { StalledTaskInfo } from '../stalledTasks';

export type StalledTaskBannerProps = {
  stalled: StalledTaskInfo;
  disabled?: boolean;
  onBreakdown: () => void;
  onDismiss: () => void;
};

export function StalledTaskBanner({
  stalled,
  disabled = false,
  onBreakdown,
  onDismiss,
}: StalledTaskBannerProps) {
  const { colors, controls, radius, spacing, typography } = useTheme();
  return (
    <View
      testID="stalled-task-banner"
      style={{
        backgroundColor: colors.warningSoft,
        borderWidth: 1,
        borderColor: colors.borderSubtle,
        borderRadius: radius.md,
        padding: spacing.md,
        gap: spacing.sm,
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: spacing.sm,
        }}
      >
        <View style={{ flex: 1, minWidth: 0, gap: spacing.xs }}>
          <Badge label={`あとで ${stalled.skipDays}回`} tone="warning" />
          <Text
            numberOfLines={2}
            style={{
              ...typography.label,
              fontWeight: '700',
              color: colors.textPrimary,
              flexShrink: 1,
            }}
          >
            {`「${stalled.task.title}」を小さく分けませんか？`}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="先送りタスクの提案を今日は閉じる"
          accessibilityState={{ disabled }}
          disabled={disabled}
          onPress={onDismiss}
          hitSlop={spacing.sm}
          style={({ pressed }) => ({
            minWidth: spacing.xxl,
            minHeight: spacing.xxl,
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: radius.pill,
            backgroundColor: pressed ? colors.overlaySubtle : undefined,
          })}
        >
          <Text style={{ ...typography.label, color: colors.textSecondary }}>✕</Text>
        </Pressable>
      </View>
      <Text style={{ ...typography.caption, color: colors.textSecondary, flexShrink: 1 }}>
        {`直近7日で${stalled.skipDays}日あとでになっています。5分で始められる最初の一歩を作ると動き出しやすくなります。`}
      </Text>
      <View
        style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`「${stalled.task.title}」を5分の一歩に分ける`}
          accessibilityState={{ disabled }}
          disabled={disabled}
          onPress={onBreakdown}
          hitSlop={spacing.xs / 2}
          style={({ pressed }) => ({
            minHeight: controls.minimumTarget - spacing.xs,
            maxWidth: '100%',
            paddingHorizontal: spacing.md + 2,
            paddingVertical: spacing.sm,
            borderRadius: radius.button,
            backgroundColor: disabled
              ? colors.disabledSurface
              : pressed
                ? colors.primaryPressed
                : colors.primary,
            justifyContent: 'center',
            alignItems: 'center',
          })}
        >
          <Text
            style={{
              ...typography.label,
              fontWeight: '700',
              color: disabled ? colors.disabledText : colors.onPrimary,
              flexShrink: 1,
            }}
          >
            5分の一歩に分ける
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="今はそのままにする"
          accessibilityState={{ disabled }}
          disabled={disabled}
          onPress={onDismiss}
          hitSlop={spacing.xs / 2}
          style={({ pressed }) => ({
            minHeight: controls.minimumTarget - spacing.xs,
            maxWidth: '100%',
            paddingHorizontal: spacing.md,
            paddingVertical: spacing.sm,
            borderRadius: radius.button,
            justifyContent: 'center',
            alignItems: 'center',
            backgroundColor: pressed ? colors.overlaySubtle : undefined,
          })}
        >
          <Text style={{ ...typography.label, color: colors.textSecondary, flexShrink: 1 }}>
            今はそのまま
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

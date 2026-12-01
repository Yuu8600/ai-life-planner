import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import type { Task } from '@/features/tasks';
import { ActionButton } from '@/shared/components/ActionButton';
import { Badge } from '@/shared/components/Badge';
import { Card } from '@/shared/components/Card';
import { FormField, FormInput } from '@/shared/components/FormField';
import { ModalFrame } from '@/shared/components/ModalFrame';
import { Notice } from '@/shared/components/Notice';
import { OptionGroup } from '@/shared/components/OptionGroup';
import { useTheme } from '@/shared/theme';
import { buildBreakdownPresets } from '../stalledTasks';

export type QuickBreakdownModalProps = {
  task: Task;
  skipDays?: number;
  visible: boolean;
  submitting: boolean;
  errorMessage?: string;
  onDismiss?: () => void;
  onClose: () => void;
  onSubmit: (input: { title: string; minutes: 5 | 10 | 15 }) => void;
  onAskAI?: () => void;
};

export function QuickBreakdownModal({
  task,
  skipDays,
  visible,
  submitting,
  errorMessage,
  onDismiss,
  onClose,
  onSubmit,
  onAskAI,
}: QuickBreakdownModalProps) {
  const { colors, controls, radius, spacing, typography } = useTheme();
  const presets = useMemo(() => buildBreakdownPresets(task.title), [task.title]);
  const [stepTitle, setStepTitle] = useState(presets[0].title);
  const [stepMinutes, setStepMinutes] = useState<5 | 10 | 15>(5);
  const [validationError, setValidationError] = useState('');
  function handleSubmit() {
    if (submitting) return;
    const title = stepTitle.trim();
    if (!title || title.length > 200) {
      setValidationError('最初の一歩の名前を1〜200文字で入力してください。');
      return;
    }
    onSubmit({ title, minutes: stepMinutes });
  }
  return (
    <ModalFrame
      title="最初の一歩に分ける"
      testID="quick-breakdown-modal"
      closeLabel="閉じる"
      visible={visible}
      onDismiss={onDismiss}
      onClose={onClose}
      closeDisabled={submitting || !visible}
      dirty={stepTitle.trim() !== presets[0].title || stepMinutes !== 5}
      footer={
        <ActionButton
          label="この一歩を追加して今日に表示"
          variant="primary"
          loading={submitting}
          disabled={!stepTitle.trim() || submitting || !visible}
          onPress={handleSubmit}
        />
      }
    >
      <Card variant="tinted">
        <Text style={{ ...typography.label, color: colors.textSecondary }}>対象タスク</Text>
        <Text
          numberOfLines={2}
          style={{ ...typography.bodyStrong, color: colors.textPrimary, flexShrink: 1 }}
        >
          {task.title}
        </Text>
        {skipDays !== undefined && skipDays >= 2 ? (
          <Badge label={`直近7日で${skipDays}日あとで`} tone="warning" />
        ) : null}
      </Card>
      <View style={{ gap: spacing.sm }}>
        <Text style={{ ...typography.label, color: colors.textPrimary }}>
          ワンタップで選ぶ（5分・軽め）
        </Text>
        {presets.map((preset) => {
          const selected = stepTitle.trim() === preset.title;
          return (
            <Pressable
              key={preset.id}
              accessibilityRole="button"
              accessibilityLabel={`${preset.title} 5分を選ぶ`}
              accessibilityState={{ selected, disabled: submitting }}
              disabled={submitting || !visible}
              onPress={() => {
                setStepTitle(preset.title);
                setStepMinutes(5);
                setValidationError('');
              }}
              style={{
                minHeight: controls.buttonHeight,
                paddingHorizontal: spacing.md,
                paddingVertical: spacing.sm + 2,
                borderRadius: radius.control,
                borderWidth: 1,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: spacing.sm,
                backgroundColor: selected ? colors.primarySoft : colors.surface,
                borderColor: selected ? colors.primaryBorder : colors.borderSubtle,
              }}
            >
              <Text
                numberOfLines={2}
                style={{
                  ...typography.secondary,
                  fontWeight: selected ? '600' : '500',
                  color: selected ? colors.primary : colors.textPrimary,
                  flex: 1,
                  flexShrink: 1,
                  minWidth: 0,
                }}
              >
                {preset.title}
              </Text>
              <Badge label="5分" tone={selected ? 'accent' : 'neutral'} />
            </Pressable>
          );
        })}
      </View>
      <FormField label="最初の一歩" error={validationError || undefined}>
        <FormInput
          accessibilityLabel="最初の一歩の名前"
          maxLength={200}
          value={stepTitle}
          onChangeText={(value) => {
            setStepTitle(value);
            if (validationError) setValidationError('');
          }}
          placeholder="例：資料を開くだけ"
          editable={!submitting && visible}
          returnKeyType="done"
        />
      </FormField>
      <OptionGroup
        label="目安時間"
        options={[
          { value: '5', label: '5分' },
          { value: '10', label: '10分' },
          { value: '15', label: '15分' },
        ]}
        selectedValue={String(stepMinutes)}
        disabled={submitting || !visible}
        onChange={(value) => setStepMinutes(value === '10' ? 10 : value === '15' ? 15 : 5)}
      />
      <Text style={{ ...typography.caption, color: colors.textSecondary }}>
        負担は「軽め」で登録され、省エネ中にも表示されます。
      </Text>
      {errorMessage || validationError ? (
        <Notice tone="error" message={errorMessage || validationError} />
      ) : null}
      {onAskAI ? (
        <ActionButton
          label="AIに小さな行動を3〜5件考えてもらう"
          variant="secondary"
          disabled={submitting || !visible}
          onPress={onAskAI}
        />
      ) : null}
    </ModalFrame>
  );
}

# V2.8 実装設計定義書：日常適応フォーカス（次の予定連動・省エネモード・先送り分解）

> **本書の目的**: 本ドキュメントは、実装担当（Codex）が追加の仕様確認やデザイン推測を行うことなく、**そのままコード・UI・テストを実装完了できる**ことを目的とした完全定義書です。  
> **対象機能**:
>
> 1. **Feature A（「今の状況」1タップ切替）**: 端末カレンダーの「次の予定までの時間」への自動連動トグル ＋ 当日限定の「今日は省エネ」1タップモード
> 2. **Feature B（先送り検知 → 5分の一歩に分解）**: 直近7日間の先送り履歴を自動検知し、今日画面のまま1タップ（またはAI相談）で5〜15分の小さな行動へ分解・即表示する体験

---

## 1. 背景・コンセプト・スコープ

### 1.1 プロダクトコンセプト

「1日の完璧な時間割を作る」のではなく、**「今この瞬間の残り時間と余裕に合わせて、次に手をつける1つだけを決める」**日常アプリとしての特徴を確立する。

### 1.2 スコープ（やること）

- `src/features/recommendations` 配下の純粋関数・状態管理・UIコンポーネント拡張
- `TodayRecommendationsScreen` への状況クイックバー（予定連動・省エネ）・先送り検知バナー・軽量分解モーダル（`QuickBreakdownModal`）の統合
- `V25DailyRoutes` / `V2ChatRoute` / `ChatScreen` の軽微な配線追加（永続化拡張・先送り分解用AIプロンプト）
- 純粋関数・UIコンポーネントの Jest 自動テスト追加および既存テスト整合

### 1.3 スコープ外（やらないこと）

- **DBマイグレーションなし**: 新規テーブル・新規カラム・新規RPCは作成しない（既存の `recommendation_results`・`action_steps`・`localStorage` のみ使用）。
- **Supabase Edge Function 変更なし**: `supabase/functions/v2-chat/index.ts` は変更しない。
- **Web Demo（`DemoRoutes.tsx`）の変更なし**: 既存の V1 Web Demo 経路には触れない。
- **新規 npm パッケージ追加なし**: 既存の React Native / Expo / 共通UIコンポーネント（`src/shared/components`）とテーマトークン（`src/shared/theme`）のみ使用する。
- **V1/V2 時間割機能（`src/features/planner`）の変更なし**。

---

## 2. ファイル変更マップ

| 種別            | パス                                                              | 役割・変更概要                                                                                     |
| --------------- | ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| **変更**        | `src/features/recommendations/repository.ts`                      | `TimeMode` 型追加、`Conditions` 拡張、`parseStoredConditions` ヘルパー追加                         |
| **新規**        | `src/features/recommendations/stalledTasks.ts`                    | 先送りタスク検知の純粋関数 `detectStalledTasks` と定型プリセット生成 `buildBreakdownPresets`       |
| **変更**        | `src/features/recommendations/recommend.ts`                       | 有効時間上限（自動予定連動＋省エネ上限15分）、省エネ時の負荷絞り込み・理由タグ・`energySaver` 対応 |
| **新規**        | `src/features/recommendations/components/QuickModeBar.tsx`        | 「予定に合わせる」「今日は省エネ」の2ボタン1タップ切替バー                                         |
| **新規**        | `src/features/recommendations/components/StalledTaskBanner.tsx`   | 先送り検知ナッジバナー（最大1件表示・閉じる・分解モーダル起動）                                    |
| **新規**        | `src/features/recommendations/components/QuickBreakdownModal.tsx` | 5分の一歩をワンタップ選択／手動編集／AI相談で追加する軽量モーダル                                  |
| **変更**        | `src/features/recommendations/TodayRecommendationsScreen.tsx`     | 上記3コンポーネント統合、空状態の救済導線、候補行の先送り・省エネバッジ、候補詳細からの分解導線    |
| **変更**        | `src/navigation/routes/V25DailyRoutes.tsx`                        | `readConditions` を `parseStoredConditions` に切替、`askTaskBreakdownAI` 配線追加                  |
| **変更**        | `src/navigation/routes/V2ChatRoute.tsx`                           | `intent` パラメータの `'breakdown'` 値を `ChatScreen` へ伝播                                       |
| **変更**        | `src/features/ai-chat/v2/ChatScreen.tsx`                          | `intent === 'breakdown'` 時の先送り分解用初期プロンプト対応                                        |
| **新規**        | `src/__tests__/stalled-tasks.test.ts`                             | `detectStalledTasks` / `buildBreakdownPresets` の全エッジケース単体テスト                          |
| **新規**        | `src/__tests__/daily-adaptive-focus.test.tsx`                     | `QuickModeBar`・省エネモード・予定自動連動・先送りバナー・`QuickBreakdownModal` の結合UIテスト     |
| **変更**        | `src/__tests__/recommendations.test.ts`                           | `recommend` の省エネモード・予定自動連動テスト追加                                                 |
| **確認/微調整** | `src/__tests__/recommendation-today.test.tsx`                     | 既存アサーションが新仕様と衝突しないか検証・必要最小限のみ更新                                     |

---

## 3. システム・ドメイン設計

### 3.1 `Conditions` 型と永続化仕様（`src/features/recommendations/repository.ts`）

#### 型定義

既存の `Conditions` を後方互換を保ったまま拡張する。

```ts
export type TimeMode = 'auto' | 'manual';

export type Conditions = {
  minutes: AvailableMinutes | null;
  effort: Effort;
  /** 'auto': 次の予定までの残り時間を上限に使う / 'manual': minutes を使う。省略時は 'manual' 扱い */
  timeMode?: TimeMode;
  /** 省エネモードを有効にしたローカル日付 (YYYY-MM-DD)。当日と一致するときのみ有効。翌日に自動解除 */
  energySaverDate?: string | null;
};

export const DEFAULT_CONDITIONS: Conditions = {
  minutes: null,
  effort: 'normal',
};
```

> **重要（既存テスト後方互換）**:
>
> - `DEFAULT_CONDITIONS` は `{ minutes: null, effort: 'normal' }` のまま変更しない（既存テスト `recommendation-today.test.tsx` 等が `toHaveBeenLastCalledWith(DEFAULT_CONDITIONS)` を検証しているため）。
> - 手動時間選択（`OptionGroup`）で `timeMode` が `'manual'` かつ `energySaverDate` が未設定のときは、不要な `undefined` キーを付けず `{ minutes, effort: 'normal' }` 形式で `saveConditions` に渡すこと。`timeMode: 'auto'` や `energySaverDate` が有効なときのみ該当プロパティを含める。

#### 永続化パースヘルパー（`parseStoredConditions`）

`repository.ts` に純粋関数 `parseStoredConditions(raw: unknown): Conditions` を追加し、`V25DailyRoutes.tsx` の `readConditions` から呼ぶ。

- `raw` がオブジェクトでない場合 → `DEFAULT_CONDITIONS`
- `minutes`: `null | 30 | 60 | 120` 以外は `null`（従来の `15` も `null` 扱い、V2.7 互換維持）
- `effort`: `isEffort(raw.effort)` ならその値、それ以外は `'normal'`
- `timeMode`: `'auto'` のときのみ `timeMode: 'auto'` を付与（`'manual'` または不正値・未設定は省略）
- `energySaverDate`: `/^\d{4}-\d{2}-\d{2}$/` に一致する文字列のときのみ `energySaverDate` を付与（それ以外は省略）

#### 当日限定省エネ判定の純粋関数

`repository.ts` に以下を追加する：

```ts
export function isEnergySaverActive(conditions: Conditions, date: string): boolean {
  return conditions.energySaverDate === date;
}
```

- **日付またぎ時の自動解除**: 昨日（例 `2026-11-30`）に省エネを ON にしても、今日（`2026-12-01`）になると `isEnergySaverActive` が自動で `false` を返す。明示的なリセット処理なしで翌朝通常モードへ戻る。

---

### 3.2 有効時間上限の計算ルール（真理値表）

`recommend.ts` 内に純粋関数 `resolveTimeLimit` を定義し、`recommend()` と `TodayRecommendationsScreen` の双方から同じ結果を参照する。

```ts
export const ENERGY_SAVER_MAX_MINUTES = 15;

export type ResolvedTimeLimit = {
  /** recommend() のフィルタ上限。null は無制限 */
  effectiveMinutes: number | null;
  /** 予定連動が実際に時間上限として適用されているか */
  autoApplied: boolean;
  /** 省エネモードが有効か */
  energySaver: boolean;
};

export function resolveTimeLimit(params: {
  date: string;
  conditions: Conditions;
  calendarMinutes?: number | null;
  occupiedNow?: boolean;
}): ResolvedTimeLimit;
```

#### 真理値表（全パターン厳密定義）

| `timeMode`               | `calendarMinutes`               | `occupiedNow`         | `energySaver` (`energySaverDate === date`) | `baseMinutes`（省エネ前） | `autoApplied` | `effectiveMinutes`（最終上限）                                        |
| ------------------------ | ------------------------------- | --------------------- | ------------------------------------------ | ------------------------- | ------------- | --------------------------------------------------------------------- |
| `'auto'`                 | `M > 0`（例: 45）               | `false` / `undefined` | `false`                                    | `M`（45）                 | `true`        | `45`                                                                  |
| `'auto'`                 | `M > 0`（例: 45）               | `false` / `undefined` | `true`                                     | `M`（45）                 | `true`        | `Math.min(45, 15)` = `15`                                             |
| `'auto'`                 | `M > 0`（例: 10）               | `false` / `undefined` | `true`                                     | `M`（10）                 | `true`        | `Math.min(10, 15)` = `10`                                             |
| `'auto'`                 | `0` または `null` / `undefined` | 任意                  | `false`                                    | `null`（無制限）          | `false`       | `null`                                                                |
| `'auto'`                 | `0` または `null` / `undefined` | 任意                  | `true`                                     | `null`                    | `false`       | `15`                                                                  |
| `'auto'`                 | `M > 0`                         | `true`（現在予定中）  | `false`                                    | `null`（無制限）          | `false`       | `null`                                                                |
| `'auto'`                 | `M > 0`                         | `true`（現在予定中）  | `true`                                     | `null`                    | `false`       | `15`                                                                  |
| `'manual'` / `undefined` | 任意                            | 任意                  | `false`                                    | `conditions.minutes`      | `false`       | `conditions.minutes`                                                  |
| `'manual'` / `undefined` | 任意                            | 任意                  | `true`                                     | `conditions.minutes`      | `false`       | `conditions.minutes === null ? 15 : Math.min(conditions.minutes, 15)` |

> **設計意図**:
>
> - 現在予定中（`occupiedNow === true`）または予定なし・未連携のときに `timeMode === 'auto'` であっても、候補が0件になって画面が詰まらないよう `baseMinutes = null` に安全フォールバックする。
> - 省エネ ON 時は常に最大15分（`ENERGY_SAVER_MAX_MINUTES`）でキャップする。

---

### 3.3 `recommend.ts` の変更仕様

#### 入力 `Input` の拡張

既存の `Input` にオプショナルで `occupiedNow?: boolean` を追加する：

```ts
type Input = {
  date: string;
  timezone: string;
  tasks: readonly Task[];
  steps: readonly ActionStep[];
  results: readonly RecommendationResult[];
  conditions: Conditions;
  excluded?: ReadonlySet<string>;
  expandedToday?: boolean;
  calendarMinutes?: number | null;
  occupiedNow?: boolean; // 新規追加
  policies?: readonly RecommendationPolicy[];
};
```

#### ロジック変更点

1. **時間上限の算出**:
   - `const limit = resolveTimeLimit({ date, conditions, calendarMinutes, occupiedNow });`
   - `const requestedMinutes = limit.effectiveMinutes ?? Infinity;`
2. **省エネモード時の `ActionStep` フィルタ**:
   - 従来の `effort` フィルタ条件に加え、`limit.energySaver` が `true` の場合は **`step.effort === 'focus'` を除外** する（`step.effort === 'light' || step.effort === null` のみ通過）。
3. **省エネモード時のソート優先（`RankedCandidate`）**:
   - `RankedCandidate` に `lightBonus: boolean`（`limit.energySaver && step?.effort === 'light'`）を追加し、`compare(a, b)` で `policyWeight` の直後に `Number(b.lightBonus) - Number(a.lightBonus)` を評価する（軽めステップを優先表示）。
4. **省エネモード時の候補選出（`best` の決定）**:
   - `options` からの選出順は既存ロジックを維持：
     1. `fitsCalendar && minutes !== null && minutes <= requestedMinutes`
     2. `minutes !== null && minutes <= requestedMinutes`
     3. `minutes === null`（※ただし `limit.energySaver === true` のときは、所要時間未設定タスクが省エネ一覧を埋め尽くさないよう、**`urgent` なタスクのみ `minutes === null` を許可**し、非緊急かつ時間未設定タスクは省エネ中は除外して `tooLong` に回す）
     4. `expandedToday ? direct.find((item) => item.urgent) : undefined`（期限が今日・明日の緊急タスクは省エネ中・時間超過でも必ず救済表示する）
5. **戻り値の拡張**:
   - 既存フィールド `{ candidates, urgentCount, overdue, startWith }` に加え、`timeLimit: limit` を返す（画面側で重複計算しない）。

---

### 3.4 先送り検知とプリセット生成（新規 `src/features/recommendations/stalledTasks.ts`）

#### 型定義

```ts
import type { Task } from '@/features/tasks/repositories/TaskRepository';
import type { ActionStep, RecommendationResult } from './repository';

export type StalledTaskInfo = {
  task: Task;
  /** 直近7日間（前回完了日以降）に「あとで」されたユニークな日数（2以上） */
  skipDays: number;
  /** 直近で「あとで」されたローカル日付 (YYYY-MM-DD) */
  lastSkippedDate: string;
};

export type BreakdownPreset = {
  id: 'open' | 'outline' | 'timer5';
  title: string;
  minutes: 5;
  effort: 'light';
};
```

#### 検知ルール：`detectStalledTasks(input)`

```ts
export function detectStalledTasks(input: {
  date: string;
  timezone: string;
  tasks: readonly Task[];
  steps: readonly ActionStep[];
  results: readonly RecommendationResult[];
}): StalledTaskInfo[];
```

1. **対象期間**: `windowStart = addLocalDays(input.date, -6)` から `input.date` までの **直近7日間**（両端含む）。
2. **タスク別の「直近完了日」を算出**:
   - `results` 全体から `result.outcome === 'completed' && result.date <= input.date` のレコードを走査し、`taskId` ごとの最新完了日 `lastCompletedByTask.get(taskId)` を記録する（親タスク完了・子ステップ完了のどちらも前進とみなす）。
3. **タスク別の「先送り日数」を算出**:
   - `results` のうち以下を満たすレコードを抽出：
     - `result.outcome === 'skipped'`
     - `result.date >= windowStart && result.date <= input.date`
     - `lastCompleted` が存在する場合、`result.date > lastCompleted`（完了した日以前の先送りはカウントしない）
   - `taskId` ごとにユニークな `result.date` の `Set<string>` と最大日付 `lastSkippedDate` を集計する。
4. **フィルタ条件（すべて満たすタスクのみ残す）**:
   - `task.status !== 'completed' && task.status !== 'skipped'`
   - `skipDays >= 2`
   - **未分解チェック**: `steps` の中に `step.taskId === task.id && !step.completed && step.minutes !== null && step.minutes <= 15` を満たす小さな行動が **1件も存在しない** こと（すでに15分以内の未完了ステップがあるなら分解済みとみなす）。
   - **期限切れ単発タスクは除外しない**（期限切れで放置されているタスクこそ分解が効くため。ただしソート順で自然に扱う）。
5. **並び順（先頭1件をナッジバナーに表示する）**:
   1. `b.skipDays - a.skipDays`（先送り日数が多い順）
   2. `(aDeadline ?? '9999-12-31').localeCompare(bDeadline ?? '9999-12-31')`（期限が近い順、`taskDeadline(task, timezone)` を使用）
   3. `priorityOrder[a.task.priority] - priorityOrder[b.task.priority]`（優先度が高い順：`high=0, medium=1, low=2`）
   4. `b.lastSkippedDate.localeCompare(a.lastSkippedDate)`（より最近見送った順）
   5. `a.task.createdAt.localeCompare(b.task.createdAt) || a.task.id.localeCompare(b.task.id)`（決定論的タイブレーク）

#### 定型ファーストステップ生成：`buildBreakdownPresets(taskTitle: string)`

- `shortTitle`: `taskTitle.trim()` が 20文字を超える場合は先頭19文字 + `'…'`、20文字以下ならそのまま。
- 返却する3件（すべて `minutes: 5`, `effort: 'light'`）：
  1. `{ id: 'open', title: `「${shortTitle}」の画面・資料を開くだけ`, minutes: 5, effort: 'light' }`
  2. `{ id: 'outline', title: `「${shortTitle}」の最初の1行・箇条書きだけ書く`, minutes: 5, effort: 'light' }`
  3. `{ id: 'timer5', title: `「${shortTitle}」を5分だけ進める`, minutes: 5, effort: 'light' }`
- すべて 200文字制限未満であることが保証される。

---

### 3.5 AI分解連携（`V25DailyRoutes.tsx` / `V2ChatRoute.tsx` / `ChatScreen.tsx`）

1. **`TodayRecommendationsScreen` Props 拡張**:
   - 既存 `askTaskAI?: (task: Task) => void;` は後方互換のため維持。
   - 新規 `askTaskBreakdownAI?: (task: Task, skipDays?: number) => void;` をオプショナルで追加（未指定時は `askTaskAI` へのフォールバックは行わずボタン非表示にするか、`V25DailyRoutes.tsx` で必ず渡す）。
2. **`V25DailyRoutes.tsx`**:
   ```ts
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
   ```
3. **`V2ChatRoute.tsx`**:
   - `useLocalSearchParams` に `skipDays?: string` を追加。
   - `ChatScreen` へ `taskIntent={intent === 'edit' ? 'edit' : intent === 'breakdown' ? 'breakdown' : undefined}`（または既存 `taskEditIntent` を残しつつ `taskBreakdownSkipDays` を追加）を渡す。
   - 既存テスト互換のため `taskEditIntent?: boolean` プロパティは残し、追加で `taskBreakdownIntent?: boolean` と `taskBreakdownSkipDays?: number` を受ける形が最も安全。
4. **`ChatScreen.tsx` の初期プロンプト決定**:
   ```ts
   const [prompt, setPrompt] = useState(() => {
     if (!focus) return '';
     const safeTitle = focus.title.slice(0, 200);
     if (taskEditIntent) return `「${safeTitle}」の変更について相談したい。`;
     if (taskBreakdownIntent) {
       const countNote =
         taskBreakdownSkipDays && taskBreakdownSkipDays >= 2
           ? `直近7日で${taskBreakdownSkipDays}日あとでにしているため、`
           : '';
       return `「${safeTitle}」は${countNote}着手のハードルが高いです。5〜15分で始められる小さな行動を3〜5件提案してください。`;
     }
     return `「${safeTitle}」を進める小さな行動を3〜5件提案してください。`;
   });
   ```

---

### 3.6 `QuickBreakdownModal` 保存フローと状態整合性

ユーザーが `この一歩を追加して今日に表示` を押したときの厳密な実行順序：

1. `writeLock.current` が `true` なら即時リターン（二重送信防止）。
2. バリデーション：
   - `trimmed = stepTitle.trim()` が空または200文字超 → モーダル内 `Notice tone="error"` に `'最初の一歩の名前を1〜200文字で入力してください。'` を表示して中断。
3. `writeLock.current = true`、`submitting = true`。
4. `const saved = await repository.addStep(task.id, { title: trimmed, minutes: stepMinutes, effort: 'light', repeatable: false });`
5. **当日スキップ解除（重要）**:
   - `todayResults` に `item.kind === 'task' && item.targetId === task.id && item.outcome === 'skipped'` が存在する場合：
     ```ts
     try {
       await repository.undo(date, 'task', task.id, 'skipped');
     } catch {
       // ステップ作成は完了しているため失敗を握りつぶし、後続の snapshot 再取得で正と同期する
     }
     ```
     > これにより、今日すでに「あとで」を押したタスクをその場で分解しても、`recommend.ts` の `if (resolved.has(taskKey)) continue;` にブロックされず、追加した5分の一歩が即座に「今日」リストへ現れる。
6. `notifySuccess()` を呼ぶ。
7. ローカル `snapshot` に `saved` を即時反映（かつ該当タスクの当日 `skipped` 結果を除去）し、`loadVersion.current += 1` → `setRetry((c) => c + 1)` でサーバーと再同期。
8. モーダルを閉じ、`setFeedback({ message: \`「${saved.title}」を今日の一歩に追加しました。\`, scope: 'recommendation' })`をセット（下部`ToastBanner` に表示）。
9. 失敗時（ステップ作成自体が失敗）：
   - モーダルは閉じず、モーダル内の `Notice tone="error"` に `getTaskErrorMessage(error)` を表示。
10. `finally` で `writeLock.current = false`、`submitting = false`。

---

### 3.7 iOS モーダル連続遷移ガード

iOS UIKit では Modal が完全に閉じる前に別 Modal や画面遷移を走らせるとフリーズ・無視が起きる。既存の `TodayRecommendationsScreen.tsx` の `closeCandidate(action)` パターン（471–485行目）を **そのまま `QuickBreakdownModal` にも適用** する。

- **候補詳細モーダル → `QuickBreakdownModal` へ遷移するとき**:
  `closeCandidate(() => setBreakdownTarget({ task, skipDays }))` を使う。
- **`QuickBreakdownModal` → AI 相談画面（`/ai`）へ遷移するとき**:
  `QuickBreakdownModal` も `visible={!breakdownClosing}` + `onDismiss={finishBreakdownClose}` を持ち、iOS では `setBreakdownClosing(true)` → `onDismiss` 発火後に `askTaskBreakdownAI(task, skipDays)` を実行する（Android/Web は即時実行）。

---

## 4. 詳細 UI・デザイン設計（Codex 実装図面）

> **Codex への厳守事項（UI 品質ルール）**:
>
> 1. **生のカラーコード（`#...`, `rgba(...)`）を新規コードに一切書かないこと**。必ず `useTheme()` の `colors` トークン（`clearLightPalette` / `clearDarkPalette` 両対応）を使用すること。
> 2. **余白・角丸・文字サイズは必ず `spacing`, `radius`, `typography`, `controls` トークンを使用すること**。
> 3. **タッチ領域は最低 `44pt`（`controls.minimumTarget`）を確保すること**（小アイコンボタンは `hitSlop` を併用）。
> 4. **テキスト折り返し・長文対策**: 横並び行のテキストには必ず `flexShrink: 1`（必要に応じて `minWidth: 0`）を付け、375px 幅（iPhone SE）および `fontScale` 拡大時でもレイアウト崩れや右端はみ出しを起こさないこと。
> 5. **カードの中に `Card`（elevation付き）をネストしないこと**。カード内部のサブ領域はフラットな背景（`colors.surfaceSubtle` / `colors.warningSoft` / `colors.availableSoft`）＋ `borderWidth: 1` を使うこと。
> 6. **全インタラクティブ要素に `accessibilityRole`, `accessibilityLabel`, `accessibilityState` を設定すること**。

---

### 4.1 「今日」画面（`TodayRecommendationsScreen`）全体レイアウト

```text
+---------------------------------------------------+
| [固定ヘッダー] 2026年12月1日（火）                  |
| 今日                           [ ＋ ]  [ 設定 ]   |
+---------------------------------------------------+
| 今日の達成 2件 ›                                   |  ← 既存 ghost ボタン
+---------------------------------------------------+
| (条件付き) ● 期限を見直す（1件）                 › |  ← 既存 warning バナー
+---------------------------------------------------+
| [Card testID="today-recommendations"]             |
|  今から何する？                            3 / 6件 |  ← 既存ヘッダー行
|                                                   |
|  +----------------------+ +---------------------+ |  ← 【新規】QuickModeBar
|  | ● 予定に合わせる     | | ✓ 省エネ中          | |     (2カラム等幅 flex:1)
|  | 次の予定まで 45分    | | 15分以内・軽めのみ   | |
|  +----------------------+ +---------------------+ |
|                                                   |
|  使える時間                                        |  ← 既存 OptionGroup (4択)
|  [ 30分 | 1時間 | 2時間 | 指定なし ]               |     ※予定連動適用中は未選択表示
|                                                   |
|  (省エネON時のみ1行)                               |
|  省エネ中：15分以内の軽め候補に絞っています（明日解除）|
|                                                   |
|  (未連携時のみ) 端末カレンダー未連携   連携する ›   |  ← 既存
|                                                   |
|  +-----------------------------------------------+ |  ← 【新規】StalledTaskBanner
|  | [あとで 3回] 「英語プレゼン資料」が止まって... × | |     (最大1件・warningSoft面)
|  | 直近7日で3日見送っています。5分で始められる...   | |
|  | [ 5分の一歩に分ける ]   あとで見る             | |
|  +-----------------------------------------------+ |
|                                                   |
|  [ ] テスト範囲を確認する               [あとで]   |  ← 既存候補行
|      [目安 10分] [英語学習]                        |     (+ 先送り時 [あとで 2回])
|  -----------------------------------------------  |
|  [ ] 参考文献を開くだけ                 [あとで]   |
|      [目安 5分] [負担の目安：軽め] [卒業研究]       |
|                                                   |
|                                        もっと見る  |
|  -----------------------------------------------  |
|  あとでにしたタスクを表示（1件）                    |
+---------------------------------------------------+
| (条件付き) [Card testID="today-upcoming-deadlines"]|  ← 既存「期限が近いタスク」
|  期限が近いタスク                                  |
|  [ ] レポート提出                       [あとで]   |
|      [今日が期限] [省エネ中（期限優先）]            |
+---------------------------------------------------+
| {agenda} (直近の予定カード)                        |  ← 既存
+---------------------------------------------------+
| これまでの記録 / 推薦方針 / AIに相談               |  ← 既存リンクカード
+---------------------------------------------------+
```

---

### 4.2 コンポーネント図面①：`QuickModeBar.tsx`

配置：`src/features/recommendations/components/QuickModeBar.tsx`

#### Props 定義

```ts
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
```

#### 左ボタン（「予定に合わせる」）のサブテキスト決定テーブル（完全固定）

| 条件（上から優先評価）                            | サブテキスト（2行目）                                                                                                                 |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `calendarPermissionMissing === true`              | `アプリ内予定のみ`（ただし `calendarWindow?.minutes != null` なら下記へ進む。`calendarWindow === undefined` なら `カレンダー未連携`） |
| `calendarWindow === undefined && calendarLoading` | `予定を確認中…`                                                                                                                       |
| `calendarWindow === undefined`                    | `予定を確認できず`                                                                                                                    |
| `calendarWindow.occupiedNow === true`             | `いま予定の時間中`                                                                                                                    |
| `calendarWindow.minutes === null`                 | `このあと予定なし`                                                                                                                    |
| `calendarWindow.minutes === 0`                    | `あと1分未満`                                                                                                                         |
| `calendarWindow.minutes > 0`                      | `次の予定まで${calendarWindow.minutes}分`                                                                                             |

#### 正確なレイアウト・スタイル仕様

- **外枠コンテナ**:
  - `flexDirection: 'row'`, `gap: spacing.sm` (8)
  - `testID="quick-mode-bar"`
- **左右ボタン共通スタイル（`Pressable`）**:
  - `flex: 1`, `minWidth: 0`, `minHeight: 56`（2行が窮屈にならず、かつ 44pt 以上を余裕で満たす）
  - `paddingHorizontal: spacing.md` (12), `paddingVertical: spacing.sm + 2` (10)
  - `borderRadius: radius.control` (12)
  - `borderWidth: 1`
  - `justifyContent: 'center'`
  - `gap: 2`
  - Pressed 状態：`opacity: 0.78`, `transform: [{ scale: 0.99 }]`
  - Disabled 状態：`opacity: 0.5`
- **左ボタン（「予定に合わせる」）状態別色トークン**:
  - `autoCalendar === true`（ON）:
    - `backgroundColor: colors.primarySoft`
    - `borderColor: colors.primaryBorder`
    - 1行目：`● 予定に合わせる`（`...typography.label`, `fontWeight: '700'`, `color: colors.primary`, `numberOfLines={1}`）
    - 2行目：サブテキスト（`...typography.caption`, `color: autoApplied ? colors.primary : colors.textSecondary`, `numberOfLines={1}`）
  - `autoCalendar === false`（OFF）:
    - `backgroundColor: colors.surfaceSubtle`
    - `borderColor: colors.borderSubtle`
    - 1行目：`予定に合わせる`（`...typography.label`, `fontWeight: '600'`, `color: colors.textPrimary`, `numberOfLines={1}`）
    - 2行目：サブテキスト（`...typography.caption`, `color: colors.textSecondary`, `numberOfLines={1}`）
  - アクセシビリティ：
    - `accessibilityRole="switch"`（または `"button"` + `accessibilityState={{ selected: autoCalendar, disabled }}` — Jest テストで `getByRole('button', ...)` を使いやすく統一するため **`accessibilityRole="button"` + `accessibilityState={{ selected: autoCalendar, disabled }}`** を採用する！）
    - `accessibilityLabel={`予定に合わせる ${subText}`}`
- **右ボタン（「今日は省エネ」）状態別色トークン**:
  - `energySaver === true`（ON）:
    - `backgroundColor: colors.availableSoft`
    - `borderColor: colors.availableBorder`
    - 1行目：`✓ 省エネ中`（`...typography.label`, `fontWeight: '700'`, `color: colors.available`, `numberOfLines={1}`）
    - 2行目：`15分以内・軽めのみ`（`...typography.caption`, `color: colors.available`, `numberOfLines={1}`）
  - `energySaver === false`（OFF）:
    - `backgroundColor: colors.surfaceSubtle`
    - `borderColor: colors.borderSubtle`
    - 1行目：`今日は省エネ`（`...typography.label`, `fontWeight: '600'`, `color: colors.textPrimary`, `numberOfLines={1}`）
    - 2行目：`15分以内・軽めに絞る`（`...typography.caption`, `color: colors.textSecondary`, `numberOfLines={1}`）
  - アクセシビリティ：
    - `accessibilityRole="button"`
    - `accessibilityState={{ selected: energySaver, disabled }}`
    - `accessibilityLabel={energySaver ? '今日は省エネを解除する' : '今日は省エネをオンにする'}`

#### 省エネ ON 時の1行ステータス表示（`TodayRecommendationsScreen` 内、`OptionGroup` の直下）

- `energySaver === true` のときのみ表示：
  ```tsx
  <View
    testID="energy-saver-banner"
    style={{
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.xs + 2,
      borderRadius: radius.sm,
      backgroundColor: colors.availableSoft,
    }}
  >
    <Text style={{ ...typography.caption, color: colors.available, flexShrink: 1 }}>
      省エネ中：15分以内の軽め候補に絞っています（明日自動で解除）
    </Text>
  </View>
  ```

#### 「使える時間」`OptionGroup` と `QuickModeBar` の連動挙動

1. `QuickModeBar` の「予定に合わせる」をタップ：
   - OFF → ON：`changeConditions({ ...conditions, timeMode: 'auto' })` ＋ `notifySuccess()`
   - ON → OFF：現在の `minutes` を維持したまま `timeMode` を外す（`changeConditions({ minutes: conditions.minutes, effort: 'normal', ...(isEnergySaver ? { energySaverDate: date } : {}) })`）
2. `OptionGroup`（`30分 / 1時間 / 2時間 / 指定なし`）をタップ：
   - 自動的に `timeMode` を解除（手動モードへ）して選んだ `minutes` を保存：
     ```ts
     const nextMinutes = durations.find((n) => String(n) === value) ?? null;
     changeConditions({
       minutes: nextMinutes,
       effort: 'normal',
       ...(energySaver ? { energySaverDate: date } : {}),
     });
     ```
   - `OptionGroup` の `selectedValue`：
     `timeLimit.autoApplied ? '' : String(conditions.minutes)`
     （予定連動で残り時間上限が効いているときだけ手動4択の選択ハイライトを外し、「いまは予定に合わせている」と直感的にわかるようにする。予定がない・未連携・予定中のときは手動設定値が選択表示される。）
3. `QuickModeBar` の「今日は省エネ」をタップ：
   - OFF → ON：`changeConditions({ ...conditions, energySaverDate: date })` ＋ `notifySuccess()`
   - ON → OFF：`energySaverDate` を除いた条件を保存（`changeConditions({ minutes: conditions.minutes, effort: 'normal', ...(conditions.timeMode === 'auto' ? { timeMode: 'auto' } : {}) })`）
4. 既存のカレンダー状態テキスト（`TodayRecommendationsScreen.tsx` 890–904行目）の扱い：
   - `openChat` が渡されている通常画面では、`QuickModeBar` の左チップに残り時間が表示されるため、**重複を避ける目的で既存のプレーンテキスト1行は削除しない代わりに、`QuickModeBar` と役割分担する**：
     - `calendarPermissionMissing === true` のときの「端末カレンダー未連携 / 連携する ›」バーは **そのまま残す**（予定タブへの導線として必要）。
     - `calendarWindow?.availability === 'partial'` のときのみ短い補足 `アプリ内予定のみ確認中です` を残す。
     - それ以外の「予定表では、次の予定まで◯分。」テキストは `QuickModeBar` に完全統合されたため表示しない（画面縦幅を節約し重複感を消す）。※既存テストで当該文言を検証している箇所がある場合は、Step 6 のテスト更新一覧で確認する。

---

### 4.3 コンポーネント図面②：`StalledTaskBanner.tsx`

配置：`src/features/recommendations/components/StalledTaskBanner.tsx`

#### Props 定義

```ts
export type StalledTaskBannerProps = {
  stalled: StalledTaskInfo;
  disabled?: boolean;
  onBreakdown: () => void;
  onDismiss: () => void;
};
```

#### 正確なレイアウト・スタイル仕様

- **外枠コンテナ**（`View`, `testID="stalled-task-banner"`）：
  - `backgroundColor: colors.warningSoft`
  - `borderWidth: 1`
  - `borderColor: colors.borderSubtle`
  - `borderRadius: radius.md` (14)
  - `padding: spacing.md` (12)
  - `gap: spacing.sm` (8)
- **上段行**（`flexDirection: 'row'`, `alignItems: 'flex-start'`, `justifyContent: 'space-between'`, `gap: spacing.sm`）：
  - 左グループ（`flex: 1`, `minWidth: 0`, `gap: spacing.xs`）：
    - `<Badge label={\`あとで ${stalled.skipDays}回\`} tone="warning" />`
    - 見出しテキスト（`numberOfLines={2}`）：
      - スタイル：`...typography.label`, `fontWeight: '700'`, `color: colors.textPrimary`
      - 文言：`「${stalled.task.title}」を小さく分けませんか？`
  - 右閉じるボタン（`Pressable`）：
    - `accessibilityRole="button"`
    - `accessibilityLabel="先送りタスクの提案を今日は閉じる"`
    - `hitSlop={8}`
    - `minWidth: 32`, `minHeight: 32`, `alignItems: 'center'`, `justifyContent: 'center'`, `borderRadius: radius.pill`
    - Pressed：`backgroundColor: colors.overlaySubtle`
    - 中身：`<Text style={{ ...typography.label, color: colors.textSecondary }}>✕</Text>`
- **中段説明文**（`Text`）：
  - スタイル：`...typography.caption`, `color: colors.textSecondary`
  - 文言：`直近7日で${stalled.skipDays}日あとでになっています。5分で始められる最初の一歩を作ると動き出しやすくなります。`
- **下段アクション行**（`flexDirection: 'row'`, `flexWrap: 'wrap'`, `alignItems: 'center'`, `gap: spacing.sm`）：
  - 主ボタン（`Pressable`, `disabled={disabled}`, `onPress={onBreakdown}`）：
    - `accessibilityRole="button"`
    - `accessibilityLabel={\`「${stalled.task.title}」を5分の一歩に分ける\`}`
    - `minHeight: 40`, `paddingHorizontal: spacing.md + 2` (14), `paddingVertical: spacing.sm` (8)
    - `borderRadius: radius.button` (12)
    - `backgroundColor: disabled ? colors.disabledSurface : pressed ? colors.primaryPressed : colors.primary`
    - `justifyContent: 'center'`, `alignItems: 'center'`
    - テキスト：`5分の一歩に分ける`（`...typography.label`, `fontWeight: '700'`, `color: disabled ? colors.disabledText : colors.onPrimary`）
  - 副ボタン（`Pressable`, `disabled={disabled}`, `onPress={onDismiss}`）：
    - `accessibilityRole="button"`
    - `accessibilityLabel="今はそのままにする"`
    - `minHeight: 40`, `paddingHorizontal: spacing.md` (12), `paddingVertical: spacing.sm` (8)
    - `borderRadius: radius.button` (12)
    - Pressed：`backgroundColor: colors.overlaySubtle`
    - `justifyContent: 'center'`, `alignItems: 'center'`
    - テキスト：`今はそのまま`（`...typography.label`, `color: colors.textSecondary`）

#### 表示・非表示の制御（`TodayRecommendationsScreen`）

- `const [dismissedStalledIds, setDismissedStalledIds] = useState<string[]>([]);`（当日セッション中のみ記憶、`date` が変わったらリセット）。
- `const stalledList = useMemo(() => current ? detectStalledTasks({ date, timezone, tasks: current.tasks, steps: current.steps, results: current.results }) : [], [current, date, timezone]);`
- `const stalledMap = useMemo(() => new Map(stalledList.map((item) => [item.task.id, item])), [stalledList]);`
- `const activeStalled = stalledList.find((item) => !dismissedStalledIds.includes(item.task.id));`
- `activeStalled && !loadError` のとき、`StalledTaskBanner` を1件だけ表示する。

---

### 4.4 コンポーネント図面③：`QuickBreakdownModal.tsx`

配置：`src/features/recommendations/components/QuickBreakdownModal.tsx`

#### Props 定義

```ts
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
```

#### 正確なレイアウト・スタイル仕様

```text
+---------------------------------------------------+
| [ModalFrame title="最初の一歩に分ける"              |
|  testID="quick-breakdown-modal" closeLabel="閉じる"]|
|                                                   |
|  +-----------------------------------------------+ | ← Card variant="tinted"
|  | 対象タスク                                     | |
|  | 英語プレゼンのスライドを作成する                | |
|  | [直近7日で3日あとで]                           | | ← skipDays >= 2 のみ
|  +-----------------------------------------------+ |
|                                                   |
|  ワンタップで選ぶ（5分・軽め）                      | ← typography.label
|  +-----------------------------------------------+ |
|  | 「英語プレゼンのスライドを作成する」の... [5分] | | ← 選択中: primarySoft + primaryBorder
|  +-----------------------------------------------+ |
|  +-----------------------------------------------+ |
|  | 「英語プレゼンのスライドを作成する」の... [5分] | | ← 非選択: surface + borderSubtle
|  +-----------------------------------------------+ |
|  +-----------------------------------------------+ |
|  | 「英語プレゼンのスライドを作成する」を... [5分] | |
|  +-----------------------------------------------+ |
|                                                   |
|  最初の一歩                                        | ← FormField + FormInput
|  +-----------------------------------------------+ |
|  | 「英語プレゼンのスライドを作成する」の画面...    | |
|  +-----------------------------------------------+ |
|                                                   |
|  目安時間                                          | ← OptionGroup (3択セグメント)
|  [ 5分  |  10分  |  15分 ]                        |
|  負担は「軽め」で登録され、省エネ中にも表示されます。| ← typography.caption
|                                                   |
|  (errorMessage がある場合)                         |
|  [Notice tone="error" message={errorMessage}]     |
|                                                   |
|  (onAskAI がある場合)                              |
|  [ AIに小さな行動を3〜5件考えてもらう ] (secondary) |
|                                                   |
| ------------------------------------------------- | ← ModalFrame.footer
|  [ この一歩を追加して今日に表示 ]        (primary) |
+---------------------------------------------------+
```

#### 状態と操作の詳細

1. **初期状態**:
   - `presets = useMemo(() => buildBreakdownPresets(task.title), [task.title])`
   - `stepTitle` 初期値：`presets[0].title`（**開いた瞬間から最初のプリセットが選択済み**になっており、迷ったらそのまま下の「この一歩を追加して今日に表示」を1タップするだけで完了する！）
   - `stepMinutes` 初期値：`5`（型 `5 | 10 | 15`）
   - `validationError` 初期値：`''`
   - `dirty` 判定：`stepTitle.trim() !== presets[0].title || stepMinutes !== 5`（初期プリセットのまま何も変えずに閉じる場合は破棄確認を出さずスッと閉じる。ユーザーが文章を編集したときだけ `ModalFrame` の `dirty` ガードが効く！）
2. **プリセットボタン3件のスタイル**:
   - コンテナ：`gap: spacing.sm` (8)
   - 各 `Pressable`:
     - `accessibilityRole="button"`
     - `accessibilityState={{ selected, disabled: submitting }}`
     - `accessibilityLabel={`${preset.title} 5分を選ぶ`}`
     - `minHeight: controls.buttonHeight` (46)
     - `paddingHorizontal: spacing.md` (12), `paddingVertical: spacing.sm + 2` (10)
     - `borderRadius: radius.control` (12)
     - `borderWidth: 1`
     - `flexDirection: 'row'`, `alignItems: 'center'`, `justifyContent: 'space-between'`, `gap: spacing.sm`
     - 選択中（`stepTitle.trim() === preset.title`）:
       - `backgroundColor: colors.primarySoft`
       - `borderColor: colors.primaryBorder`
       - テキスト：`...typography.secondary`, `fontWeight: '600'`, `color: colors.primary`, `flex: 1`, `flexShrink: 1`
     - 非選択:
       - `backgroundColor: colors.surface`
       - `borderColor: colors.borderSubtle`
       - テキスト：`...typography.secondary`, `fontWeight: '500'`, `color: colors.textPrimary`, `flex: 1`, `flexShrink: 1`
     - 右端：`<Badge label="5分" tone={selected ? 'accent' : 'neutral'} />`
     - タップ時：`setStepTitle(preset.title)`, `setStepMinutes(5)`, `setValidationError('')`
3. **時間選択 `OptionGroup`**:
   - `label="目安時間"`
   - `options={[{ value: '5', label: '5分' }, { value: '10', label: '10分' }, { value: '15', label: '15分' }]}`（3択・各3文字以下なので確実に Segmented Control になる）
   - `selectedValue={String(stepMinutes)}`
   - `disabled={submitting}`
4. **入力フォーム**:
   - `FormField label="最初の一歩" error={validationError || undefined}`
   - `FormInput`（`accessibilityLabel="最初の一歩の名前"`, `maxLength={200}`, `value={stepTitle}`, `onChangeText={(v) => { setStepTitle(v); if (validationError) setValidationError(''); }}`, `placeholder="例：資料を開くだけ"`, `editable={!submitting}`, `returnKeyType="done"`）
5. **AI ボタン**（`onAskAI` が渡されている場合のみ表示）：
   - `<ActionButton label="AIに小さな行動を3〜5件考えてもらう" variant="secondary" disabled={submitting} onPress={onAskAI} />`
6. **フッター主ボタン**:
   - `<ActionButton label="この一歩を追加して今日に表示" variant="primary" loading={submitting} disabled={!stepTitle.trim() || submitting} onPress={handleSubmit} />`
   - `handleSubmit`: `stepTitle.trim()` が空または200文字超なら `validationError` を設定して中断。正常なら `onSubmit({ title: stepTitle.trim(), minutes: stepMinutes })` を呼ぶ。

---

### 4.5 既存箇所の UI 差分仕様（`TodayRecommendationsScreen.tsx`）

1. **省エネ時の初期表示件数圧縮（`initialLimit`）**:
   - 既存 441–443 行目の `initialLimit` 算出に `timeLimit.energySaver` を含める：
     ```ts
     const initialLimit =
       activePolicies.some((item) => item.policyKind === 'lighter_day') || timeLimit.energySaver
         ? Math.max(2, choices?.urgentCount ?? 0)
         : 4;
     ```
   - 省エネ中は通常候補の初期表示を最大2件に絞って認知負荷を下げつつ、今日・明日が期限の緊急候補（`urgentCount`）は落とさない。
2. **候補行（`renderChoice`）のタグ追加**:
   - `const stalledInfo = stalledMap.get(item.taskId);`
   - `const isEnergySaver = timeLimit.energySaver;`
   - `overSelectedMinutes` の判定を `timeLimit.effectiveMinutes !== null && item.minutes !== null && item.minutes > timeLimit.effectiveMinutes` に統一する。
   - タグ生成の調整：
     - `isEnergySaver && overSelectedMinutes` のとき：`{ label: '省エネ中（期限優先）', tone: 'warning' }`（従来の `'設定時間超過（期限優先）'` の代わりに表示）
     - `!isEnergySaver && overSelectedMinutes` のとき：従来通り `{ label: '設定時間超過（期限優先）', tone: 'warning' }`
     - `stalledInfo && item.kind === 'task'` のとき：`{ label: \`あとで ${stalledInfo.skipDays}回\`, tone: 'warning' }` をタグに追加。
3. **候補詳細モーダル（`selectedCandidate`）の強化**:
   - `Card variant="tinted"` 内に、もし `stalledMap.get(selectedCandidate.taskId)` があれば以下を表示：
     `<Badge label={\`直近7日で${stalled.skipDays}日あとで\`} tone="warning" />`
   - ボタン群に、対象タスクが `current?.tasks` に存在する場合 **`5分の一歩に分ける`** ボタンを追加（`variant="secondary"`、`小さな行動を見る・分ける` の直前に配置）。
     - タップ時：`closeCandidate(() => setBreakdownTarget({ task, skipDays: stalled?.skipDays }))`
4. **空状態（`!items.length && !loadError`）の改善**:
   - 見出し文言の優先順位：
     1. `!current` → `'タスクを読み込んでいます。'`
     2. `deferred.length > 0 && !isEnergySaver && !timeLimit.autoApplied` → `'いま表示するおすすめはありません。'`
     3. `isEnergySaver && current.tasks.length > 0` → `'省エネ条件（15分以内・軽め）に合う候補がありません。'`
     4. `timeLimit.autoApplied && timeLimit.effectiveMinutes !== null && current.tasks.length > 0` → `\`次の予定まで${timeLimit.effectiveMinutes}分に収まる候補がありません。\``
     5. `current.tasks.length > 0` → `'今の条件で表示できる候補がありません。'`
     6. それ以外 → `'まだタスクがありません。'`
   - 空状態アクションボタン（`current && current.tasks.length > 0` のとき）：
     - `fallback` があり、かつ対象 `Task` が見つかる場合：
       - `isEnergySaver || timeLimit.autoApplied` のときは **`「${fallback.taskTitle}」を5分の一歩に分ける`** を押し、`QuickBreakdownModal` を開く！
       - それ以外（従来の手動 `30分/1時間/2時間` で `fallback` があるとき）は既存通り `openStep(fallback.taskId, conditions.minutes)` を維持（既存テスト互換のため）。
     - `isEnergySaver` が `true` のときは、さらに `<ActionButton label="省エネモードを解除する" variant="ghost" disabled={actionDisabled} onPress={toggleEnergySaver} />` を表示。
     - `!isEnergySaver && timeLimit.autoApplied` のときは、さらに `<ActionButton label="時間制限を外して表示" variant="ghost" disabled={actionDisabled} onPress={() => changeConditions({ minutes: null, effort: 'normal' })} />` を表示。

---

### 4.6 文言マスターテーブル（表記ゆれ禁止）

| 箇所                   | 正確な文言                                                                                       |
| ---------------------- | ------------------------------------------------------------------------------------------------ |
| 予定連動ボタン（OFF）  | `予定に合わせる`                                                                                 |
| 予定連動ボタン（ON）   | `● 予定に合わせる`                                                                               |
| 省エネボタン（OFF）    | `今日は省エネ` / サブ：`15分以内・軽めに絞る`                                                    |
| 省エネボタン（ON）     | `✓ 省エネ中` / サブ：`15分以内・軽めのみ`                                                        |
| 省エネ中インライン補足 | `省エネ中：15分以内の軽め候補に絞っています（明日自動で解除）`                                   |
| 先送りバナーバッジ     | `あとで ${n}回`                                                                                  |
| 先送りバナー見出し     | `「${title}」を小さく分けませんか？`                                                             |
| 先送りバナー説明       | `直近7日で${n}日あとでになっています。5分で始められる最初の一歩を作ると動き出しやすくなります。` |
| 先送りバナー主ボタン   | `5分の一歩に分ける`                                                                              |
| 先送りバナー副ボタン   | `今はそのまま`                                                                                   |
| 分解モーダルタイトル   | `最初の一歩に分ける`                                                                             |
| 分解モーダル主ボタン   | `この一歩を追加して今日に表示`                                                                   |
| 分解モーダルAIボタン   | `AIに小さな行動を3〜5件考えてもらう`                                                             |
| 分解追加成功トースト   | `「${title}」を今日の一歩に追加しました。`                                                       |
| 省エネ期限例外バッジ   | `省エネ中（期限優先）`                                                                           |

---

## 5. エッジケースと異常系ハンドリング

| ケース                                                                        | 期待される挙動                                                                                                                                          |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| カレンダー未連携のまま「予定に合わせる」を ON にした                          | エラーにせず ON 状態を保持。上限は `null`（無制限）にフォールバックし、サブテキストに `予定未連携` と表示。連携済みになれば自動で残り時間が反映される。 |
| 現在予定の時間帯（`occupiedNow === true`）で「予定に合わせる」ON              | 上限は `null` にフォールバックし、サブテキストに `現在は予定の時間帯` と表示。候補が消えて操作不能にならない。                                          |
| 省エネモード ON のまま日付が変わった（翌日）                                  | `energySaverDate !== date` となるため自動で通常モード（OFF）に戻る。                                                                                    |
| 同じ日に「あとで」→「元に戻す」→「あとで」を2回繰り返した                     | ユニーク日付は1日なので先送り検知（`>= 2` 日）には引っかからない。                                                                                      |
| 直近7日で2日「あとで」したが、その翌日に1回でも完了（親または子ステップ）した | 完了日以前の「あとで」はリセットされるため先送り検知されない。                                                                                          |
| 先送りタスクに既に15分以内の未完了 `ActionStep` がある                        | 分解済みとみなし、先送りバナーも `あとで N回` バッジも出さない。                                                                                        |
| 今日すでに「あとで」にしたタスクを分解モーダルから5分ステップ化した           | `addStep` 成功後に `undo(date, 'task', task.id, 'skipped')` を呼び、今日のおすすめへ即復活させる。`undo` だけ失敗してもステップ追加エラーにしない。     |
| `QuickBreakdownModal` の保存中に閉じるボタン・送信ボタンを連打                | `submitting` / `writeLock` により二重送信・途中クローズを防止。                                                                                         |
| 通信失敗で `addStep` が失敗                                                   | モーダルを閉じず、入力内容を保持したままモーダル内に `Notice tone="error"` を表示。                                                                     |
| ダークモード（OS Appearance = dark）                                          | 生色ゼロ・全色 `useTheme().colors` 参照により全コントラスト基準を満たす。                                                                               |

---

## 6. 自動テスト仕様

### 6.1 新規単体テスト：`src/__tests__/stalled-tasks.test.ts`

1. 直近7日間で異なる2日以上 `skipped` された未完了タスクを検知し、`skipDays` 降順 → 期限昇順 → 優先度順で返す。
2. 同日に `task` と `step` 両方が `skipped` されても1日として数え、2日未満なら検知しない。
3. 8日以上前の `skipped`（`addLocalDays(date, -7)` 以前）はカウントしない。
4. `skipped` より後の日付（または同日）に同一 `taskId` で `completed` があれば、それ以前の `skipped` をリセットし検知しない。
5. 15分以内の未完了 `ActionStep` がすでに存在するタスクは検知対象から除外する（完了済みステップや30分ステップのみの場合は除外しない）。
6. `buildBreakdownPresets` が20文字超のタスク名を安全に省略し、すべて `minutes: 5`, `effort: 'light'`, 200文字以内で3件返す。

### 6.2 推薦ロジックテスト追加：`src/__tests__/recommendations.test.ts`

1. `timeMode: 'auto'` かつ `calendarMinutes: 25` のとき、30分タスクではなく20分の小さな行動や25分以内タスクが優先選出される。
2. `timeMode: 'auto'` かつ `occupiedNow: true` または `calendarMinutes: null` のとき、時間制限がかからず通常通り候補が返る。
3. `energySaverDate === date` のとき：
   - 15分超タスクは除外され、15分以内の `light` ステップが優先される。
   - `effort: 'focus'` のステップは除外される。
   - ただし今日・明日が期限の `urgent` タスクは15分超でも救済される。
   - 非緊急かつ所要時間未設定タスクは除外される。
4. `energySaverDate` が前日の日付のとき、省エネモードが自動解除されて通常候補が返る。
5. `parseStoredConditions` が旧形式・不正値・新形式（`timeMode`, `energySaverDate`）を安全に復元する。

### 6.3 結合UIテスト：`src/__tests__/daily-adaptive-focus.test.tsx`

1. **予定連動トグル**: `calendarWindow={{ minutes: 25, until: ... }}` で `予定に合わせる` を押すと、30分タスクが隠れ20分タスクのみ表示され、`saveConditions` に `timeMode: 'auto'` が保存される。続いて `使える時間 1時間` を押すと手動モードへ戻る。
2. **省エネモード1タップ**: `今日は省エネ` を押すと `✓ 省エネ中` とインライン補足が表示され、15分超タスクが消え、今日期限タスクには `省エネ中（期限優先）` バッジが出る。翌日日付で再マウントすると自動解除されている。
3. **省エネ0件救済**: 15分以内候補がない状態で省エネ ON にすると、空状態メッセージと `省エネモードを解除する` ボタン、および `5分の一歩に分ける` ボタンが表示され、解除で復帰する。
4. **先送り検知 → 分解フロー**: 直近7日で2日 `skipped` の履歴があるタスクで `StalledTaskBanner` が表示され、`5分の一歩に分ける` → `QuickBreakdownModal` が開く → プリセット変更またはそのまま `この一歩を追加して今日に表示` を押すと `repository.addStep` が `{ minutes: 5, effort: 'light', repeatable: false }` で呼ばれ、成功トーストが表示される。
5. **当日スキップ済みタスクの分解復活**: 当日すでに `skipped` されたタスクに対して `QuickBreakdownModal` から追加すると、`repository.addStep` の後に `repository.undo(date, 'task', taskId, 'skipped')` が呼ばれる。
6. **先送りバナー閉じる**: `今はそのまま` または `✕` を押すとバナーが消え、2件目の先送りタスクがあれば次が表示される。
7. **AI分解ボタン**: `askTaskBreakdownAI` を渡した状態で `AIに小さな行動を3〜5件考えてもらう` を押すと、正しい `task` と `skipDays` でコールバックが呼ばれる。

### 6.4 既存テストの互換性確認

- `src/__tests__/recommendation-today.test.tsx` と `src/__tests__/ux-reference-remaining-gaps.test.tsx` を含む全 Jest テストを実行し、パスすることを確認する。
- `QuickModeBar` のサブテキストで `このあとの予定はありません` を維持しているため、`ux-reference-remaining-gaps.test.tsx` の既存アサーションもそのまま維持できる。万が一、既存テストが統合前のカレンダー1行テキスト（`予定表では、...`）を直接検証している箇所があれば、新しい `QuickModeBar` の表示に合わせて最小限に更新し、理由をコミットメッセージに明記する。

---

## 7. Codex 実装手順・完了チェックリスト

Codex は以下の順序で実装・検証を行うこと：

1. `src/features/recommendations/repository.ts` の型拡張・`parseStoredConditions`・`isEnergySaverActive` を実装。
2. `src/features/recommendations/stalledTasks.ts` を新規作成し、`src/__tests__/stalled-tasks.test.ts` を書いて Jest 通過を確認。
3. `src/features/recommendations/recommend.ts` に `resolveTimeLimit` と省エネ・予定連動ロジックを追加し、`src/__tests__/recommendations.test.ts` で検証。
4. UIコンポーネント 3 点（`QuickModeBar.tsx`, `StalledTaskBanner.tsx`, `QuickBreakdownModal.tsx`）を **4章のトークン・数値・文言・アクセシビリティ仕様どおりに** 実装（生色コード禁止を自己点検）。
5. `src/features/recommendations/TodayRecommendationsScreen.tsx` とルート配線（`V25DailyRoutes.tsx`, `V2ChatRoute.tsx`, `ChatScreen.tsx`）を統合。
6. `src/__tests__/daily-adaptive-focus.test.tsx` を作成し、以下すべての品質ゲートがパスすることを確認：
   - `npm run typecheck`
   - `npm run lint`
   - `npm run format:check`
   - `npm run test:ci`
   - `git diff --check`
7. 変更差分のセルフレビュー：
   - 新規コード内にハードコードされた色（`#` / `rgb`）が残っていないか
   - `src/app` や他 feature 内部への越境 import がないか
   - iOS モーダル連続遷移（`onDismiss` 待機）が守られているか
   - DBマイグレーションや Web Demo へ不要な変更が混入していないか

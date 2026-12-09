import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ref, Ref } from 'vue';
import { useRealtimeSync } from '../src/composables/useRealtimeSync';

// Mock useQuizFlow（useRealtimeSync 依賴此模組）
const useQuizFlowMock = vi.hoisted(() => vi.fn());
vi.mock('../src/composables/useQuizFlow', () => ({
  useQuizFlow: useQuizFlowMock,
}));

// Mock CloudDatabase（含新增的 fetchQuestionById）
const cloudDatabaseMock = vi.hoisted(() => ({
  fetchQuestions: vi.fn(),
  fetchQuestionById: vi.fn(),
}));
vi.mock('../src/services/CloudDatabase', () => ({
  CloudDatabase: cloudDatabaseMock,
}));

// Mock useClassroomSync 的 currentTeacherId
// 因為 vi.mock factory 是 hoisted 的，mutable mock 必須用 vi.hoisted 建立
const currentTeacherIdRef = vi.hoisted(() => ({ value: 'teacher-123' }));
vi.mock('../src/composables/useClassroomSync', () => ({
  useClassroomSync: vi.fn(() => ({})),
  currentTeacherId: currentTeacherIdRef,
}));

describe('useRealtimeSync', () => {
  let quizFlow: any;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();

    quizFlow = {
      isClassMode: ref(false),
      targetCount: ref(0),
      currentQuestion: ref({ id: 'q1' }),
      currentIndex: ref(0),
      questionBank: ref([
        { id: 'q1', type: 'standard', text: 'old data', unit: 'Unit A' },
        { id: 'q2', type: 'standard', text: 'other', unit: 'Unit B' },
        { id: 'q3', type: 'standard', text: 'unit A question', unit: 'Unit A' },
        { id: 'q4', type: 'standard', text: 'unit B question', unit: 'Unit B' },
      ]),
      filteredQuestions: ref([
        { id: 'q1', type: 'standard', text: 'old data', unit: 'Unit A' },
        { id: 'q3', type: 'standard', text: 'unit A question', unit: 'Unit A' },
      ]),
      checkAndSetInitialStage: vi.fn(),
      trackAnswering: vi.fn(),
      presenceCompletedCount: ref(0),
      startTimer: vi.fn(),
      clearTimer: vi.fn(),
      changeUnit: vi.fn(),
      fixAntecedentNumbers: vi.fn(),
    };

    useQuizFlowMock.mockReturnValue(quizFlow);
    cloudDatabaseMock.fetchQuestions.mockResolvedValue(null);
    cloudDatabaseMock.fetchQuestionById.mockResolvedValue(null);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('PRESENCE_ERROR 不設定常駐同步警示', async () => {
    const realtimeNotice = ref('');
    const { handleRealtimeEvent } = useRealtimeSync(quizFlow, realtimeNotice as Ref<string>);

    await handleRealtimeEvent('PRESENCE_ERROR', { message: 'Presence 更新失敗：timed out' });

    expect(realtimeNotice.value).toBe('');
  });

  it('SYNC_ERROR 顯示暫態警示，成功 SYNC_STATE 可立即清除', async () => {
    const realtimeNotice = ref('');
    const { handleRealtimeEvent } = useRealtimeSync(quizFlow, realtimeNotice as Ref<string>);

    await handleRealtimeEvent('SYNC_ERROR', { message: 'temporary failure' });
    expect(realtimeNotice.value).toBe('班級同步暫時無法使用；本機作答仍可繼續。');

    await handleRealtimeEvent('SYNC_STATE', {
      timerEndTime: null,
      isClassMode: false,
      targetCount: 10,
    });

    expect(realtimeNotice.value).toBe('');
  });

  it('SYNC_ERROR 暫態警示會在期限後自動清除，且舊 timer 不清掉新警示', async () => {
    vi.setSystemTime(new Date('2026-12-09T00:00:00Z'));
    const realtimeNotice = ref('');
    const { handleRealtimeEvent } = useRealtimeSync(quizFlow, realtimeNotice as Ref<string>);

    await handleRealtimeEvent('SYNC_ERROR', { message: 'first' });
    await vi.advanceTimersByTimeAsync(3000);
    await handleRealtimeEvent('SYNC_ERROR', { message: 'second' });
    await vi.advanceTimersByTimeAsync(3000);

    expect(realtimeNotice.value).toBe('班級同步暫時無法使用；本機作答仍可繼續。');

    await vi.advanceTimersByTimeAsync(3000);
    expect(realtimeNotice.value).toBe('');
  });

  it('拉題失敗的暫態提示在後續成功拉題後清除', async () => {
    cloudDatabaseMock.fetchQuestionById.mockResolvedValueOnce(null);
    const realtimeNotice = ref('');
    const { handleRealtimeEvent } = useRealtimeSync(quizFlow, realtimeNotice as Ref<string>);

    await handleRealtimeEvent('SYNC_STATE', {
      id: 'q1',
      timerEndTime: null,
      isClassMode: false,
      targetCount: 10,
    });
    expect(realtimeNotice.value).toBe('連線不穩，暫時無法更新題目，請重新整理頁面。');

    cloudDatabaseMock.fetchQuestionById.mockResolvedValueOnce({ id: 'q1', type: 'standard', text: 'recovered', unit: 'Unit A' });
    await handleRealtimeEvent('SYNC_STATE', {
      id: 'q1',
      timerEndTime: null,
      isClassMode: false,
      targetCount: 10,
    });

    expect(realtimeNotice.value).toBe('');
  });

  it('activeUnit 為空字串時正規化為 all', async () => {
    const realtimeNotice = ref('');
    const { handleRealtimeEvent, lockedUnit } = useRealtimeSync(quizFlow, realtimeNotice as Ref<string>);

    await handleRealtimeEvent('SYNC_STATE', {
      activeUnit: '',
      timerEndTime: null,
      isClassMode: false,
      targetCount: 10,
    });

    expect(lockedUnit.value).toBe('all');
  });

  it('相同 ID 重推：只拉取單題（fetchQuestionById），不重新拉整個題庫', async () => {
    cloudDatabaseMock.fetchQuestionById.mockResolvedValue({ id: 'q1', type: 'standard', text: 'updated data' });

    const realtimeNotice = ref('');
    const { handleRealtimeEvent } = useRealtimeSync(quizFlow, realtimeNotice as Ref<string>);

    await handleRealtimeEvent('SYNC_STATE', {
      id: 'q1',
      timerEndTime: null,
      isClassMode: false,
      targetCount: 10,
    });

    expect(cloudDatabaseMock.fetchQuestionById).toHaveBeenCalledWith('q1', 'teacher-123');
    expect(cloudDatabaseMock.fetchQuestions).not.toHaveBeenCalled();
    expect(quizFlow.questionBank.value[0].text).toBe('updated data');
  });

  it('相同 ID 重推：保留學生作答進度（不重置 stage）', async () => {
    cloudDatabaseMock.fetchQuestionById.mockResolvedValue({ id: 'q1', type: 'standard', text: 'updated data' });

    const realtimeNotice = ref('');
    const { handleRealtimeEvent } = useRealtimeSync(quizFlow, realtimeNotice as Ref<string>);

    await handleRealtimeEvent('SYNC_STATE', {
      id: 'q1',
      timerEndTime: null,
      isClassMode: false,
      targetCount: 10,
    });

    expect(quizFlow.checkAndSetInitialStage).not.toHaveBeenCalled();
    expect(quizFlow.trackAnswering).not.toHaveBeenCalled();
    expect(quizFlow.currentIndex.value).toBe(0);
  });

  it('相同 ID 重推但單題拉取失敗：顯示溫和提示，保留舊資料', async () => {
    cloudDatabaseMock.fetchQuestionById.mockResolvedValue(null);

    const realtimeNotice = ref('');
    const { handleRealtimeEvent } = useRealtimeSync(quizFlow, realtimeNotice as Ref<string>);

    await handleRealtimeEvent('SYNC_STATE', {
      id: 'q1',
      timerEndTime: null,
      isClassMode: false,
      targetCount: 10,
    });

    expect(realtimeNotice.value).toBe('連線不穩，暫時無法更新題目，請重新整理頁面。');
    expect(quizFlow.questionBank.value[0].text).toBe('old data');
  });

  it('不同 ID 推播：全量拉取題庫並切換題目', async () => {
    const freshQuestions = [
      { id: 'q1', type: 'standard', text: 'old' },
      { id: 'q2', type: 'standard', text: 'new question' },
    ];
    cloudDatabaseMock.fetchQuestions.mockResolvedValue(freshQuestions);
    // 模擬 filteredQuestions 已依全量拉取結果重新計算（和真實 computed 行為一致）
    quizFlow.filteredQuestions.value = freshQuestions;

    const realtimeNotice = ref('');
    const { handleRealtimeEvent } = useRealtimeSync(quizFlow, realtimeNotice as Ref<string>);

    await handleRealtimeEvent('SYNC_STATE', {
      id: 'q2',
      timerEndTime: null,
      isClassMode: false,
      targetCount: 10,
    });

    expect(cloudDatabaseMock.fetchQuestions).toHaveBeenCalledWith('teacher-123');
    expect(quizFlow.currentIndex.value).toBe(1);
    expect(quizFlow.checkAndSetInitialStage).toHaveBeenCalled();
    expect(quizFlow.trackAnswering).toHaveBeenCalled();
  });

  it('不同 ID 推播但全量拉取失敗：顯示溫和提示，降級使用本地資料切換', async () => {
    cloudDatabaseMock.fetchQuestions.mockResolvedValue(null);
    // 全量拉取失敗時，使用本地 questionBank 作為 filtered 依據（模擬 computed 行為）
    quizFlow.filteredQuestions.value = [...quizFlow.questionBank.value];

    const realtimeNotice = ref('');
    const { handleRealtimeEvent } = useRealtimeSync(quizFlow, realtimeNotice as Ref<string>);

    await handleRealtimeEvent('SYNC_STATE', {
      id: 'q2',
      timerEndTime: null,
      isClassMode: false,
      targetCount: 10,
    });

    expect(realtimeNotice.value).toBe('連線不穩，暫時無法更新題目，請重新整理頁面。');
    // 本地題庫已有 q2，降級使用本地資料並切換（不會變成空白）
    expect(quizFlow.currentIndex.value).toBe(1);
    expect(quizFlow.checkAndSetInitialStage).toHaveBeenCalled();
  });

  it('不同 ID 推播、全量拉取失敗且本地找不到該題：不切換、只顯示提示', async () => {
    cloudDatabaseMock.fetchQuestions.mockResolvedValue(null);

    const realtimeNotice = ref('');
    const { handleRealtimeEvent } = useRealtimeSync(quizFlow, realtimeNotice as Ref<string>);

    await handleRealtimeEvent('SYNC_STATE', {
      id: 'q99',
      timerEndTime: null,
      isClassMode: false,
      targetCount: 10,
    });

    expect(realtimeNotice.value).toBe('連線不穩，暫時無法更新題目，請重新整理頁面。');
    expect(quizFlow.currentIndex.value).toBe(0);
    expect(quizFlow.checkAndSetInitialStage).not.toHaveBeenCalled();
  });

  // ============================================================
  // 索引一致性回歸測試 (使用 filteredQuestions 而非 questionBank)
  // ============================================================

  it('不同 ID 推播：使用 filteredQuestions 索引而非 questionBank 索引，確保與老師端一致', async () => {
    // questionBank 有 4 題，filteredQuestions 只有 2 題 (Unit A)
    // q3 在 questionBank 中索引為 2，但在 filteredQuestions 中索引為 1
    // 如果錯誤地使用 questionBank.findIndex()，會得到 2 (與老師端不一致)
    // 正確做法：使用 filteredQuestions.findIndex()，得到 1

    cloudDatabaseMock.fetchQuestions.mockResolvedValue([
      { id: 'q1', type: 'standard', text: 'old data', unit: 'Unit A' },
      { id: 'q2', type: 'standard', text: 'other', unit: 'Unit B' },
      { id: 'q3', type: 'standard', text: 'unit A question', unit: 'Unit A' },
      { id: 'q4', type: 'standard', text: 'unit B question', unit: 'Unit B' },
    ]);

    const realtimeNotice = ref('');
    const { handleRealtimeEvent } = useRealtimeSync(quizFlow, realtimeNotice as Ref<string>);

    await handleRealtimeEvent('SYNC_STATE', {
      id: 'q3',
      timerEndTime: null,
      isClassMode: false,
      targetCount: 10,
      activeUnit: 'Unit A',
    });

    // 驗證使用 filteredQuestions 索引 (1)，不是 questionBank 索引 (2)
    expect(quizFlow.currentIndex.value).toBe(1);
    expect(quizFlow.currentIndex.value).toBe(quizFlow.filteredQuestions.value.findIndex((q: any) => q.id === 'q3'));
    expect(quizFlow.checkAndSetInitialStage).toHaveBeenCalled();
    expect(quizFlow.trackAnswering).toHaveBeenCalled();
  });

  it('相同 ID 重推：使用 filteredQuestions 重新定位 currentIndex', async () => {
    // 先將 currentIndex 設為 q3 (在 filteredQuestions 中索引為 1)
    quizFlow.currentIndex.value = 1;
    quizFlow.currentQuestion.value = { id: 'q3' };

    cloudDatabaseMock.fetchQuestionById.mockResolvedValue({ id: 'q3', type: 'standard', text: 'updated', unit: 'Unit A' });

    const realtimeNotice = ref('');
    const { handleRealtimeEvent } = useRealtimeSync(quizFlow, realtimeNotice as Ref<string>);

    await handleRealtimeEvent('SYNC_STATE', {
      id: 'q3',
      timerEndTime: null,
      isClassMode: false,
      targetCount: 10,
      activeUnit: 'Unit A',
    });

    // currentIndex 應該透過 filteredQuestions 重新定位為 1
    expect(quizFlow.currentIndex.value).toBe(1);
    expect(quizFlow.trackAnswering).toHaveBeenCalled();
    expect(quizFlow.checkAndSetInitialStage).toHaveBeenCalled();
  });

  it('student-teacher index consistency: same filteredQuestions length produces same index', async () => {
    // 模擬老師端：filteredQuestions 有 2 題，q3 在索引 1
    // 模擬學生端：相同的 filteredQuestions，q3 也應該在索引 1
    // 如果錯誤地使用 questionBank (4題)，q3 索引會是 2

    cloudDatabaseMock.fetchQuestions.mockResolvedValue([
      { id: 'q1', type: 'standard', text: 'q1', unit: 'Unit A' },
      { id: 'q2', type: 'standard', text: 'q2', unit: 'Unit B' },
      { id: 'q3', type: 'standard', text: 'q3', unit: 'Unit A' },
      { id: 'q4', type: 'standard', text: 'q4', unit: 'Unit B' },
    ]);

    const realtimeNotice = ref('');
    const { handleRealtimeEvent } = useRealtimeSync(quizFlow, realtimeNotice as Ref<string>);

    await handleRealtimeEvent('SYNC_STATE', {
      id: 'q3',
      timerEndTime: null,
      isClassMode: false,
      targetCount: 10,
      activeUnit: 'Unit A',
    });

    // filteredQuestions 長度為 2，q3 在其中索引為 1
    expect(quizFlow.filteredQuestions.value.length).toBe(2);
    expect(quizFlow.currentIndex.value).toBe(1);
    // 絕對不能是 questionBank 索引 2
    expect(quizFlow.currentIndex.value).not.toBe(2);
  });
});

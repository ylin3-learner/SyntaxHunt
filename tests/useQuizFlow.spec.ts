import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useQuizFlow } from '../src/composables/useQuizFlow';
import { CloudDatabase } from '../src/services/CloudDatabase';
import type { QuestionData } from '../src/rules/types';

// Mock CloudDatabase
vi.mock('../src/services/CloudDatabase', () => ({
  CloudDatabase: {
    fetchQuestions: vi.fn(),
  },
}));

// Mock useClassroomSync
vi.mock('../src/composables/useClassroomSync', () => ({
  useClassroomSync: () => ({
    trackCompleted: vi.fn(),
    trackAnswering: vi.fn(),
    sendPush: vi.fn(),
    sendAddTime: vi.fn(),
    sendActiveUnit: vi.fn().mockResolvedValue({ success: true }),
  }),
  currentTeacherId: { value: 'test-teacher-id' },
}));

// Mock useQuizTimer
vi.mock('../src/composables/useQuizTimer', () => ({
  useQuizTimer: () => ({
    timeLeft: { value: 60 },
    isTimeUp: { value: false },
    startTimer: vi.fn(),
    addTime: vi.fn(),
    clearTimer: vi.fn(),
  }),
}));

// Mock useSound
vi.mock('../src/utils/useSound', () => ({
  useSound: () => ({
    playSuccess: vi.fn(),
  }),
}));

describe('getEnabledStages reduce', () => {
  let flow: ReturnType<typeof useQuizFlow>;
  beforeEach(() => { flow = useQuizFlow(); });

  it('reduce 題帶有 inputData 時走 input -> micro（聽力為上下文）', () => {
    flow.questionBank.value = [{
      id: 'r1', type: 'standard', mode: 'reduce', targetNoun: 'The girl',
      antecedent: { noun: 'The girl', number: 'singular', person: 'person' },
      inputData: { audioText: 'x', options: [{ image: '', text: '', isCorrect: true }] },
      enabledStages: ['input', 'micro'],
    } as any];
    flow.currentIndex.value = 0;
    expect(flow.currentQuestion.value.mode).toBe('reduce');
    expect(flow.getEnabledStages.value).toEqual(['input', 'micro']);
  });
});

describe('限制單元優先於目前顯示單元後派送阻擋', () => {
  let flow: ReturnType<typeof useQuizFlow>;
  const q5 = { id: 'q5', type: 'standard', targetNoun: 'Elephant', antecedent: { noun: 'Elephant', number: 'singular', person: 'person' }, unit: 'Grade 9 - Unit 5' } as any;
  const q6 = { id: 'q6', type: 'standard', targetNoun: 'Fox', antecedent: { noun: 'Fox', number: 'singular', person: 'person' }, unit: 'Grade 9 - Unit 6' } as any;

  beforeEach(() => {
    flow = useQuizFlow();
    flow.questionBank.value = [q5, q6];
    vi.clearAllMocks();
  });

  it('無限制單元時直接放行（不受目前顯示單元影響）', async () => {
    await flow.lockUnit('all');
    flow.unitFilter.value = 'Grade 9 - Unit 6';
    const check = flow.canPushWithCurrentDisplay(q5);
    expect(check.allowed).toBe(true);
  });

  it('顯示單元 ≠ 限制單元時阻擋，reason 指出限制與目前', async () => {
    await flow.lockUnit('Grade 9 - Unit 5');
    flow.unitFilter.value = 'Grade 9 - Unit 6';
    const check = flow.canPushWithCurrentDisplay(q6);
    expect(check.allowed).toBe(false);
    expect(check.reason).toContain('目前限制單元為「Grade 9 - Unit 5」');
    expect(check.reason).toContain('目前顯示單元為「Grade 9 - Unit 6」');
  });

  it('顯示單元切齊限制單元後，仍須通過題目單元檢查', async () => {
    await flow.lockUnit('Grade 9 - Unit 5');
    flow.unitFilter.value = 'Grade 9 - Unit 5';
    expect(flow.canPushWithCurrentDisplay(q5).allowed).toBe(true);
    const wrongUnit = flow.canPushWithCurrentDisplay(q6);
    expect(wrongUnit.allowed).toBe(false);
    expect(wrongUnit.reason).toContain('與目前限制單元「Grade 9 - Unit 5」不符');
  });

  it('顯示單元為全部單元（all）≠ 限制單元時阻擋', async () => {
    await flow.lockUnit('Grade 9 - Unit 5');
    flow.unitFilter.value = 'all';
    const check = flow.canPushWithCurrentDisplay(q5);
    expect(check.allowed).toBe(false);
    expect(check.reason).toContain('目前顯示單元為「全部單元」');
  });
});

describe('useQuizFlow handlePushQuestion', () => {
  let quizFlow: ReturnType<typeof useQuizFlow>;

  beforeEach(() => {
    vi.clearAllMocks();
    quizFlow = useQuizFlow();
    
    // 設定基本題庫
    quizFlow.questionBank.value = [
      { id: 'q1', type: 'standard', targetNoun: 'Apple', antecedent: { noun: 'Apple', number: 'singular', person: 'person' }, unit: 'Unit 1' },
      { id: 'q2', type: 'standard', targetNoun: 'Banana', antecedent: { noun: 'Banana', number: 'singular', person: 'person' }, unit: 'Unit 2' },
      { id: 'q3', type: 'standard', targetNoun: 'Cat', antecedent: { noun: 'Cat', number: 'singular', person: 'person' }, unit: 'Unit 1' },
    ];
    quizFlow.unitFilter.value = 'Unit 1'; // 預設鎖定 Unit 1
    quizFlow.isClassMode.value = true; // 開啟上課模式，觸發單元鎖定邏輯
  });

  it('teacher action should NOT switch unitFilter when pushing question from different unit', async () => {
    quizFlow.unitFilter.value = 'Unit 1';
    
    // 老師派送 Unit 2 的題目
    await quizFlow.handlePushQuestion('q2', { isTeacherAction: true });
    
    // unitFilter 應保持 Unit 1，不被切換
    expect(quizFlow.unitFilter.value).toBe('Unit 1');
    expect(quizFlow.currentIndex.value).toBe(0); // q2 不在 filteredQuestions (Unit 1) 中，索引保持 0
  });

  it('student action SHOULD switch unitFilter when pushing question from different unit', async () => {
    quizFlow.unitFilter.value = 'Unit 1';
    
    // 學生端收到推播（預設 isTeacherAction: false）
    await quizFlow.handlePushQuestion('q2');
    
    // unitFilter 應自動切換到題目所屬單元
    expect(quizFlow.unitFilter.value).toBe('Unit 2');
    expect(quizFlow.currentIndex.value).toBe(0); // q2 在 filteredQuestions (Unit 2) 中的索引為 0
  });

  it('teacher action should still update currentIndex and stage correctly', async () => {
    quizFlow.unitFilter.value = 'Unit 1';
    
    await quizFlow.handlePushQuestion('q3', { isTeacherAction: true });
    
    expect(quizFlow.currentIndex.value).toBe(1); // q3 在 filteredQuestions (Unit 1) 中的索引為 1 (q1=0, q3=1)
    expect(quizFlow.currentStage.value).not.toBe('preview'); // 應已進入適當階段
  });

  it('should handle missing question gracefully', async () => {
    (CloudDatabase.fetchQuestions as any).mockResolvedValue(null);
    
    await quizFlow.handlePushQuestion('non-existent', { isTeacherAction: true });
    
    // 應不拋出錯誤，只記錄 console.error
    expect(quizFlow.currentIndex.value).toBe(0); // 保持原狀
  });
  // ============================================================
  // 單元過濾與索引一致性測試 (修復索引偏移問題)
  // ============================================================

  describe('unit filter consistency (teacher vs student)', () => {
    const fullQuestionBank: QuestionData[] = [
      { id: 'q1', type: 'standard', targetNoun: 'Apple', antecedent: { noun: 'Apple', number: 'singular', person: 'person' }, unit: 'Grade 9 - Unit 5' },
      { id: 'q2', type: 'standard', targetNoun: 'Banana', antecedent: { noun: 'Banana', number: 'singular', person: 'person' }, unit: 'Grade 9 - Unit 5' },
      { id: 'q3', type: 'standard', targetNoun: 'Cat', antecedent: { noun: 'Cat', number: 'singular', person: 'person' }, unit: 'Grade 9 - Unit 5' },
      { id: 'q4', type: 'standard', targetNoun: 'Dog', antecedent: { noun: 'Dog', number: 'singular', person: 'person' }, unit: 'Grade 9 - Unit 5' },
      { id: 'q5', type: 'standard', targetNoun: 'Elephant', antecedent: { noun: 'Elephant', number: 'singular', person: 'person' }, unit: 'Grade 9 - Unit 6' },
    ];

    beforeEach(() => {
      quizFlow.questionBank.value = [...fullQuestionBank];
    });

    it('teacher lockUnit should filter questions correctly by unit name', async () => {
      await quizFlow.lockUnit('Grade 9 - Unit 5');
      expect(quizFlow.filteredQuestions.value.length).toBe(4);
      expect(quizFlow.filteredQuestions.value.map(q => q.id)).toEqual(['q1', 'q2', 'q3', 'q4']);
      expect(quizFlow.unitFilter.value).toBe('Grade 9 - Unit 5');
    });

    it('teacher currentIndex should match filteredQuestions index for q4', async () => {
      quizFlow.unitFilter.value = 'Grade 9 - Unit 5';
      await quizFlow.handlePushQuestion('q4', { isTeacherAction: true });
      expect(quizFlow.currentIndex.value).toBe(3);
      expect(quizFlow.unitFilter.value).toBe('Grade 9 - Unit 5');
    });

    it('student should have same index as teacher when receiving q4 push', async () => {
      quizFlow.questionBank.value = [...fullQuestionBank];
      quizFlow.unitFilter.value = 'Grade 9 - Unit 5';

      await quizFlow.handlePushQuestion('q4', { isTeacherAction: true });
      const teacherIndex = quizFlow.currentIndex.value;
      expect(teacherIndex).toBe(3);

      const studentFlow = useQuizFlow();
      studentFlow.questionBank.value = [...fullQuestionBank];
      studentFlow.unitFilter.value = 'all';

      await studentFlow.handlePushQuestion('q4');
      expect(studentFlow.unitFilter.value).toBe('Grade 9 - Unit 5');
      expect(studentFlow.currentIndex.value).toBe(teacherIndex);
    });

    it('student receiving question from different unit should switch unitFilter and match index', async () => {
      quizFlow.questionBank.value = [...fullQuestionBank];
      quizFlow.unitFilter.value = 'Grade 9 - Unit 6';

      await quizFlow.handlePushQuestion('q4');
      expect(quizFlow.unitFilter.value).toBe('Grade 9 - Unit 5');
      expect(quizFlow.currentIndex.value).toBe(3);
    });

    it('filteredQuestions should NOT be empty when unitFilter matches unit name', async () => {
      quizFlow.unitFilter.value = 'Grade 9 - Unit 5';
      expect(quizFlow.filteredQuestions.value.length).toBeGreaterThan(0);
      expect(quizFlow.filteredQuestions.value.length).toBe(4);
    });
  });
});

// ============================================================
// updateQuestionBank 索引修復測試 (防止索引漂移)
// ============================================================

describe('updateQuestionBank index fix', () => {
  let quizFlow: ReturnType<typeof useQuizFlow>;

  const questionBank: QuestionData[] = [
    { id: 'q1', type: 'standard', targetNoun: 'Apple', antecedent: { noun: 'Apple', number: 'singular', person: 'person' }, unit: 'Unit 1' },
    { id: 'q2', type: 'standard', targetNoun: 'Banana', antecedent: { noun: 'Banana', number: 'singular', person: 'person' }, unit: 'Unit 2' },
    { id: 'q3', type: 'standard', targetNoun: 'Cat', antecedent: { noun: 'Cat', number: 'singular', person: 'person' }, unit: 'Unit 1' },
    { id: 'q4', type: 'standard', targetNoun: 'Dog', antecedent: { noun: 'Dog', number: 'singular', person: 'person' }, unit: 'Unit 2' },
  ];

  beforeEach(() => {
    quizFlow = useQuizFlow();
    quizFlow.questionBank.value = [...questionBank];
    quizFlow.unitFilter.value = 'Unit 1';
  });

  it('updateQuestionBank should preserve currentIndex by finding question ID in new filteredQuestions', async () => {
    // 先將 currentIndex 設為 q3 (在 Unit 1 過濾後索引為 1)
    await quizFlow.handlePushQuestion('q3', { isTeacherAction: true });
    expect(quizFlow.currentIndex.value).toBe(1);

    // 題庫更新：q2 移到 Unit 1，q3 移到 Unit 2 (順序變了)
    const newQuestions: QuestionData[] = [
      { id: 'q1', type: 'standard', targetNoun: 'Apple', antecedent: { noun: 'Apple', number: 'singular', person: 'person' }, unit: 'Unit 1' },
      { id: 'q2', type: 'standard', targetNoun: 'Banana', antecedent: { noun: 'Banana', number: 'singular', person: 'person' }, unit: 'Unit 1' },
      { id: 'q3', type: 'standard', targetNoun: 'Cat', antecedent: { noun: 'Cat', number: 'singular', person: 'person' }, unit: 'Unit 2' },
      { id: 'q4', type: 'standard', targetNoun: 'Dog', antecedent: { noun: 'Dog', number: 'singular', person: 'person' }, unit: 'Unit 2' },
    ];

    await quizFlow.updateQuestionBank(newQuestions);

    // q3 現在在 Unit 2，不在 Unit 1 的 filteredQuestions 中
    // 應該回退到最後一個有效索引
    expect(quizFlow.filteredQuestions.value.length).toBe(2); // q1, q2 in Unit 1
    expect(quizFlow.currentIndex.value).toBe(Math.max(0, quizFlow.filteredQuestions.value.length - 1));
  });

  it('updateQuestionBank should find same question ID in new filteredQuestions when order changes', async () => {
    quizFlow.unitFilter.value = 'Unit 1';
    expect(quizFlow.filteredQuestions.value.map(q => q.id)).toEqual(['q1', 'q3']);

    // 將 currentIndex 設為 q3 (索引 1)
    await quizFlow.handlePushQuestion('q3', { isTeacherAction: true });
    expect(quizFlow.currentIndex.value).toBe(1);

    // 題庫更新：順序改變，q1 和 q3 都在 Unit 1，但順序反轉
    const newQuestions: QuestionData[] = [
      { id: 'q3', type: 'standard', targetNoun: 'Cat', antecedent: { noun: 'Cat', number: 'singular', person: 'person' }, unit: 'Unit 1' },
      { id: 'q1', type: 'standard', targetNoun: 'Apple', antecedent: { noun: 'Apple', number: 'singular', person: 'person' }, unit: 'Unit 1' },
      { id: 'q2', type: 'standard', targetNoun: 'Banana', antecedent: { noun: 'Banana', number: 'singular', person: 'person' }, unit: 'Unit 2' },
      { id: 'q4', type: 'standard', targetNoun: 'Dog', antecedent: { noun: 'Dog', number: 'singular', person: 'person' }, unit: 'Unit 2' },
    ];

    await quizFlow.updateQuestionBank(newQuestions);

    // q3 應該在新的 filteredQuestions 中索引為 0 (因為順序反轉了)
    expect(quizFlow.filteredQuestions.value.map(q => q.id)).toEqual(['q3', 'q1']);
    expect(quizFlow.currentIndex.value).toBe(0); // q3 現在在索引 0，不是舊的索引 1
  });
});

// ============================================================
// handleLocalSync 索引修復測試
// ============================================================

describe('handleLocalSync index fix', () => {
  let quizFlow: ReturnType<typeof useQuizFlow>;

  const questionBank: QuestionData[] = [
    { id: 'q1', type: 'standard', targetNoun: 'Apple', antecedent: { noun: 'Apple', number: 'singular', person: 'person' }, unit: 'Unit 1' },
    { id: 'q2', type: 'standard', targetNoun: 'Banana', antecedent: { noun: 'Banana', number: 'singular', person: 'person' }, unit: 'Unit 2' },
    { id: 'q3', type: 'standard', targetNoun: 'Cat', antecedent: { noun: 'Cat', number: 'singular', person: 'person' }, unit: 'Unit 1' },
  ];

  beforeEach(() => {
    quizFlow = useQuizFlow();
    quizFlow.questionBank.value = [...questionBank];
    quizFlow.unitFilter.value = 'Unit 1';
  });

  it('handleLocalSync should re-calibrate currentIndex after questionBank sync', async () => {
    // 先將 currentIndex 設為 q3 (在 Unit 1 過濾後索引為 1)
    await quizFlow.handlePushQuestion('q3', { isTeacherAction: true });
    expect(quizFlow.currentIndex.value).toBe(1);

    // 同步新題庫：q2 移到 Unit 1，q3 移到 Unit 2
    const newQuestions: QuestionData[] = [
      { id: 'q1', type: 'standard', targetNoun: 'Apple', antecedent: { noun: 'Apple', number: 'singular', person: 'person' }, unit: 'Unit 1' },
      { id: 'q2', type: 'standard', targetNoun: 'Banana', antecedent: { noun: 'Banana', number: 'singular', person: 'person' }, unit: 'Unit 1' },
      { id: 'q3', type: 'standard', targetNoun: 'Cat', antecedent: { noun: 'Cat', number: 'singular', person: 'person' }, unit: 'Unit 2' },
    ];

    quizFlow.handleLocalSync(newQuestions);

    // q3 不再在 Unit 1 時夾取到原位置 1（下一題頂替），不得保留越界舊索引
    expect(quizFlow.filteredQuestions.value.length).toBe(2); // q1, q2 in Unit 1
    expect(quizFlow.currentIndex.value).toBe(1);
    expect(quizFlow.currentQuestion.value.id).toBe('q2');
  });

  it('刪除當前題（中段）：索引夾到原位置，下一題頂替', async () => {
    // Unit 1 目前 [q1, q3]，currentIndex 指向 q1 (0)
    await quizFlow.handlePushQuestion('q1', { isTeacherAction: true });
    expect(quizFlow.currentIndex.value).toBe(0);

    // 老師刪除 q1 後同步（同 Unit 1 題庫剩 [q3]）
    quizFlow.handleLocalSync([
      { id: 'q3', type: 'standard', targetNoun: 'Cat', antecedent: { noun: 'Cat', number: 'singular', person: 'person' }, unit: 'Unit 1' },
      { id: 'q2', type: 'standard', targetNoun: 'Banana', antecedent: { noun: 'Banana', number: 'singular', person: 'person' }, unit: 'Unit 2' },
    ]);

    expect(quizFlow.filteredQuestions.value.length).toBe(1);
    expect(quizFlow.currentIndex.value).toBe(0);
    expect(quizFlow.currentQuestion.value.id).toBe('q3'); // 下一題頂替
  });

  it('刪除最後一題：索引退到新列表最後一題', async () => {
    // Unit 1 目前 [q1, q3]，currentIndex 指向 q3 (1，最後一題)
    await quizFlow.handlePushQuestion('q3', { isTeacherAction: true });
    expect(quizFlow.currentIndex.value).toBe(1);

    // 老師刪除 q3 後同步（Unit 1 只剩 [q1]）
    quizFlow.handleLocalSync([
      { id: 'q1', type: 'standard', targetNoun: 'Apple', antecedent: { noun: 'Apple', number: 'singular', person: 'person' }, unit: 'Unit 1' },
      { id: 'q2', type: 'standard', targetNoun: 'Banana', antecedent: { noun: 'Banana', number: 'singular', person: 'person' }, unit: 'Unit 2' },
    ]);

    expect(quizFlow.filteredQuestions.value.length).toBe(1);
    expect(quizFlow.currentIndex.value).toBe(0);
    expect(quizFlow.currentQuestion.value.id).toBe('q1');
  });
});

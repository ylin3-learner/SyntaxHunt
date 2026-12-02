import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useQuizFlow } from '../src/composables/useQuizFlow';
import { CloudDatabase } from '../src/services/CloudDatabase';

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
});

import { ref, computed } from 'vue';
import type { QuestionData, GrammarQuestionData, TeachingStage } from '../rules/types';
import { defaultQuestions } from '../data/questions';
import { convertLegacyQuestion } from '../rules/adapter';
import { getQuestionCanvasMode, getQuestionUiMode } from '../rules/types';
import { CloudDatabase } from '../services/CloudDatabase';
import { useQuizTimer } from './useQuizTimer';
import { useSound } from '../utils/useSound';
import { useClassroomSync, currentTeacherId } from './useClassroomSync';

// ============================================================
// 單元鎖定狀態機 (Classroom Unit State Machine)
// 狀態：UNLOCKED ('all') | LOCKED(unit)
// 事件：LOCK(unit) / UNLOCK() / PUSH_QUESTION(questionId) / REMOUNT() / SYNC_STATE(activeUnit)
// ============================================================

// 從 sessionStorage 恢復鎖定狀態（REMOUNT 防護）
const persistedLockedUnit = (() => {
  if (typeof window === 'undefined') return 'all';
  return sessionStorage.getItem('teacher_locked_unit') || 'all';
})();

const lockedUnit = ref<string>(persistedLockedUnit);

const isUnitLocked = computed(() => lockedUnit.value !== 'all');

const unitFilter = ref<string>('all');

/** 鎖定單元：同步 unitFilter、存 sessionStorage、發送 SET_ACTIVE_UNIT 給雲端 */
const lockUnit = async (unit: string) => {
  const targetUnit = unit === 'all' ? 'all' : unit;
  lockedUnit.value = targetUnit;
  // 同步題目列表過濾器 — 始終使用單元名稱，確保老師/學生端格式一致
  unitFilter.value = targetUnit;
  console.log(`[DEBUG lockUnit] targetUnit=${targetUnit}, unitFilter=${unitFilter.value}, lockedUnit=${lockedUnit.value}`);
  // 持久化，避免介面重啟時歸零
  if (typeof window !== 'undefined') {
    sessionStorage.setItem('teacher_locked_unit', targetUnit);
  }
  // 發送到雲端，讓學生端同步
  const { sendActiveUnit } = useClassroomSync();
  const result = await sendActiveUnit(targetUnit);
  if (result.error) {
    throw new Error(result.error);
  }
};

/** 解除單元鎖定 */
const unlockUnit = async () => {
  await lockUnit('all');
};

/** 檢查題目是否允許在當前鎖定單元下派送 */
const canPushQuestion = (question: QuestionData): { allowed: boolean; reason?: string } => {
  if (!isUnitLocked.value) return { allowed: true };
  if (!question.unit) {
    return { allowed: false, reason: '此題目未設定單元，無法在鎖定單元模式下派送' };
  }
  if (question.unit !== lockedUnit.value) {
    return { allowed: false, reason: `此題目屬於單元「${question.unit}」，與目前限制單元「${lockedUnit.value}」不符，請先將題目所屬單元改為「${lockedUnit.value}」，或解除限制單元鎖定後再派送` };
  }
  return { allowed: true };
};

/**
 * 取得目前顯示單元（正式名稱，'all' 表示全部）；限制單元存在時，以此判斷是否已切齊。
 * 目前顯示單元 ≠ 限制單元時，派送應優先被限制單元擋下、提示先切換顯示單元。
 */
const getCurrentDisplayUnit = () => unitFilter.value;

const canPushWithCurrentDisplay = (question: QuestionData): { allowed: boolean; reason?: string } => {
  if (!isUnitLocked.value) return { allowed: true };
  const currentUnit = getCurrentDisplayUnit();
  if (currentUnit !== lockedUnit.value) {
    return {
      allowed: false,
      reason: `目前限制單元為「${lockedUnit.value}」，目前顯示單元為「${currentUnit === 'all' ? '全部單元' : currentUnit}」`,
    };
  }
  return canPushQuestion(question);
};

/** 目前顯示單元與限制單元不一致時，阻擋派送的說明（供 TeacherAdmin 顯示） */
const getLockedUnitBlockReason = (question: QuestionData): string | null => {
  const check = canPushWithCurrentDisplay(question);
  return check.allowed ? null : (check.reason ?? null);
};

/** Normalize Firestore question type to internal type system */
function normalizeQuestionType(question: QuestionData): QuestionData {
  // Firestore stores legacy types 'sentence_build' and 'magnetic' which are not in the internal type union
  const rawType = (question as unknown as { type?: string }).type;
  if (rawType === 'sentence_build' || rawType === 'magnetic') {
    return {
      ...question,
      type: 'grammar',
      ui_mode: 'BUILD',
    };
  }
  return question;
}

export function useQuizFlow() {
  const currentIndex = ref(0);
  const currentStage = ref<TeachingStage>('preview');
  const currentMode = ref<'build' | 'reduce' | 'relative' | 'preposition'>('build');
  const questionBank = ref<QuestionData[]>([]);
  const showSummary = ref(false);
  const completedCount = ref(0);
  const sessionLog = ref<string[]>([]);
  const isClassMode = ref(false);
  const targetCount = ref(0);
  const presenceCompletedCount = ref(0);

  const { timeLeft, isTimeUp, startTimer, addTime, clearTimer } = useQuizTimer(() => { });
  const { playSuccess } = useSound();
  const { trackCompleted, trackAnswering, sendPush, sendAddTime } = useClassroomSync();

  const availableUnits = computed(() => {
    const units = questionBank.value.map(q => q.unit).filter(Boolean) as string[];
    return [...new Set(units)].sort((a, b) => a.localeCompare(b));
  });

  const filteredQuestions = computed(() => {
    if (unitFilter.value === 'all') return questionBank.value;
    return questionBank.value.filter(q => q.unit === unitFilter.value);
  });

  const currentQuestion = computed(() => {
    if (filteredQuestions.value.length === 0) {
      return defaultQuestions[0] as unknown as QuestionData;
    }
    return filteredQuestions.value[currentIndex.value] || filteredQuestions.value[0];
  });

  const getEnabledStages = computed<NonNullable<QuestionData['enabledStages']>>(() => {
    const q = currentQuestion.value;

    // 1. 最高優先級：如果是 grammar 類型，強制只走 micro
    if (q.type === 'grammar') {
      return ['micro'];
    }

    // 2. chunk 類型：只保留 preview stage，完全阻擋 input/macro/micro/pronunciation/noticing
    if (q.type === 'chunk') {
      console.log('[DEBUG] getEnabledStages: chunk type detected, returning [preview]');
      return ['preview'];
    }

    // 3. 次高優先級：如果是 reduce 模式，只走 input -> micro (絕不允許 pronunciation)
    if (q.mode === 'reduce') {
      return q.inputData ? ['input', 'micro'] : ['micro'];
    }

    // 3. 如果老師明確指定 enabledStages，且經過資料過濾
    if (q.enabledStages && q.enabledStages.length > 0) {
      let stages = [...q.enabledStages];
      return stages.filter(stage => {
        if (stage === 'preview' && !q.previewData) return false;
        if (stage === 'input' && !q.inputData) return false;
        if (stage === 'macro' && !q.grammarFeature && !q.chunks) return false;
        if (stage === 'micro' && !q.chunks && !q.matrix_config && !q.pragmatic_target && q.type !== 'grammar') return false;
        if (stage === 'pronunciation' && !q.inputData) return false;
        if (stage === 'noticing' && !q.noticingData) return false;
        return true;
      }) as NonNullable<QuestionData['enabledStages']>;
    }

    // 4. 預設完整順序
    let defaultStages: TeachingStage[] = ['preview', 'input', 'macro', 'micro', 'pronunciation', 'noticing'];
    return defaultStages.filter(stage => {
      if (stage === 'preview' && !q.previewData) return false;
      if (stage === 'input' && !q.inputData) return false;
      if (stage === 'macro' && !q.grammarFeature && !q.chunks) return false;
      if (stage === 'micro' && !q.chunks && !q.matrix_config && !q.pragmatic_target && q.type !== 'grammar') return false;
      if (stage === 'pronunciation' && !q.inputData) return false;
      if (stage === 'noticing' && !q.noticingData) return false;
      return true;
    }) as NonNullable<QuestionData['enabledStages']>;
  });

  const microQuestion = computed<GrammarQuestionData>(() => {
    const question = currentQuestion.value;
    // 確保 legacyFeature 符合 'relative' | 'preposition'
    const fallbackFeature = currentMode.value === 'build' || currentMode.value === 'reduce' ? 'relative' : currentMode.value;
    const legacyFeature = question.mode === 'reduce' ? 'relative' : fallbackFeature;
    return convertLegacyQuestion(question, legacyFeature);
  });

  const instructionText = computed(() => {
    if (currentStage.value === 'success' || currentStage.value === 'noticing') return '';
    if (currentQuestion.value.type === 'contrast') return '請將兩側的圖片配合英文，分別拖曳到中間的空格中，達到正確地語序。';
    if (currentStage.value === 'preview') return '請先觀察圖片並聽發音，選出正確的片語意思。';
    if (currentStage.value === 'input') return '請點擊喇叭聽發音，並選出符合描述的角色圖片。';
    if (currentStage.value === 'macro') return '請將角色圖塊拖曳到名詞的「後方」。';
    if (currentStage.value === 'micro') {
      const canvasMode = getQuestionCanvasMode(currentQuestion.value);
      if (canvasMode === 'MATRIX_GATE') return '先解碼句子的兩項特徵，再選擇符合句法限制的動詞。';
      if (canvasMode === 'PRAGMATIC_HP') return '組成符合說話者身分與情境的句子，送出後觀察社交關係值變化。';
      if (canvasMode === 'GRAVITY_SWITCH') return '切換現實與假設模式，選擇符合假設語氣的動詞形式。';
      return getQuestionUiMode(currentQuestion.value) === 'REDUCE'
        ? '點擊多餘字磚將它丟進垃圾桶；用字磚左右箭頭調整保留詞序。'
        : getQuestionUiMode(currentQuestion.value) === 'MORPH'
          ? '請排列字磚，並點擊紫色字磚切換成正確的單字形式。'
          : '請點擊下方的字磚，將它們排列成正確的英文句子。';
    }
    return '';
  });

  const fixAntecedentNumbers = () => {
    questionBank.value.forEach(q => {
      if (q.targetNoun.toLowerCase().endsWith('s') && !q.targetNoun.toLowerCase().endsWith('is') && !q.targetNoun.toLowerCase().endsWith('this')) {
        q.antecedent.number = 'plural';
      }
    });
  };

  type StageType = TeachingStage;

  const getNextStageInSequence = (current: StageType | null, enabledStages: StageType[]): StageType | null => {
    if (!enabledStages.length) return null;
    if (current === null) return enabledStages[0];
    const idx = enabledStages.indexOf(current);
    if (idx === -1 || idx >= enabledStages.length - 1) return null;
    return enabledStages[idx + 1];
  };

  const getInitialStage = (question: QuestionData, enabledStages: StageType[]): StageType => {
    // 優先使用老師自訂的順序
    if (enabledStages && enabledStages.length > 0) {
      return enabledStages[0];
    }
    // Fallback 給舊題庫
    if (question.type === 'grammar') return 'micro';
    if (question.type === 'contrast') return 'macro';
    if (question.type === 'chunk') return 'preview';
    return 'success';
  };

  const checkAndSetInitialStage = () => {
    const q = currentQuestion.value;

    // 切換題目時，同步更新 currentMode，避免卡在 build
    if (q.mode === 'reduce') {
      currentMode.value = 'reduce';
    } else {
      currentMode.value = 'build';
    }

    const enabled = getEnabledStages.value;
    const initial = getInitialStage(q, enabled);
    currentStage.value = initial;
  };

  const handleChunkWrongAnswer = (option: string) => {
    CloudDatabase.logEvent({
      student_name: '匿名學生',
      question_id: currentQuestion.value.id,
      error_code: 'CHUNK_DISTRACTOR',
      source: 'local',
      category: 'chunk_distractor',
      rule_id: option,
    });
  };

  const handleUnpack = (type: 'relative' | 'preposition') => { currentMode.value = type; currentStage.value = 'micro'; };

  // 核心流控：任何階段成功，都會尋找下一個階段
  const handleSuccess = () => {
    playSuccess();
    trackCompleted();

    if (completedCount.value <= currentIndex.value) completedCount.value = currentIndex.value + 1;

    const nextStage = getNextStageInSequence(currentStage.value, getEnabledStages.value);

    // DEBUG
    console.log(`[DEBUG QuizFlow] handleSuccess: 前進前 stage = ${currentStage.value}`);
    console.log(`[DEBUG QuizFlow] handleSuccess: 題目 mode = ${currentMode.value}`);
    console.log(`[DEBUG QuizFlow] handleSuccess: enabledStages = ${JSON.stringify(getEnabledStages.value)}`);
    console.log(`[DEBUG QuizFlow] handleSuccess: 目標下一階段 = ${nextStage ?? 'none'}`);

    if (nextStage) {
      currentStage.value = nextStage;
    } else {
      // 沒有下一個階段時，如果還有下一題則直接跳轉到下一題
      // 但如果老師開啟了上課模式，則阻擋自動跳轉，需等待老師派送下一題
      if (isClassMode.value) {
        console.log('[DEBUG] handleSuccess: 上課模式開啟，阻擋自動跳轉，等待老師派送下一題');
        currentStage.value = 'success';
      } else if (currentIndex.value < filteredQuestions.value.length - 1) {
        console.log('[DEBUG] handleSuccess: 當前題目沒有更多階段，直接跳轉到下一題');
        currentIndex.value++;
        checkAndSetInitialStage();
      } else {
        currentStage.value = 'success';
        showSummary.value = true;
      }
    }
  };

  const handlePreviewSuccess = () => {
    // DEBUG
    console.log(`[DEBUG QuizFlow] handlePreviewSuccess: 前進前 stage = ${currentStage.value}`);
    console.log(`[DEBUG QuizFlow] handlePreviewSuccess: 題目 mode = ${currentMode.value}`);
    console.log(`[DEBUG QuizFlow] handlePreviewSuccess: enabledStages = ${JSON.stringify(getEnabledStages.value)}`);

    if (currentQuestion.value.type === 'chunk') {
      // For chunk questions: directly advance to next question (similar to handleSuccess flow)
      // but without going through the stage sequence (since chunk only has ['preview'])
      playSuccess();
      trackCompleted();

      console.log('[DEBUG] chunk handlePreviewSuccess: currentIndex:', currentIndex.value, 'filteredLength:', filteredQuestions.value.length);
      console.log('[DEBUG] chunk handlePreviewSuccess: enabledStages:', getEnabledStages.value);
      console.log('[DEBUG] chunk handlePreviewSuccess: isClassMode:', isClassMode.value);

      if (completedCount.value <= currentIndex.value) completedCount.value = currentIndex.value + 1;

      if (currentIndex.value < filteredQuestions.value.length - 1) {
        currentIndex.value++;
        checkAndSetInitialStage();
        console.log('[DEBUG] chunk handlePreviewSuccess: advanced to next question, new index:', currentIndex.value);
      } else {
        showSummary.value = true;
        console.log('[DEBUG] chunk handlePreviewSuccess: showing summary');
      }
      return;
    }
    handleSuccess();
  };

  const handleInputSuccess = () => {
    // DEBUG
    console.log(`[DEBUG QuizFlow] handleInputSuccess: 前進前 stage = ${currentStage.value}`);
    console.log(`[DEBUG QuizFlow] handleInputSuccess: 題目 mode = ${currentMode.value}`);
    console.log(`[DEBUG QuizFlow] handleInputSuccess: enabledStages = ${JSON.stringify(getEnabledStages.value)}`);

    handleSuccess();
  };

  const nextQuestion = (allowClassModeSkip = false) => {
    if (isClassMode.value && !allowClassModeSkip) {
      alert('請等待老師統一發送下一題！');
      return;
    }
    trackAnswering();
    window.speechSynthesis.cancel();

    // DEBUG
    console.log(`[DEBUG QuizFlow] nextQuestion: currentMode = ${currentMode.value}`);
    console.log(`[DEBUG QuizFlow] nextQuestion: currentStage = ${currentStage.value}`);

    if (currentMode.value === 'reduce') {
      // Reduce 題目：直接跳到 success，跳過完整流程
      currentStage.value = 'success'
    } else if (currentStage.value === 'success' && getEnabledStages.value.includes('noticing') && currentQuestion.value.noticingData) {
      currentStage.value = 'noticing';
    } else if (currentIndex.value < filteredQuestions.value.length - 1) {
      currentIndex.value++; checkAndSetInitialStage();
    } else {
      showSummary.value = true;
    }
  };

  const handleNoticingComplete = () => {
    if (currentIndex.value < filteredQuestions.value.length - 1) {
      currentIndex.value++; checkAndSetInitialStage();
    } else {
      showSummary.value = true;
    }
  };

  const restartGame = () => { currentIndex.value = 0; sessionLog.value = []; completedCount.value = 0; showSummary.value = false; checkAndSetInitialStage(); };

  const changeUnit = (newUnit: string) => {
    unitFilter.value = newUnit;
    currentIndex.value = 0;
    console.log(`[DEBUG changeUnit] newUnit=${newUnit}, unitFilter=${unitFilter.value}, currentIndex=0`);
    checkAndSetInitialStage();
  };

  // 在新題庫（經 unitFilter 過濾後）重新定位當前題目。
  // 找不到（被刪 / 移出單元）時，不得保留舊索引——舊索引會指向錯題或越界，被 currentQuestion 的 fallback 遮住。
  // 夾取到原位置（下一題頂替），最後一題被刪時退到新列表最後一題。
  const recalibrateCurrentIndex = (currentQId: string) => {
    const list = filteredQuestions.value;
    if (list.length === 0) { currentIndex.value = 0; return; }
    const newIdx = list.findIndex(q => q.id === currentQId);
    if (newIdx !== -1) { currentIndex.value = newIdx; return; }
    currentIndex.value = Math.min(currentIndex.value, list.length - 1);
  };

  const updateQuestionBank = async (updatedQuestions: QuestionData[]) => {
    // 記住當前顯示的題目 ID，以便在題庫更新後正確定位
    const currentQId = currentQuestion.value.id;
    // Normalize Firestore types (sentence_build, magnetic) to internal types
    questionBank.value = updatedQuestions.map(normalizeQuestionType);
    fixAntecedentNumbers();
    showSummary.value = false;

    // 在新的 filteredQuestions 中尋找相同題目的索引，而非沿用舊索引
    recalibrateCurrentIndex(currentQId);
    checkAndSetInitialStage();
    const success = await persistQuestionBank(updatedQuestions);
    if (!success) alert('注意：題庫已存在本機，但「雲端同步失敗」，請確認網路連線。');
  };

  const persistQuestionBank = async (questions: QuestionData[]) => {
    // 防呆 1：如果題庫是空的，絕對不允許寫入雲端！
    if (!questions || questions.length === 0) {
      console.warn('🚨 [Guard] 題庫為空，已攔截雲端覆蓋動作！');
      return false;
    }

    // 防呆 2：如果題庫只有 1 題，而且 ID 是 'q1'（系統預設假題），絕對不允許寫入！
    if (questions.length === 1 && questions[0].id === 'q1') {
      console.warn('🚨 [Guard] 偵測到只有預設題庫，已攔截雲端覆蓋動作！');
      return false;
    }

    // 防呆 3：如果正在寫入，但題目數量比雲端少很多，強制阻擋（可選）
    // (這部分可以先不加，避免誤擋正常的刪題操作)

    localStorage.setItem('custom_questions', JSON.stringify(questions));

    // 【設計變更】結束測驗時不自動寫入雲端題庫
    // 避免跨角色污染（學生端結束測驗不應該寫入老師的題庫）
    // 若需要儲存，請改為明確呼叫 saveQuestionsBatch 或使用後台「儲存題庫」按鈕

    // 僅將題目存在 localStorage 作為本地紀錄，不寫入雲端
    return true;
  };

  const handleBatchQuestionImport = async (questions: QuestionData[]) => {
    questionBank.value = questions.map(normalizeQuestionType);
    fixAntecedentNumbers();
    const success = await persistQuestionBank(questions);
    if (!success) alert('注意：批次題目已存在本機，但「雲端同步失敗」，請確認網路連線。');
  };

  const handleLocalSync = (updatedQuestions: QuestionData[]) => {
    const currentQId = currentQuestion.value.id;
    questionBank.value = updatedQuestions;
    // 同步後在新的 filteredQuestions 中重新定位；當前題被刪時夾到原位置（下一題頂替），不得保留越界舊索引
    recalibrateCurrentIndex(currentQId);
  };

  const handlePushQuestion = async (id: string, options?: { isTeacherAction?: boolean }) => {
    let targetQ = questionBank.value.find(q => q.id === id);

    if (!targetQ && currentTeacherId.value) {
      const freshQuestions = await CloudDatabase.fetchQuestions(currentTeacherId.value);
      if (freshQuestions) {
        // Normalize Firestore types for freshly fetched questions
        questionBank.value = freshQuestions.map(normalizeQuestionType);
        fixAntecedentNumbers();
        targetQ = questionBank.value.find(q => q.id === id);
      }
    }

    if (!targetQ) {
      console.error(`❌ [Student] 嚴重錯誤：無法載入推播的題目 ID: ${id}`);
      return;
    }

    // 
    // 學生端修復：當接收推播的題目時，確保單元過濾器與題目一致
    // 這可以避免 student currentIndex 相對於完整題庫，而 teacher currentIndex 相對於過濾後題庫
    // 導致的索引偏移問題（如 idx(student) = idx(teacher) + 2）
    //
    if (!options?.isTeacherAction && unitFilter.value === 'all' && targetQ.unit) {
      // 學生端預設為 'all'，接收新題目時切換到題目所屬單元
      unitFilter.value = targetQ.unit;
    } else if (!options?.isTeacherAction && unitFilter.value !== 'all' && targetQ.unit && targetQ.unit !== unitFilter.value) {
      // 學生端已設定單元，但與題目單元不同時，切換單元
      unitFilter.value = targetQ.unit;
    }
    // 對於老師主動派題，保持 unitFilter 不變，避免觸發單元重置行為
    const idx = filteredQuestions.value.findIndex(q => q.id === id);
    // Debug: trace index calculation
    console.log(`[DEBUG handlePushQuestion] id=${id}, isTeacherAction=${options?.isTeacherAction}, unitFilter=${unitFilter.value}, targetQ.unit=${targetQ.unit}, filteredQuestions.length=${filteredQuestions.value.length}, idx=${idx}`);
    if (idx !== -1) {
      currentIndex.value = idx;
      console.log(`[DEBUG handlePushQuestion] set currentIndex=${currentIndex.value}`);
      checkAndSetInitialStage();
      trackAnswering();

      if (targetQ.isTimed && targetQ.timeLimit) {
        setTimeout(() => { startTimer(targetQ.timeLimit!); }, 150);
      } else {
        clearTimer();
      }
      sendPush(targetQ, targetQ.timeLimit ? Date.now() + targetQ.timeLimit * 1000 : null);
    }
  };

  const handleAddTime = (seconds: number) => {
    addTime(seconds);
    const newEndTime = Date.now() + (timeLeft.value + seconds) * 1000;
    sendAddTime(newEndTime);
  };

  const handleTimeoutNext = () => { nextQuestion(); };

  return {
    currentIndex, currentStage, currentMode, questionBank, showSummary, completedCount, sessionLog,
    isClassMode, targetCount, presenceCompletedCount, timeLeft, isTimeUp, startTimer, addTime, clearTimer,
    trackCompleted, trackAnswering, sendPush, sendAddTime, currentQuestion, getEnabledStages, microQuestion,
    instructionText, fixAntecedentNumbers, checkAndSetInitialStage, handlePreviewSuccess, handleChunkWrongAnswer,
    handleInputSuccess, handleUnpack, handleSuccess, nextQuestion, handleNoticingComplete, restartGame,
    handleTimeoutNext, handlePushQuestion, handleAddTime, updateQuestionBank, persistQuestionBank,
    handleBatchQuestionImport, handleLocalSync,
    unitFilter, availableUnits, filteredQuestions, changeUnit,
    // 單元鎖定狀態機（限制單元優先於目前顯示單元）
    lockedUnit, isUnitLocked, lockUnit, unlockUnit, canPushQuestion, canPushWithCurrentDisplay, getLockedUnitBlockReason,
  };
}
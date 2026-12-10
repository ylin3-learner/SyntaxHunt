<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, watch } from 'vue';
import type { QuestionData, Chunk } from '../rules/types';
import { grammarChapters, getGrammarTopic } from '../rules/grammarTopics';
import { useClassroomSync } from '../composables/useClassroomSync';
import { autoChunk } from '../rules/autoChunk';
import { useQuestionForm } from '../composables/useQuestionForm';
import { parseMorphOptions } from '../utils/morphOptions';
import { splitGrammarSentenceManually as splitGrammarSentenceManuallyUtil } from '../utils/morphSentence';
import { compressImageToBase64 } from '../infrastructure/ImageService';
import { CloudDatabase } from '../services/CloudDatabase';

import QuestionFlow from './QuestionFlow.vue';
import QuestionListSidebar from './QuestionListSidebar.vue';
import QuestionEditor from './QuestionEditor.vue';
import GrammarQuestionForm from './forms/GrammarQuestionForm.vue';
import StandardQuestionForm from './forms/StandardQuestionForm.vue';
import QrCodeModal from './QrCodeModal.vue';

const props = defineProps<{
  currentQuestions: QuestionData[];
  roomCode?: string;
  // 單元鎖定狀態機（由 App.vue 提供，避免 composable 實例不一致）
  lockedUnit: string;
  isUnitLocked: boolean;
  canPushQuestion?: (question: QuestionData) => { allowed: boolean; reason?: string };
}>();
const emit = defineEmits<{
  (e: 'update', questions: QuestionData[]): void;
  (e: 'batch-import', questions: QuestionData[]): void;
  (e: 'sync-local', questions: QuestionData[]): void;
  (e: 'push', id: string, options?: { isTeacherAction?: boolean }): void;
  (e: 'close'): void;
  (e: 'lock-unit', unit: string): void;
  (e: 'unlock-unit'): void;
}>();

// ---- 列表與 UI 狀態 ----
const showQrModal = ref(false);
const showQuestionFlow = ref(false);
const localQuestions = ref<QuestionData[]>(JSON.parse(JSON.stringify(props.currentQuestions)));

// 單元鎖定狀態由 App.vue 的 useQuizFlow 統一管理，透過 props.lockedUnit 傳入
// 此處僅做 UI 層的雙向同步，避免 composable 實例不一致導致狀態分散
const unitFilter = ref<'all' | 'unclassified' | `unit:${string}`>('all');
const isSaving = ref(false);

const availableUnits = computed(() => [...new Set(
  localQuestions.value.map(q => typeof q.unit === 'string' ? q.unit.trim() : '').filter(Boolean)
)].sort((a, b) => a.localeCompare(b)));

const filteredQuestions = computed(() => {
  if (unitFilter.value === 'all') return localQuestions.value;
  if (unitFilter.value === 'unclassified') return localQuestions.value.filter(q => !q.unit?.trim());
  const selectedUnit = unitFilter.value.slice('unit:'.length);
  return localQuestions.value.filter(q => q.unit?.trim() === selectedUnit);
});

watch(() => props.currentQuestions, (newVal) => {
  if (localQuestions.value.length === 0 && newVal.length > 0) {
    localQuestions.value = JSON.parse(JSON.stringify(newVal));
  }
}, { deep: true });

// ---- Composable ----
const {
  form, errors,
  isQuestionsExpanded, isClassPanelExpanded,
  isClassModeToggle, targetCountInput,
  activeUploadTarget, uploadTarget,
  isEditing, topicsInSelectedChapter, selectedGrammarTopic,
  applyGrammarTopic, resetForm, saveQuestion
} = useQuestionForm(
  async (event: string, payload: any) => {
    if (event === 'save-question') {
      const editingId = form.value.editingId;
      if (editingId) {
        const idx = localQuestions.value.findIndex(q => q.id === editingId);
        if (idx !== -1) localQuestions.value[idx] = payload;
      } else {
        localQuestions.value.push(payload);
      }

      // ✅ 新增：同步儲存到雲端（新增 / 更新）
      // 確保學生端拉取題庫時能拿到老師最新的編輯結果
      const saved = editingId
        ? await CloudDatabase.updateQuestion(payload)
        : await CloudDatabase.addQuestion(payload);
      if (!saved) {
        alert('⚠️ 題目已存在本機，但「雲端儲存失敗」，請檢查網路連線。');
      }
    }
  },
  props
);

// 只需要 updateClassMode 與 sendResetProgress 來操作
const { updateClassMode, sendResetProgress, sendActiveUnit } = useClassroomSync();

// 初始化為 App.vue 傳入的 lockedUnit（已從 sessionStorage 恢復）
const activeUnitInput = ref(props.lockedUnit);

// 當 App.vue 的 lockedUnit 變化時（例如學生端同步或其他標籤頁操作），同步 UI
watch(() => props.lockedUnit, (newUnit) => {
  activeUnitInput.value = newUnit;
  unitFilter.value = newUnit === 'all' ? 'all' : `unit:${newUnit}`;
});

// 新增發布方法：透過 emit 通知 App.vue 執行單元鎖定狀態機
const handleLockUnit = () => {
  const targetUnit = activeUnitInput.value === 'all' ? 'all' : activeUnitInput.value;
  emit('lock-unit', targetUnit);
};

const handleShowQr = () => {
  showQrModal.value = true;
};

const handleModeChange = () => {
  updateClassMode(isClassModeToggle.value, targetCountInput.value);
};

const recommendedUiLabel = computed(() => {
  if (!selectedGrammarTopic.value) return '';
  return ({
    BUILD: 'BUILD 磁吸插槽', MORPH: 'MORPH 摺紙變形', REDUCE: 'REDUCE 碎紙機',
    MATRIX_GATE: 'MATRIX_GATE 特徵解鎖', PRAGMATIC_HP: 'PRAGMATIC_HP 語情血條',
    GRAVITY_SWITCH: 'GRAVITY_SWITCH 重力切換',
  } as Record<string, string>)[selectedGrammarTopic.value.defaultCanvasMode];
});

const isDistractorActive = (word: string) => form.value.distractorsInput.split(/[,，\s]+/).includes(word);
const toggleDistractor = (word: string) => {
  let current = form.value.distractorsInput.split(/[,，\s]+/).filter(Boolean);
  if (current.includes(word)) current = current.filter(w => w !== word);
  else current.push(word);
  form.value.distractorsInput = current.join(', ');
};

const handleChapterChange = () => {
  const firstTopic = topicsInSelectedChapter.value[0];
  if (firstTopic) applyGrammarTopic(firstTopic.id);
};

const handleCanvasModeChange = () => {
  // 保留空實作
};

const editQuestion = (q: QuestionData) => {
  showQuestionFlow.value = false;
  resetForm();
  form.value.editingId = q.id;
  form.value.questionType = q.type;
  form.value.unitName = q.unit || '';
  form.value.targetNoun = q.targetNoun;
  form.value.antecedentNumber = q.antecedent.number || 'singular';
  form.value.antecedentPerson = q.antecedent.person || 'person';
  form.value.imageUrl = q.imageUrl || '';
  form.value.speechRate = q.speechRate || 0.8;
  form.value.isTimedForm = !!q.isTimed;
  form.value.timeLimitForm = q.timeLimit || 60;
  form.value.tagsInput = q.tags?.join(', ') || '';
  form.value.enabledStages = q.enabledStages || ['input', 'macro', 'micro', 'pronunciation', 'noticing'];

  if (q.type === 'grammar') {
    const savedTopic = getGrammarTopic(q.grammarTopicId);
    form.value.selectedGrammarTopicId = savedTopic?.id ?? '';
    form.value.selectedChapter = savedTopic?.chapter ?? 0;
    form.value.editingGrammarTopicId = q.grammarTopicId;
    form.value.grammarConcept = q.concept || 'SENTENCE_PATTERN';
    form.value.uiMode = q.ui_mode || 'BUILD';
    form.value.grammarAnswer = (q.correctAnswer || []).join(' ');
    form.value.grammarChunks = JSON.parse(JSON.stringify(q.chunks || []));
    form.value.grammarSentence = form.value.grammarChunks.map(c => c.text).join(' ');
    form.value.selectedCanvasMode = q.canvas_mode ?? savedTopic?.defaultCanvasMode ?? 'BUILD';
    form.value.statusGap = q.pragmatic_target?.statusGap ?? q.status_gap ?? 1;
    form.value.npcLabel = q.pragmatic_target?.npcLabel ?? '';
  } else {
    form.value.questionMode = q.mode || 'build';
    form.value.relativeSentence = q.grammarFeature?.relative.label || '';
    form.value.prepositionSentence = q.grammarFeature?.preposition.label || '';
    form.value.keptTiles = q.chunks?.filter(c => c.isTargetKeep).map(c => c.text.replace(/[\[\]]/g, '')) || [];
    form.value.chunkZhInput = q.previewData?.chunkZh || '';
    form.value.chunkQuizInput = q.previewData?.quizOptions?.filter(o => !o.isCorrect).map(o => o.text).join(', ') || '';
    form.value.distractorImageUrl = q.inputData?.options.find(o => !o.isCorrect)?.image || '';
    form.value.correctLabel = q.inputData?.options.find(o => o.isCorrect)?.text || '';
    form.value.distractorLabel = q.inputData?.options.find(o => !o.isCorrect)?.text || '';
    if (q.contextCloze) {
      form.value.clozePrefix = q.contextCloze.prefix;
      form.value.clozeSuffix = q.contextCloze.suffix;
    }
    if (q.contrastData) {
      form.value.chineseSentence = q.contrastData.chineseSentence;
      form.value.chineseHighlight = q.contrastData.chineseHighlight;
      form.value.modifierImageUrl = q.contrastData.modifierImage;
      form.value.puzzleLayout = q.contrastData.layout || 'modifier-left';
    }
  }
};

const autoChunkGrammarSentence = () => {
  if (!form.value.grammarSentence.trim()) return;
  form.value.grammarChunks = autoChunk(form.value.grammarSentence, form.value.grammarConcept).map((c, i) => ({
    ...c, id: `${form.value.editingId || 'new'}-auto-${i}`
  }));
};
const splitGrammarSentenceManually = () => {
  const source = form.value.grammarSentence.trim();
  if (!source) return;
  const words = splitGrammarSentenceManuallyUtil(source);
  form.value.grammarChunks = words.map((text, i) => ({ id: `${form.value.editingId || 'new'}-manual-${i}`, text, draggable: true, can_morph: false }));
};
const updateMorphOptions = (id: string, value: string) => {
  const chunk = form.value.grammarChunks.find(c => c.id === id);
  if (!chunk) return;
  const options = parseMorphOptions(value);
  chunk.options = options; chunk.morph_options = options; chunk.current_index = Math.max(0, options.indexOf(chunk.text));
  // Sync back to localQuestions so dispatch saves the latest morph options
  syncMorphOptionsToLocal();
};

/** Sync the morph options from form state to localQuestions */
function syncMorphOptionsToLocal() {
  const editingId = form.value.editingId;
  if (!editingId) return;
  const qIdx = localQuestions.value.findIndex(q => q.id === editingId);
  if (qIdx !== -1) {
    // Sync morph options to the corresponding chunks in localQuestions
    form.value.grammarChunks.forEach((formChunk, chunkIdx) => {
      const localChunk = localQuestions.value[qIdx].chunks?.[chunkIdx];
      if (localChunk && (formChunk.options !== undefined || formChunk.morph_options !== undefined)) {
        if (formChunk.options !== undefined) {
          localChunk.options = formChunk.options;
        }
        if (formChunk.morph_options !== undefined) {
          localChunk.morph_options = formChunk.morph_options;
        }
      }
    });
  }
}
const updateChunkText = (id: string, value: string) => {
  const chunk = form.value.grammarChunks.find(c => c.id === id);
  if (chunk) chunk.text = value;
};
const handleMorphTargetToggle = (id: string, enabled: boolean) => {
  const chunk = form.value.grammarChunks.find(c => c.id === id);
  if (chunk) {
    chunk.can_morph = enabled;
    if (!enabled) { chunk.options = []; chunk.morph_options = []; chunk.current_index = 0; }
  }
};

// ---- 圖片上傳 ----
const fileInput = ref<HTMLInputElement | null>(null);
const distractorFileInput = ref<HTMLInputElement | null>(null);
const modifierFileInput = ref<HTMLInputElement | null>(null);

const triggerUpload = (target: 'noun' | 'distractor' | 'modifier') => {
  activeUploadTarget.value = target; uploadTarget.value = target;
  if (target === 'noun') fileInput.value?.click();
  else if (target === 'distractor') distractorFileInput.value?.click();
  else modifierFileInput.value?.click();
};

const handleFileChange = async (event: Event) => {
  const file = (event.target as HTMLInputElement).files?.[0];
  if (!file || !uploadTarget.value) return;
  try {
    const base64 = await compressImageToBase64(file);
    if (uploadTarget.value === 'noun') form.value.imageUrl = base64;
    else if (uploadTarget.value === 'distractor') form.value.distractorImageUrl = base64;
    else form.value.modifierImageUrl = base64;
  } catch (err: any) { alert(err.message); }
  activeUploadTarget.value = null;
};

const handlePaste = async (event: ClipboardEvent) => {
  const items = event.clipboardData?.items;
  if (!items || !activeUploadTarget.value) return;
  for (const item of items) {
    if (item.type.indexOf('image') !== -1) {
      const file = item.getAsFile();
      if (file) {
        try {
          const base64 = await compressImageToBase64(file);
          if (activeUploadTarget.value === 'noun') form.value.imageUrl = base64;
          else if (activeUploadTarget.value === 'distractor') form.value.distractorImageUrl = base64;
          else form.value.modifierImageUrl = base64;
        } catch (err: any) { alert(err.message); }
        event.preventDefault();
        break;
      }
    }
  }
};
onMounted(() => window.addEventListener('paste', handlePaste));
onUnmounted(() => window.removeEventListener('paste', handlePaste));

// ---- 列表與題目操作 ----
const deleteQuestion = async (id: string) => {
  if (!confirm('確定要刪除這道題目嗎？')) return;
  // 先軟刪除雲端（is_deleted=true）：學生端 fetchQuestions 已過濾已刪題，
  // 否則刪除只改本機、派送時舊題會被拉回，索引與題數持續漂移。
  const deleted = await CloudDatabase.deleteQuestion(id);
  if (!deleted) {
    alert('⚠️ 題目雲端刪除失敗，已保留本機題目，請檢查網路連線後再試。');
    return;
  }
  localQuestions.value = localQuestions.value.filter(q => q.id !== id);
  if (form.value.editingId === id) resetForm();
  // 同步 App 題庫並重定位索引，讓老師端單元題數與題號即時更新
  emit('sync-local', localQuestions.value);
};
const handleSaveAndPush = async (id: string) => {
  console.log('🚀 [Teacher] 準備派送題目，ID:', id);
  console.log('🚀 [Teacher] 本地題庫目前有幾題:', localQuestions.value.length);

  const targetQ = localQuestions.value.find(q => q.id === id);
  if (targetQ) {
    // 🔒 限制單元優先於目前顯示單元：限制單元存在時，先比對目前列表顯示的單元，
    // 未切齊就直接阻擋並提示目前限制為何；顯示單元切齊後才檢查題目本身所屬單元。
    const currentDisplayUnit = unitFilter.value === 'all'
      ? '全部單元'
      : unitFilter.value === 'unclassified'
        ? '未分類'
        : unitFilter.value.slice('unit:'.length);
    const lockedUnitName = props.lockedUnit !== 'all' ? props.lockedUnit : null;
    if (lockedUnitName && currentDisplayUnit !== lockedUnitName) {
      alert(`⚠️ 無法派送：目前限制單元為「${lockedUnitName}」，目前顯示單元為「${currentDisplayUnit}」\n請先將列表顯示單元切換為「${lockedUnitName}」後再派送。`);
      return;
    }

    if (props.canPushQuestion) {
      const check = props.canPushQuestion(targetQ);
      if (!check.allowed) {
        alert(`⚠️ 無法派送：${check.reason}`);
        return;
      }
    }

    // ✅ 風險 3 修復：派送前「一律」先將該題寫入雲端（不依賴 editingId）
    // 避免「先點儲存、馬上點派送」的競態條件：儲存是非同步 emit，
    // 若派送搶在雲端寫入前完成，學生端會拉到舊資料
    console.log('💾 [Teacher] 派送前先儲存題目到雲端...');
    const saved = await CloudDatabase.updateQuestion(targetQ);
    if (!saved) {
      alert('⚠️ 題目雲端儲存失敗，派送已中止。');
      return;
    }
    console.log('✅ [Teacher] 題目已儲存到雲端。');
  }

  if (form.value.editingId === id) resetForm();

  // 【設計變更】派送只更新 classroom_state，不觸動 questions 表
  // 這樣一來，即便本地題庫資料不完整，也不會誤刪雲端題庫
  console.log('☁️ [Teacher] 發送當前題目到教室...');
  const success = await CloudDatabase.pushQuestionToClassroom({
    classroomId: props.roomCode || '',
    questionId: id,
  });

  if (!success) {
    alert('⚠️ 派送失敗，請檢查網路連線後再嘗試。');
    return;
  }

  // 確保派送成功後，才更新本地狀態並發送廣播
  emit('sync-local', localQuestions.value);
  emit('push', id, { isTeacherAction: true });
  console.log('🚀 [Teacher] 已派送題目並發出廣播！');
};
const saveAllAndClose = async () => {
  if (localQuestions.value.length === 0) { alert('題庫不能為空'); return; }
  if (isSaving.value) return;
  
  isSaving.value = true;
  try {
    // 使用 Promise.race 避免網路卡死無限等待，最多等 3 秒
    await Promise.race([
      CloudDatabase.saveQuestionsBatch(localQuestions.value),
      new Promise(resolve => setTimeout(resolve, 3000))
    ]);
  } catch (e) {
    console.warn('背景儲存失敗或超時，但允許進入教室', e);
  } finally {
    isSaving.value = false;
    emit('update', localQuestions.value); 
    emit('close');
  }
};
const handleQuestionReorder = (qs: QuestionData[]) => { localQuestions.value = qs; };
const handleBatchImport = (qs: QuestionData[], unit: string) => {
  localQuestions.value = qs; unitFilter.value = unit ? `unit:${unit}` : 'unclassified'; emit('batch-import', qs);
};
const startQuestionInUnit = (unit: string) => {
  showQuestionFlow.value = false;
  resetForm();
  form.value.unitName = unit;
  // 新增：debug logging 以追蹤單元決策流程
  console.log(`[DEBUG] 選擇單元：${unit === 'all' ? '全部' : unit}，重置表單並準備新增題目`);
};
const openQuestionEdit = (id: string) => { const q = localQuestions.value.find(i => i.id === id); if (q) editQuestion(q); };
</script>

<template>
  <Teleport to="body">
    <QuestionFlow v-if="showQuestionFlow" :questions="localQuestions" :selected-id="form.editingId"
      @reorder="handleQuestionReorder" @edit="openQuestionEdit" @batch-import="handleBatchImport"
      @create-question-in-unit="startQuestionInUnit" @back="showQuestionFlow = false" />

    <div v-else class="admin-modal">
      <div class="admin-layout">
        <!-- 將 props.roomCode 傳給 Sidebar -->
        <QuestionListSidebar v-model:unit-filter="unitFilter" v-model:is-class-panel-expanded="isClassPanelExpanded"
          v-model:is-questions-expanded="isQuestionsExpanded" v-model:is-class-mode-toggle="isClassModeToggle"
          v-model:target-count-input="targetCountInput" v-model:active-unit-input="activeUnitInput"
          :questions="localQuestions" :filtered-questions="filteredQuestions" :available-units="availableUnits"
          :editing-id="form.editingId" :room-code="props.roomCode" :is-saving="isSaving"
          @open-flow="showQuestionFlow = true"
          @mode-change="handleModeChange" @reset-progress="sendResetProgress" @edit="editQuestion"
          @push="handleSaveAndPush" @delete="deleteQuestion" @new-question="resetForm" @save-close="saveAllAndClose"
          @show-qr="handleShowQr" @lock-unit="handleLockUnit" />

        <QuestionEditor :title="isEditing ? '✏️ 編輯題目' : '🆕 新增題目'" :question-type="form.questionType"
          @update:question-type="form.questionType = $event">
          <div class="form-group">
            <label for="question-unit">單元名稱</label>
            <input id="question-unit" v-model="form.unitName" type="text" placeholder="例如：Unit 1" />
          </div>

          <GrammarQuestionForm v-if="form.questionType === 'grammar'" :form="form" :errors="errors"
            :topicsInSelectedChapter="topicsInSelectedChapter" :selectedGrammarTopic="selectedGrammarTopic"
            :recommendedUiLabel="recommendedUiLabel" :handleChapterChange="handleChapterChange"
            :applyGrammarTopic="applyGrammarTopic" :autoChunkGrammarSentence="autoChunkGrammarSentence"
            :splitGrammarSentenceManually="splitGrammarSentenceManually" :updateChunkText="updateChunkText"
            :handleMorphTargetToggle="handleMorphTargetToggle" :updateMorphOptions="updateMorphOptions"
            :handleCanvasModeChange="handleCanvasModeChange" />

          <StandardQuestionForm v-else :form="form" :activeUploadTarget="activeUploadTarget"
            :triggerUpload="triggerUpload" :handleFileChange="handleFileChange" :toggleDistractor="toggleDistractor"
            :isDistractorActive="isDistractorActive" @update:activeUploadTarget="activeUploadTarget = $event" />

          <template #footer>
            <button v-if="isEditing" class="btn-cancel" @click="resetForm">取消</button>
            <button class="btn-save" @click="saveQuestion">{{ isEditing ? '💾 儲存修改' : '✨ 加入題庫' }}</button>
          </template>
        </QuestionEditor>
      </div>
    </div>

    <!-- QR Modal，使用 props.roomCode -->
    <QrCodeModal :is-open="showQrModal" :room-code="props.roomCode || ''" @close="showQrModal = false" />

    <input ref="fileInput" type="file" accept="image/*" style="display: none" @change="handleFileChange" />
    <input ref="distractorFileInput" type="file" accept="image/*" style="display: none" @change="handleFileChange" />
    <input ref="modifierFileInput" type="file" accept="image/*" style="display: none" @change="handleFileChange" />
  </Teleport>
</template>

<style scoped>
/* 保持不變 */
.admin-modal {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  width: 100vw;
  height: 100vh;
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  justify-content: center;
  align-items: center;
  z-index: 9999;
  backdrop-filter: blur(4px);
  padding: 2vh 2vw;
  box-sizing: border-box;
}

.admin-layout {
  display: flex;
  width: 100%;
  /* 改為 100% 搭配外層 padding */
  max-width: 1600px;
  /* 最大寬度放寬到 1600px */
  height: 100%;
  /* 高度改為 100% */
  max-height: 1000px;
  /* 高度上限 */
  width: 90vw;
  max-width: 1440px;
  height: 85vh;
  background: #ffffff;
  border-radius: 24px;
  overflow: hidden;
  box-shadow: 0 24px 48px rgba(0, 0, 0, 0.2);
  animation: popIn 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275);
  box-sizing: border-box;
  /* 關鍵：防止 padding 撐大容器 */
}

@keyframes popIn {
  0% {
    transform: scale(0.95);
    opacity: 0;
  }

  100% {
    transform: scale(1);
    opacity: 1;
  }
}

.form-group {
  margin-bottom: 24px;
  display: flex;
  flex-direction: column;
}

.form-group label {
  font-weight: bold;
  margin-bottom: 10px;
  color: #555;
  font-size: 0.95rem;
}

.form-group input[type="text"] {
  padding: 14px;
  border: 2px solid #e5e5e5;
  border-radius: 12px;
  font-size: 1.05rem;
  outline: none;
  transition: border 0.2s;
  background: #fafafa;
  width: 100%;
  box-sizing: border-box;
}

.form-group input[type="text"]:focus {
  border-color: #1cb0f6;
  background: #ffffff;
  box-shadow: 0 0 0 4px rgba(28, 176, 246, 0.1);
}

.btn-cancel {
  background: #ffffff;
  border: 2px solid #e5e5e5;
  padding: 12px 24px;
  border-radius: 12px;
  font-weight: bold;
  cursor: pointer;
  color: #777;
}

.btn-cancel:hover {
  background: #f0f0f0;
}

.btn-save {
  background: #58cc02;
  border: none;
  border-bottom: 4px solid #46a302;
  padding: 12px 32px;
  border-radius: 12px;
  font-weight: bold;
  color: white;
  cursor: pointer;
  font-size: 1rem;
  transition: all 0.1s;
}

.btn-save:active {
  border-bottom-width: 0;
  transform: translateY(4px);
}

@media (max-width: 760px) {
  .admin-layout {
    width: 96vw;
    height: 94vh;
    flex-direction: column;
  }
}

@media (max-width: 500px) {
  .admin-layout {
    width: 100vw;
    height: 100vh;
    height: 100dvh;
    border-radius: 0;
  }
}
</style>

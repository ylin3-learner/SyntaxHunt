import { Ref, ref } from 'vue'; // 新增 ref
import { useQuizFlow } from './useQuizFlow';
import { CloudDatabase } from '../services/CloudDatabase';
import { currentTeacherId } from './useClassroomSync';
import type { QuestionData } from '../rules/types';

export function useRealtimeSync(
    quizFlow: ReturnType<typeof useQuizFlow>,
    realtimeNotice: Ref<string>
) {
    const {
        isClassMode, targetCount, currentQuestion, currentIndex, questionBank,
        checkAndSetInitialStage, trackAnswering, presenceCompletedCount,
        startTimer, clearTimer, changeUnit, fixAntecedentNumbers, filteredQuestions // 解構出 changeUnit、filteredQuestions
    } = quizFlow;

    const lockedUnit = ref<string>('all'); // 新增：紀錄目前被鎖定的單元

    // 改為 async 以支援非同步拉取題庫
    const handleRealtimeEvent = async (event: string, payload: any) => {
        if (event === 'REALTIME_STATUS') {
            realtimeNotice.value = payload.status === 'SUBSCRIBED' ? '' : '班級同步連線中斷；目前題目仍可繼續作答，連線恢復後會自動同步。';
        }
        if (event === 'SYNC_ERROR') {
            realtimeNotice.value = '班級同步暫時無法使用；本機作答仍可繼續。';
            const errorMsg = payload.message?.message || JSON.stringify(payload.message) || '未知錯誤';
            console.error('班級同步錯誤:', errorMsg);
        }
        if (event === 'SYNC_STATE') {
            if (payload.isClassMode !== undefined) isClassMode.value = payload.isClassMode;
            if (payload.targetCount !== undefined) targetCount.value = payload.targetCount;

            // 處理單元鎖定
            // 👇 正規化：null/undefined/'' 一律視為 'all'，避免 lockedUnit 變成 null 導致 UI 卡死
            const effectiveUnit = payload.activeUnit?.trim() || 'all';
            if (effectiveUnit !== lockedUnit.value) {
                lockedUnit.value = effectiveUnit;
                changeUnit(effectiveUnit); // 強制學生切換過去
            }

            const targetId = payload.id;
            const targetEndTime = payload.timerEndTime;

            if (targetId) {
                const isSameQuestion = currentQuestion.value?.id === targetId;

                    if (isSameQuestion && currentTeacherId.value) {
                    // ✅ 相同題目 ID 重推：只拉取「單一題目」，避免 Read Storm
                    console.log(`📡 [Realtime] 相同題目 ${targetId} 重推，僅拉取單題...`);
                    const freshQ = await CloudDatabase.fetchQuestionById(targetId, currentTeacherId.value);
                    if (freshQ) {
                        const idx = questionBank.value.findIndex(q => q.id === targetId);
                        if (idx !== -1) {
                            questionBank.value[idx] = freshQ;
                            questionBank.value = [...questionBank.value]; // 觸發 reactivity
                        }
                        // 同步更新 currentIndex 到 filteredQuestions 中的正確位置
                        const filteredIdx = filteredQuestions.value.findIndex((q: QuestionData) => q.id === targetId);
                        console.log(`[DEBUG Realtime] same question targetId=${targetId}, filteredIdx=${filteredIdx}`);
                        if (filteredIdx !== -1) {
                            currentIndex.value = filteredIdx;
                            console.log(`[DEBUG Realtime] set currentIndex=${currentIndex.value} (same question)`);
                            // 僅在有單元變更時才重置 stage，避免無 reason 重置學生作答進度
                            if (payload.activeUnit) {
                                checkAndSetInitialStage();
                                trackAnswering();
                            }
                        }
                    } else {
                        // 風險 4：拉取失敗時給予溫和提示，不讓畫面變空白
                        realtimeNotice.value = '連線不穩，暫時無法更新題目，請重新整理頁面。';
                    }
                } else {
                    // ✅ 不同題目 ID（或首次推播）：全量拉取題庫
                    let targetQ = questionBank.value.find(q => q.id === targetId);

                    if (currentTeacherId.value) {
                        console.log(`📡 [Realtime] 重新拉取題庫以確保資料最新 (target: ${targetId})...`);
                        const freshQuestions = await CloudDatabase.fetchQuestions(currentTeacherId.value);
                        if (freshQuestions) {
                            questionBank.value = freshQuestions;
                            fixAntecedentNumbers();
                            targetQ = freshQuestions.find(q => q.id === targetId);
                            console.log(`📡 [Realtime] 雲端拉取完成，重新尋找結果:`, targetQ ? '找到了' : '還是找不到');
                        } else {
                            realtimeNotice.value = '連線不穩，暫時無法更新題目，請重新整理頁面。';
                        }
                    }

                    if (targetQ) {
                        // 修復：使用 filteredQuestions 而非 questionBank，確保與老師端索引一致
                        const idx = filteredQuestions.value.findIndex((q: QuestionData) => q.id === targetId);
                        console.log(`[DEBUG Realtime] targetId=${targetId}, filteredQuestions.length=${filteredQuestions.value.length}, idx=${idx}`);
                        if (idx !== -1) {
                            currentIndex.value = idx;
                            console.log(`[DEBUG Realtime] set currentIndex=${currentIndex.value}`);
                            checkAndSetInitialStage();
                            trackAnswering();
                        }
                    } else {
                        console.error(`❌ [Realtime] 嚴重錯誤：無法載入推播的題目 ID: ${targetId}`);
                    }
                }
            }

            if (targetEndTime) {
                const remaining = Math.max(0, Math.floor((targetEndTime - Date.now()) / 1000));
                if (currentQuestion.value) {
                    currentQuestion.value.isTimed = true;
                    currentQuestion.value.timeLimit = remaining;
                }
                startTimer(remaining);
            } else {
                clearTimer();
            }
        }
        if (event === 'PRESENCE_SYNC') {
            presenceCompletedCount.value = payload.completedCount;
        }
        if (event === 'RESET_PROGRESS') {
            trackAnswering();
        }
    };

    return { handleRealtimeEvent, lockedUnit }; // 回傳 lockedUnit
}
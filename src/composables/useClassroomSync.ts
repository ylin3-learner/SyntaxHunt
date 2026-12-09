import { ref } from 'vue';
import { supabase } from '../services/supabaseClient';
import type { RealtimeChannel } from '@supabase/supabase-js';

let channel: RealtimeChannel | null = null;
let reportSyncError: ((message: string) => void) | null = null;
let reportPresenceError: ((message: string) => void) | null = null;
let lastPresenceKey = '';
let presenceRetryTimer: ReturnType<typeof setTimeout> | null = null;
let presenceGeneration = 0;

export const PRESENCE_RETRY_DELAY_MS = 1000;
export const PRESENCE_MAX_RETRIES = 1;

/** 純函式：建立 presence 去重 key，讓測試不依賴 SDK 發送細節。 */
export function presenceKey(status: 'completed' | 'answering', seatCode?: string): string {
    return `${status}:${seatCode || ''}`;
}

function clearPresenceRetry() {
    if (presenceRetryTimer) {
        clearTimeout(presenceRetryTimer);
        presenceRetryTimer = null;
    }
    presenceGeneration += 1;
}

function isChannelJoined(candidate: RealtimeChannel | null): boolean {
    return candidate?.state === 'joined';
}

export const currentRoomCode = ref('');
// 關鍵：確保這行在最外層，與 currentRoomCode 同級
export const currentTeacherId = ref('');

export function useClassroomSync() {
    const joinRoom = (
        onReceive: (event: string, payload: any) => void,
        teacherId: string,
        studentId: string = 'anonymous'
    ) => {
        // 記錄 teacherId
        currentTeacherId.value = teacherId;
        reportSyncError = (message) => onReceive('SYNC_ERROR', { message });
        reportPresenceError = (message) => onReceive('PRESENCE_ERROR', { message });
        clearPresenceRetry();
        lastPresenceKey = '';

        if (channel) {
            supabase.removeChannel(channel);
            channel = null;
        }

        const channelName = `classroom_sync_${teacherId}`;

        channel = supabase.channel(channelName, {
            config: { presence: { key: studentId } },
        })
            .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'classroom_state' }, (payload) => {
                const newState = payload.new;

                console.log('📡 [Student] 收到 Realtime 資料庫變更！', {
                    newQuestionId: newState.current_question_id,
                    timerEndTime: newState.timer_end_time,
                });

                onReceive('SYNC_STATE', {
                    id: newState.current_question_id,
                    timerEndTime: newState.timer_end_time,
                    isClassMode: newState.is_class_mode,
                    targetCount: newState.target_count,
                    activeUnit: newState.active_unit
                });
            })
            .on('broadcast', { event: 'RESET_PROGRESS' }, () => {
                onReceive('RESET_PROGRESS', {});
            })
            .on('presence', { event: 'sync' }, () => {
                const presenceState = channel?.presenceState() || {};
                const students = Object.entries(presenceState).flatMap(([key, presences]) =>
                    presences.map((p: any) => ({
                        id: key,
                        status: p.status,
                        seatCode: p.seatCode || '未分配'
                    }))
                );
                const completedCount = students.filter(s => s.status === 'completed').length;
                onReceive('PRESENCE_SYNC', { completedCount, students });
            })
            .subscribe(async (status) => {
                console.log(`[Realtime] Channel status:`, status);
                onReceive('REALTIME_STATUS', { status });
                if (status === 'SUBSCRIBED') {
                    const activeChannel = channel;
                    if (!activeChannel) return;
                    try {
                        // Presence 僅為輔助上報；失敗不可阻斷 classroom_state 的主同步拉取。
                        try {
                            const trackStatus = await activeChannel.track({ status: 'answering' });
                            if (trackStatus === 'ok') {
                                lastPresenceKey = presenceKey('answering');
                            } else {
                                console.warn(`[Realtime] 初始 presence 上報未完成：${trackStatus}（不影響主同步）`);
                                reportPresenceError?.(`Presence 更新失敗：${trackStatus}`);
                            }
                        } catch (presenceError) {
                            const message = presenceError instanceof Error ? presenceError.message : String(presenceError);
                            console.warn('[Realtime] 初始 presence 上報異常（不影響主同步）:', presenceError);
                            reportPresenceError?.(message);
                        }
                        const { data, error } = await supabase
                            .from('classroom_state')
                            .select('*')
                            .eq('teacher_id', teacherId)
                            .maybeSingle();
                        if (error) throw error;
                        if (data) {
                            onReceive('SYNC_STATE', {
                                id: data.current_question_id,
                                timerEndTime: data.timer_end_time,
                                isClassMode: data.is_class_mode,
                                targetCount: data.target_count,
                                activeUnit: data.active_unit
                            });
                            if (data.room_code) currentRoomCode.value = data.room_code;
                        }
                    } catch (error) {
                        const message = error instanceof Error ? error.message : String(error);
                        console.error('Realtime 同步初始化失敗:', error);
                        onReceive('SYNC_ERROR', { message });
                    }
                }
            });
    };

    const trackPresence = async (
        status: 'completed' | 'answering',
        seatCode?: string,
        retryAttempt = 0
    ): Promise<void> => {
        const activeChannel = channel;
        if (!activeChannel || !isChannelJoined(activeChannel)) return;

        const key = presenceKey(status, seatCode);
        if (retryAttempt === 0 && key === lastPresenceKey) return;

        const payload: any = { status };
        if (seatCode) payload.seatCode = seatCode;

        try {
            const result = await activeChannel.track(payload);
            if (result !== 'ok') throw new Error(`Presence 更新失敗：${result}`);
            if (channel === activeChannel) {
                lastPresenceKey = key;
                clearPresenceRetry();
            }
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            console.warn('Realtime Presence 更新失敗:', error);

            if (retryAttempt < PRESENCE_MAX_RETRIES) {
                // Presence 是 latest-state-wins：新的失敗排程取代舊的待重試，避免重複重送。
                if (presenceRetryTimer) {
                    clearTimeout(presenceRetryTimer);
                    presenceRetryTimer = null;
                }
                presenceGeneration += 1;
                const generation = presenceGeneration;
                presenceRetryTimer = setTimeout(() => {
                    presenceRetryTimer = null;
                    if (generation !== presenceGeneration || channel !== activeChannel) return;
                    void trackPresence(status, seatCode, retryAttempt + 1);
                }, PRESENCE_RETRY_DELAY_MS);
                return;
            }

            // Presence 為輔助通道：只發可恢復的 PRESENCE_ERROR，絕不升級為全域 SYNC_ERROR。
            if (channel === activeChannel) reportPresenceError?.(message);
        }
    };

    const trackCompleted = (seatCode?: string) => trackPresence('completed', seatCode);
    const trackAnswering = (seatCode?: string) => trackPresence('answering', seatCode);

    const sendResetProgress = () => {
        if (channel) {
            channel.send({ type: 'broadcast', event: 'RESET_PROGRESS' });
        }
    };

    const sendPush = async (q: any, endTime: number | null) => {
        console.log('📡 [Teacher] 正在呼叫 Edge Function (teacher-action)...', { id: q.id, endTime });
        const { data, error } = await supabase.functions.invoke('teacher-action', {
            body: { action: 'PUSH_QUESTION', payload: { questionId: q.id, timerEndTime: endTime } }
        });

        if (error) {
            console.error('❌ [Teacher] Edge Function 呼叫失敗:', error);
        } else {
            console.log('✅ [Teacher] Edge Function 呼叫成功，回應:', data);
        }

        if (data?.roomCode) currentRoomCode.value = data.roomCode;
        return data?.roomCode;
    };

    const sendAddTime = async (newEndTime: number) => {
        await supabase.functions.invoke('teacher-action', {
            body: { action: 'ADD_TIME', payload: { newEndTime } }
        });
    };

    const updateClassMode = async (isClassMode: boolean, targetCount: number) => {
        const { data } = await supabase.functions.invoke('teacher-action', {
            body: { action: 'UPDATE_SETTINGS', payload: { isClassMode, targetCount } }
        });
        if (data?.roomCode) currentRoomCode.value = data.roomCode;
        return data?.roomCode;
    };

    const sendActiveUnit = async (unit: string) => {
        try {
            const { data, error } = await supabase.functions.invoke('teacher-action', {
                body: { action: 'SET_ACTIVE_UNIT', payload: { unit } }
            })
            if (error) {
                console.error('❌ [ClassroomSync] SET_ACTIVE_UNIT 呼叫失敗:', error.message);
                // 即使失敗也不中斷，但記錄錯誤供排查
                return { error: error.message };
            }
            // ✅ 成功：同步本地狀態，確保 UI 與 DB 一致
            // 更新此處的 lockedUnit 會傳播到 App.vue 的 header，也會寫入 sessionStorage (TeacherAdmin)
            // 這裡我們透過 postMessage 或 global 讓 App.vue 知曉（簡單做法：直接回傳成功訊息）
            return { success: true, data };
        } catch (err: any) {
            console.error('❌ [ClassroomSync] SET_ACTIVE_UNIT 呼叫異常:', err.message);
            return { error: err.message };
        }
    };

    const findTeacherByRoomCode = async (code: string) => {
        try {
            const { data, error } = await supabase
                .from('classroom_state')
                .select('teacher_id')
                .eq('room_code', code.toUpperCase())
                .maybeSingle();

            if (error || !data) return null;
            return data.teacher_id;
        } catch (err) {
            return null;
        }
    };

    // 老師登入後以自己的 teacher_id 查自己的 room_code（room 在首次推送時由 Edge Function 建立）；
    // 查得到時同步寫入 currentRoomCode，讓 QrCodeModal 立即可用正確的班級碼。
    const findRoomCodeByTeacherId = async (teacherId: string) => {
        if (!teacherId) return null;
        try {
            const { data, error } = await supabase
                .from('classroom_state')
                .select('room_code')
                .eq('teacher_id', teacherId)
                .maybeSingle();

            if (error || !data?.room_code) return null;
            currentRoomCode.value = data.room_code;
            return data.room_code as string;
        } catch (err) {
            return null;
        }
    };

    const leaveRoom = () => {
        clearPresenceRetry();
        lastPresenceKey = '';
        if (channel) { supabase.removeChannel(channel); channel = null; }
        reportSyncError = null;
        reportPresenceError = null;
    };

    return {
        joinRoom,
        trackCompleted,
        trackAnswering,
        sendResetProgress,
        currentRoomCode,
        sendPush,
        sendAddTime,
        updateClassMode,
        sendActiveUnit,
        leaveRoom,
        findTeacherByRoomCode,
        findRoomCodeByTeacherId
    };
}
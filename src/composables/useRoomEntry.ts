import { ref, computed } from 'vue';
import type { Ref } from 'vue';
import { useClassroomSync, currentRoomCode } from './useClassroomSync';

export const normalizeRoomCode = (code: string | null | undefined) => (code ?? '').trim().toUpperCase();

export interface RoomResolutionInput {
  /** 已登入老師的身分（未登入為 ''）。Room code 是老師專屬：先判定此身分，再談房間。 */
  authedTeacherId: string;
  urlRoom: string | null | undefined;
  savedTeacherId: string | null | undefined;
  savedRoomCode: string | null | undefined;
}

export type RoomResolutionAction =
  | { action: 'join-url'; roomCode: string }
  | { action: 'join-saved'; teacherId: string; roomCode: string }
  | { action: 'teacher-own-room'; teacherId: string; roomCode: string }
  | { action: 'teacher-needs-room'; teacherId: string }
  | { action: 'student-local' };

/**
 * 身分優先的房間解析（純函式）：
 * 1) 已登入老師：URL room > 該老師已存房間（savedTeacherId === authedTeacherId）> 需查詢 backend 房間。
 * 2) 未登入學生：URL room > 已存房間 > 直接本地練習（不再無條件彈輸入框）。
 */
export function resolveRoomIdentity(input: RoomResolutionInput): RoomResolutionAction {
  const authedTeacherId = (input.authedTeacherId ?? '').trim();
  const urlRoom = normalizeRoomCode(input.urlRoom);
  const savedTeacherId = (input.savedTeacherId ?? '').trim();
  const savedRoomCode = normalizeRoomCode(input.savedRoomCode);

  if (authedTeacherId) {
    if (urlRoom) return { action: 'join-url', roomCode: urlRoom };
    if (savedTeacherId === authedTeacherId && savedRoomCode && savedRoomCode !== 'PUBLIC_ROOM') {
      return { action: 'teacher-own-room', teacherId: authedTeacherId, roomCode: savedRoomCode };
    }
    return { action: 'teacher-needs-room', teacherId: authedTeacherId };
  }

  if (urlRoom) return { action: 'join-url', roomCode: urlRoom };
  if (savedTeacherId && savedTeacherId !== 'public_room' && savedRoomCode) {
    return { action: 'join-saved', teacherId: savedTeacherId, roomCode: savedRoomCode };
  }
  return { action: 'student-local' };
}

export function useRoomEntry() {
  const roomCodeInput = ref('');
  const joinError = ref('');
  const isJoining = ref(false);
  const showRoomEntry = ref(false);
  const { findTeacherByRoomCode, findRoomCodeByTeacherId, joinRoom, leaveRoom } = useClassroomSync();
  const hasActiveRoom = computed(() => Boolean(currentRoomCode.value));

  const handleJoinRoom = async (
    code: string,
    currentTeacherIdRef: Ref<string>,
    studentId: string,
    handleRealtimeEvent: (event: string, payload: any) => void
  ) => {
    const roomCode = normalizeRoomCode(code);
    if (isJoining.value) return null;
    if (!roomCode) {
      joinError.value = '請輸入班級代碼。';
      return null;
    }
    isJoining.value = true;
    joinError.value = '';
    try {
      const teacherId = await findTeacherByRoomCode(roomCode);
      if (!teacherId || teacherId === 'public_room') {
        joinError.value = '找不到該班級代碼，請確認後重新輸入。';
        return null;
      }
      // 冪等：已在同一房間（如登入後以老師身分重新解析時）不重建 Realtime channel，
      // 避免 removeChannel + 重新 subscribe 遺失後續 broadcast（顯示端同步會斷裂）。
      if (currentRoomCode.value === roomCode && currentTeacherIdRef.value === teacherId) {
        return teacherId;
      }
      currentTeacherIdRef.value = teacherId;
      sessionStorage.setItem('teacher_id', teacherId);
      sessionStorage.setItem('room_code', roomCode);
      currentRoomCode.value = roomCode;
      roomCodeInput.value = roomCode;
      const url = new URL(window.location.href);
      url.searchParams.set('room', roomCode);
      window.history.replaceState(window.history.state, '', url);
      joinRoom(handleRealtimeEvent, teacherId, studentId);
      showRoomEntry.value = false;
      return teacherId;
    } finally {
      isJoining.value = false;
    }
  };

  const joinSavedRoom = (
    teacherId: string,
    roomCode: string,
    currentTeacherIdRef: Ref<string>,
    studentId: string,
    handleRealtimeEvent: (event: string, payload: any) => void
  ) => {
    currentTeacherIdRef.value = teacherId;
    currentRoomCode.value = roomCode;
    roomCodeInput.value = roomCode;
    joinRoom(handleRealtimeEvent, teacherId, studentId);
    showRoomEntry.value = false;
    return teacherId;
  };

  /**
   * 身分感知初始化：
   * - 老師（authedTeacherId 非空）：以登入身分解析自己的房間（URL room > 已存房間 > 查 backend），
   *   永不彈輸入框；查不到房間時回傳該老師 ID 並由 App 載入其題庫（房間於首次推送時由 Edge Function 建立）。
   * - 學生：URL room 或已存房間才自動加入；否則直接回傳 null 進本地練習（showRoomEntry 不彈出）。
   */
  const initializeRoom = async (
    currentTeacherIdRef: Ref<string>,
    studentId: string,
    handleRealtimeEvent: (event: string, payload: any) => void,
    authedTeacherId = ''
  ) => {
    const savedTeacherId = sessionStorage.getItem('teacher_id') || '';
    const savedRoomCode = sessionStorage.getItem('room_code') || '';
    const roomFromUrl = normalizeRoomCode(new URLSearchParams(window.location.search).get('room'));
    roomCodeInput.value = roomFromUrl || savedRoomCode;

    const resolution = resolveRoomIdentity({ authedTeacherId, urlRoom: roomFromUrl, savedTeacherId, savedRoomCode });

    switch (resolution.action) {
      case 'join-url':
        return handleJoinRoom(resolution.roomCode, currentTeacherIdRef, studentId, handleRealtimeEvent);
      case 'join-saved':
      case 'teacher-own-room':
        return joinSavedRoom(resolution.teacherId, resolution.roomCode, currentTeacherIdRef, studentId, handleRealtimeEvent);
      case 'teacher-needs-room': {
        const ownRoomCode = await findRoomCodeByTeacherId(resolution.teacherId);
        if (ownRoomCode) {
          return joinSavedRoom(resolution.teacherId, ownRoomCode, currentTeacherIdRef, studentId, handleRealtimeEvent);
        }
        currentTeacherIdRef.value = resolution.teacherId;
        return resolution.teacherId;
      }
      case 'student-local':
        return null;
    }
  };

  const openRoomEntry = () => {
    roomCodeInput.value = '';
    joinError.value = '';
    showRoomEntry.value = true;
  };

  const closeRoomEntry = () => {
    showRoomEntry.value = false;
  };

  const leaveCurrentRoom = () => {
    leaveRoom?.();
    sessionStorage.removeItem('teacher_id');
    sessionStorage.removeItem('room_code');
    currentRoomCode.value = '';
    const url = new URL(window.location.href);
    url.searchParams.delete('room');
    window.history.replaceState(window.history.state, '', url);
    // 離開班級後回到本地練習，不再強制彈出輸入框（學生可再按「加入班級」主動開啟）。
  };

  return {
    roomCodeInput,
    joinError,
    isJoining,
    showRoomEntry,
    hasActiveRoom,
    handleJoinRoom,
    initializeRoom,
    openRoomEntry,
    closeRoomEntry,
    leaveCurrentRoom,
  };
}

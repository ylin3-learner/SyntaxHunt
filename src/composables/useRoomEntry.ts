import { ref } from 'vue';
import type { Ref } from 'vue';
import { useClassroomSync, currentRoomCode } from './useClassroomSync';

export const normalizeRoomCode = (code: string | null | undefined) => (code ?? '').trim().toUpperCase();

export function useRoomEntry() {
  const roomCodeInput = ref('');
  const joinError = ref('');
  const isJoining = ref(false);
  const showRoomEntry = ref(false);
  const { findTeacherByRoomCode, joinRoom, leaveRoom } = useClassroomSync();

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

  const initializeRoom = async (
    currentTeacherIdRef: Ref<string>,
    studentId: string,
    handleRealtimeEvent: (event: string, payload: any) => void
  ) => {
    const savedTeacherId = sessionStorage.getItem('teacher_id') || '';
    const savedRoomCode = sessionStorage.getItem('room_code') || '';
    const roomFromUrl = normalizeRoomCode(new URLSearchParams(window.location.search).get('room'));
    roomCodeInput.value = roomFromUrl || savedRoomCode;
    if (roomFromUrl && roomFromUrl !== savedRoomCode) {
      return handleJoinRoom(roomFromUrl, currentTeacherIdRef, studentId, handleRealtimeEvent);
    }
    if (savedTeacherId && savedTeacherId !== 'public_room') {
      currentTeacherIdRef.value = savedTeacherId;
      currentRoomCode.value = savedRoomCode;
      joinRoom(handleRealtimeEvent, savedTeacherId, studentId);
      return savedTeacherId;
    }
    if (roomFromUrl) {
      return handleJoinRoom(roomFromUrl, currentTeacherIdRef, studentId, handleRealtimeEvent);
    }
    joinError.value = '請輸入老師提供的班級代碼，或掃描加入 QR Code。';
    showRoomEntry.value = true;
    return null;
  };

  const openRoomEntry = () => {
    roomCodeInput.value = '';
    joinError.value = '';
    showRoomEntry.value = true;
  };

  const leaveCurrentRoom = () => {
    leaveRoom?.();
    sessionStorage.removeItem('teacher_id');
    sessionStorage.removeItem('room_code');
    currentRoomCode.value = '';
    const url = new URL(window.location.href);
    url.searchParams.delete('room');
    window.history.replaceState(window.history.state, '', url);
    openRoomEntry();
  };

  return {
    roomCodeInput,
    joinError,
    isJoining,
    showRoomEntry,
    handleJoinRoom,
    initializeRoom,
    openRoomEntry,
    leaveCurrentRoom,
  };
}
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';
import { normalizeRoomCode, resolveRoomIdentity, useRoomEntry } from '../src/composables/useRoomEntry';
import { currentRoomCode } from '../src/composables/useClassroomSync';

const classroomSyncMock = vi.hoisted(() => ({
  findTeacherByRoomCode: vi.fn(),
  findRoomCodeByTeacherId: vi.fn(),
  joinRoom: vi.fn(),
  leaveRoom: vi.fn(),
}));

vi.mock('../src/composables/useClassroomSync', () => ({
  useClassroomSync: () => classroomSyncMock,
  currentRoomCode: { value: '' },
}));

const setWindowLocation = (search: string) => {
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: {
      href: `http://localhost:3000/${search ? `?${search}` : ''}`,
      search: search ? `?${search}` : '',
    },
  });
};

describe('resolveRoomIdentity (identity first, then room)', () => {
  it('normalizes room codes', () => {
    expect(normalizeRoomCode(' class1 ')).toBe('CLASS1');
    expect(normalizeRoomCode(null)).toBe('');
    expect(normalizeRoomCode(undefined)).toBe('');
  });

  it('student without any room resolves to local practice', () => {
    expect(resolveRoomIdentity({ authedTeacherId: '', urlRoom: '', savedTeacherId: '', savedRoomCode: '' }))
      .toEqual({ action: 'student-local' });
  });

  it('student with URL room joins by URL', () => {
    expect(resolveRoomIdentity({ authedTeacherId: '', urlRoom: ' class1 ', savedTeacherId: 'old', savedRoomCode: 'CLASS9' }))
      .toEqual({ action: 'join-url', roomCode: 'CLASS1' });
  });

  it('student with saved room joins saved room', () => {
    expect(resolveRoomIdentity({ authedTeacherId: '', urlRoom: '', savedTeacherId: 'saved-teacher', savedRoomCode: 'CLASS1' }))
      .toEqual({ action: 'join-saved', teacherId: 'saved-teacher', roomCode: 'CLASS1' });
  });

  it('teacher URL room wins over own saved room', () => {
    expect(resolveRoomIdentity({ authedTeacherId: 'teacher-1', urlRoom: 'CLASS2', savedTeacherId: 'teacher-1', savedRoomCode: 'CLASS1' }))
      .toEqual({ action: 'join-url', roomCode: 'CLASS2' });
  });

  it('teacher reuses own saved room without lookup', () => {
    expect(resolveRoomIdentity({ authedTeacherId: 'teacher-1', urlRoom: '', savedTeacherId: 'teacher-1', savedRoomCode: 'CLASS1' }))
      .toEqual({ action: 'teacher-own-room', teacherId: 'teacher-1', roomCode: 'CLASS1' });
  });

  it('teacher with another teacher saved room must look up own room', () => {
    expect(resolveRoomIdentity({ authedTeacherId: 'teacher-1', urlRoom: '', savedTeacherId: 'someone-else', savedRoomCode: 'CLASS1' }))
      .toEqual({ action: 'teacher-needs-room', teacherId: 'teacher-1' });
  });

  it('teacher without any room must look up own room by identity', () => {
    expect(resolveRoomIdentity({ authedTeacherId: 'teacher-1', urlRoom: null, savedTeacherId: null, savedRoomCode: null }))
      .toEqual({ action: 'teacher-needs-room', teacherId: 'teacher-1' });
  });
});

describe('useRoomEntry.initializeRoom (identity aware)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    currentRoomCode.value = '';
    setWindowLocation('');
    classroomSyncMock.findTeacherByRoomCode.mockResolvedValue('teacher-1');
    classroomSyncMock.findRoomCodeByTeacherId.mockResolvedValue(null);
  });

  it('student with no room enters local practice without forcing the entry overlay', async () => {
    const entry = useRoomEntry();
    await expect(entry.initializeRoom(ref(''), 'student-1', vi.fn())).resolves.toBeNull();

    expect(entry.showRoomEntry.value).toBe(false);
    expect(entry.joinError.value).toBe('');
    expect(classroomSyncMock.joinRoom).not.toHaveBeenCalled();
    expect(classroomSyncMock.findTeacherByRoomCode).not.toHaveBeenCalled();
  });

  it('student with lowercase URL room joins once, stores identity, preserves URL', async () => {
    setWindowLocation('room=class1');
    const replaceStateSpy = vi.spyOn(window.history, 'replaceState');
    const teacherId = ref('old-teacher');
    const entry = useRoomEntry();

    await expect(entry.initializeRoom(teacherId, 'student-1', vi.fn())).resolves.toBe('teacher-1');

    expect(classroomSyncMock.findTeacherByRoomCode).toHaveBeenCalledWith('CLASS1');
    expect(teacherId.value).toBe('teacher-1');
    expect(sessionStorage.getItem('teacher_id')).toBe('teacher-1');
    expect(sessionStorage.getItem('room_code')).toBe('CLASS1');
    expect(currentRoomCode.value).toBe('CLASS1');
    expect(replaceStateSpy).toHaveBeenCalledWith(null, '', expect.objectContaining({ href: 'http://localhost:3000/?room=CLASS1' }));
    expect(classroomSyncMock.joinRoom).toHaveBeenCalledOnce();
    expect(classroomSyncMock.joinRoom).toHaveBeenCalledWith(expect.any(Function), 'teacher-1', 'student-1');
    expect(entry.showRoomEntry.value).toBe(false);
    expect(entry.isJoining.value).toBe(false);
  });

  it('keeps the previous room and restores joining state when URL lookup fails', async () => {
    setWindowLocation('room=CLASS2');
    sessionStorage.setItem('teacher_id', 'old-teacher');
    sessionStorage.setItem('room_code', 'CLASS1');
    classroomSyncMock.findTeacherByRoomCode.mockResolvedValue(null);

    const teacherId = ref('old-teacher');
    const entry = useRoomEntry();
    await expect(entry.initializeRoom(teacherId, 'student-1', vi.fn())).resolves.toBeNull();

    expect(teacherId.value).toBe('old-teacher');
    expect(sessionStorage.getItem('teacher_id')).toBe('old-teacher');
    expect(sessionStorage.getItem('room_code')).toBe('CLASS1');
    expect(new URLSearchParams(window.location.search).get('room')).toBe('CLASS2');
    expect(classroomSyncMock.joinRoom).not.toHaveBeenCalled();
    expect(entry.joinError.value).toBe('找不到該班級代碼，請確認後重新輸入。');
    expect(entry.isJoining.value).toBe(false);
  });

  it('student reuses verified saved room without another lookup when URL has no room', async () => {
    sessionStorage.setItem('teacher_id', 'saved-teacher');
    sessionStorage.setItem('room_code', 'CLASS1');

    const teacherId = ref('');
    const entry = useRoomEntry();
    await expect(entry.initializeRoom(teacherId, 'student-1', vi.fn())).resolves.toBe('saved-teacher');

    expect(classroomSyncMock.findTeacherByRoomCode).not.toHaveBeenCalled();
    expect(teacherId.value).toBe('saved-teacher');
    expect(currentRoomCode.value).toBe('CLASS1');
    expect(classroomSyncMock.joinRoom).toHaveBeenCalledWith(expect.any(Function), 'saved-teacher', 'student-1');
  });

  it('teacher reuses own saved room without lookup and never shows entry', async () => {
    sessionStorage.setItem('teacher_id', 'teacher-1');
    sessionStorage.setItem('room_code', 'CLASS1');

    const teacherId = ref('');
    const entry = useRoomEntry();
    await expect(entry.initializeRoom(teacherId, 'student-1', vi.fn(), 'teacher-1')).resolves.toBe('teacher-1');

    expect(classroomSyncMock.findTeacherByRoomCode).not.toHaveBeenCalled();
    expect(classroomSyncMock.findRoomCodeByTeacherId).not.toHaveBeenCalled();
    expect(teacherId.value).toBe('teacher-1');
    expect(currentRoomCode.value).toBe('CLASS1');
    expect(entry.showRoomEntry.value).toBe(false);
    expect(classroomSyncMock.joinRoom).toHaveBeenCalledWith(expect.any(Function), 'teacher-1', 'student-1');
  });

  it('teacher without saved room looks up own room by identity', async () => {
    sessionStorage.setItem('teacher_id', 'someone-else');
    sessionStorage.setItem('room_code', 'CLASS9');
    classroomSyncMock.findRoomCodeByTeacherId.mockResolvedValue('CLASS1');

    const teacherId = ref('');
    const entry = useRoomEntry();
    await expect(entry.initializeRoom(teacherId, 'student-1', vi.fn(), 'teacher-1')).resolves.toBe('teacher-1');

    expect(classroomSyncMock.findRoomCodeByTeacherId).toHaveBeenCalledWith('teacher-1');
    expect(teacherId.value).toBe('teacher-1');
    expect(currentRoomCode.value).toBe('CLASS1');
    expect(entry.showRoomEntry.value).toBe(false);
    expect(classroomSyncMock.joinRoom).toHaveBeenCalledWith(expect.any(Function), 'teacher-1', 'student-1');
  });

  it('teacher without any backend room keeps identity without forcing entry', async () => {
    classroomSyncMock.findRoomCodeByTeacherId.mockResolvedValue(null);

    const teacherId = ref('');
    const entry = useRoomEntry();
    await expect(entry.initializeRoom(teacherId, 'student-1', vi.fn(), 'teacher-1')).resolves.toBe('teacher-1');

    expect(classroomSyncMock.findRoomCodeByTeacherId).toHaveBeenCalledWith('teacher-1');
    expect(teacherId.value).toBe('teacher-1');
    expect(entry.showRoomEntry.value).toBe(false);
    expect(classroomSyncMock.joinRoom).not.toHaveBeenCalled();
  });

  it('teacher with URL room joins that room by URL lookup', async () => {
    setWindowLocation('room=CLASS2');
    sessionStorage.setItem('teacher_id', 'teacher-1');
    sessionStorage.setItem('room_code', 'CLASS1');
    classroomSyncMock.findTeacherByRoomCode.mockResolvedValue('teacher-2');

    const teacherId = ref('teacher-1');
    const entry = useRoomEntry();
    await expect(entry.initializeRoom(teacherId, 'student-1', vi.fn(), 'teacher-1')).resolves.toBe('teacher-2');

    expect(classroomSyncMock.findTeacherByRoomCode).toHaveBeenCalledWith('CLASS2');
    expect(teacherId.value).toBe('teacher-2');
    expect(sessionStorage.getItem('room_code')).toBe('CLASS2');
    expect(entry.showRoomEntry.value).toBe(false);
  });
});

describe('useRoomEntry idempotent rejoin after login', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    currentRoomCode.value = '';
    setWindowLocation('');
    classroomSyncMock.findTeacherByRoomCode.mockResolvedValue('teacher-1');
    classroomSyncMock.findRoomCodeByTeacherId.mockResolvedValue(null);
  });

  it('teacher re-resolving the same URL room after login does not rebuild the channel', async () => {
    setWindowLocation('room=CLASS1');
    const teacherId = ref('');
    const entry = useRoomEntry();

    // Student phase: first join establishes the channel.
    await expect(entry.initializeRoom(teacherId, 'student-1', vi.fn())).resolves.toBe('teacher-1');
    expect(classroomSyncMock.joinRoom).toHaveBeenCalledTimes(1);

    // Teacher phase: same page logs in, App re-resolves with authed identity.
    await expect(entry.initializeRoom(teacherId, 'student-1', vi.fn(), 'teacher-1')).resolves.toBe('teacher-1');
    expect(classroomSyncMock.joinRoom).toHaveBeenCalledTimes(1);
    expect(entry.showRoomEntry.value).toBe(false);
  });
});

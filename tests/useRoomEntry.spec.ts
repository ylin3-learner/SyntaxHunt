import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';
import { normalizeRoomCode, useRoomEntry } from '../src/composables/useRoomEntry';
import { currentRoomCode } from '../src/composables/useClassroomSync';

const classroomSyncMock = vi.hoisted(() => ({
  findTeacherByRoomCode: vi.fn(),
  joinRoom: vi.fn(),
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

describe('useRoomEntry', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    currentRoomCode.value = '';
    setWindowLocation('');
    classroomSyncMock.findTeacherByRoomCode.mockResolvedValue('teacher-1');
  });

  it('normalizes room codes', () => {
    expect(normalizeRoomCode(' class1 ')).toBe('CLASS1');
    expect(normalizeRoomCode(null)).toBe('');
  });

  it('resolves a lowercase URL room, stores identity, preserves URL, and joins once', async () => {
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

  it('keeps the previous room and restores joining state when lookup fails', async () => {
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

  it('reuses the verified tab identity without another lookup when URL has no room', async () => {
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

  it('shows retryable entry when no saved room or URL room exists', async () => {
    const entry = useRoomEntry();
    await expect(entry.initializeRoom(ref(''), 'student-1', vi.fn())).resolves.toBeNull();

    expect(entry.showRoomEntry.value).toBe(true);
    expect(entry.joinError.value).toBe('請輸入老師提供的班級代碼，或掃描加入 QR Code。');
    expect(classroomSyncMock.joinRoom).not.toHaveBeenCalled();
  });
});

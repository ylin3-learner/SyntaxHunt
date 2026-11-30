-- 獨立 migration：確保 classroom_state.room_code 有 UNIQUE 約束
-- 設計為 idempotent，無論是否已應用均可安全執行 supabase db push
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'classroom_state_room_code_key'
  ) THEN
    ALTER TABLE public.classroom_state
      ADD CONSTRAINT classroom_state_room_code_key UNIQUE (room_code);
  END IF;
END$$;
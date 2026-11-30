# Runtime DB Schemas

### Table: `diagnosis_cache` (supabase/migrations/20261103000000_diagnosis_cache.sql)
- question_id text not null
- answer_normalized text not null
- diagnosis jsonb not null
- created_at timestamptz not null default now()

### Table: `learning_logs` (supabase/migrations/20261103000000_diagnosis_cache.sql)
- + sst text
- + status text, add column if not exists diagnosis jsonb
- + source text, add column if not exists category text, add column if not exists rule_id text
- + teacher_id uuid references auth.users(id) default auth.uid()
- + seat_code text

### Table: `questions` (supabase/migrations/20261107120000_add_teacher_id_and_seat_code.sql)
- + teacher_id uuid references auth.users(id) default auth.uid()

### Table: `classroom_state` (supabase/migrations/20261107120000_add_teacher_id_and_seat_code.sql)
- + teacher_id uuid references auth.users(id) default auth.uid()
- + constraint if not exists classroom_state_room_code_key unique (room_code)
- + CONSTRAINT classroom_state_room_code_key UNIQUE (room_code)

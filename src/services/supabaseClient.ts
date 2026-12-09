/// <reference types="vite/client" />
import { createClient as realCreateClient } from '@supabase/supabase-js';

// E2E (Playwright --mode test): swap the real SDK for the in-memory
// BroadcastChannel-backed fixture. Kept in a static conditional import so
// Vite's dep optimizer never has a chance to prebundle the real package
// ahead of the runtime branch.
const createClient: typeof realCreateClient = import.meta.env.MODE === 'test'
  ? (await import('../../e2e/fixtures/supabase')).createClient as unknown as typeof realCreateClient
  : realCreateClient;

// 👇 加上 as string 告訴 TS 這一定是字串
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string;
const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

if (!supabaseUrl || !supabaseKey) {
  console.error("🚨 找不到 Supabase 環境變數，請確認 .env.local 設定是否正確！");
}

export const supabase = createClient(supabaseUrl, supabaseKey);
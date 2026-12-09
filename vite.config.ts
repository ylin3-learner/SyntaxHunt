/// <reference types="vitest" />
import { defineConfig, type Plugin } from 'vite';
import vue from '@vitejs/plugin-vue';
import { fileURLToPath, URL } from 'node:url';

const e2eSupabaseAlias = (mode: string): Plugin[] => {
  if (mode !== 'test') return [];
  const fixture = fileURLToPath(new URL('./e2e/fixtures/supabase.ts', import.meta.url));
  return [
    {
      name: 'syntaxhunt-e2e-supabase-alias',
      enforce: 'pre',
      resolveId(id, _importer, opts) {
        // The dep optimizer runs its own SSR-side scan/resolve before the
        // browser pipeline, so never redirect there; only rewrite for the
        // browser (non-SSR) transform of app source files.
        if (opts?.ssr) return null;
        // Vite rewrites bare imports to the prebundled deps path before
        // plugins see them once the dep is in the optimizer cache.
        if (id === '@supabase/supabase-js' || id.includes('@supabase_supabase-js')) return fixture;
        return null;
      },
    },
  ];
};

export default defineConfig(({ mode }) => ({
  base: mode === 'production' ? '/SyntaxHunt/' : '/',
  plugins: [vue(), ...e2eSupabaseAlias(mode)],
  optimizeDeps: {
    // In E2E mode, disable dep discovery entirely so the optimizer never
    // sees bare '@supabase/supabase-js' imports and can never prebundle the
    // real SDK ahead of our alias plugin. entries is pinned to index.html
    // so only non-Supabase deps of the entry get prebundled.
    entries: mode === 'test' ? ['index.html'] : undefined,
    noDiscovery: mode === 'test',
    exclude: mode === 'test' ? ['@supabase/supabase-js'] : [],
  },
  resolve: {
    alias: [
      // Array form: evaluated in order, before the '@' prefix alias.
      ...(mode === 'test'
        ? [{ find: '@supabase/supabase-js', replacement: fileURLToPath(new URL('./e2e/fixtures/supabase.ts', import.meta.url)) }]
        : []),
      { find: '@', replacement: fileURLToPath(new URL('./src', import.meta.url)) },
    ],
  },
  test: {
    environment: 'jsdom',
    globals: true,
    define: {
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify('http://localhost:54321'),
      'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify('dummy-anon-key'),
    },
    // 關鍵防禦：只允許 vitest 掃描 tests 資料夾底下的測試檔
    include: ['tests/**/*.spec.ts', 'tests/**/*.test.ts'],
    // 排除 harness 控制平面與隱藏目錄
    exclude: [
      '**/node_modules/**',
      '**/dist/**',
      '.harness/**',
      'core/**',
      '.cartographer/**',
      '.clinerules/**',
    ],
  },
}));
import { createApp } from 'vue';
import App from './App.vue';
import { initDiagnosticPipeline } from './rules/diagnostics/init'; // 新增這行
import { CloudDatabase } from './services/CloudDatabase';

// 初始化診斷管線
initDiagnosticPipeline();

// 初始化學習軌跡批次寫入佇列（綁定 Supabase 陣列 insert 與 beforeunload / online 刷新）
CloudDatabase.initEventBatchQueue();

createApp(App).mount('#app');
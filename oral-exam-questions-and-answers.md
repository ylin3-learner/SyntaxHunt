# 台師大資工STEM專班口試問題與解答

## 口試教授問題

### 1. 關於題型設計
**問題：** 針對國小六年級學生（12歲上下），設計「關係代詞 who/which」練習題的題型特色與學習目標是什麼？如何確保題目難度適中？

**思考要點：**
- 學生年級與認知能力
- 關係代詞的基本概念（who用於人，which用於物體）
- 練習題的視覺化設計
- 難度漸進設計原理

### 2. 關於技術實現
**問題：** 此專案中使用 TypeScript 與 TypeScript AST 如何解析與建構「填空/拼貼」類型的語法練習題？`generateTiles` 函式背後的邏輯是什麼？

**思考要點：**
- 專案整體架構（Vue + TypeScript + ESM）
- `generateTiles` 函式的正規表示號式運作
- 題目資料結構（FormPayload介面）
- 從 CSV 資料到視覺化方塊的轉換流程

### 3. 關於困難與解決
**問題：** 專案中 `questions_rows.csv` 含有 140,000+ 個問題的 JSON 資料，這樣大量資料的載入與驗證遇到什麼技術挑戰？是如何解決的？

**思考要點：**
- 大量資料的檔案處理性能
- JSON 格式的一致性驗證
- 客戶端與伺服器的資料處理分工
- 記憶體管理與載入最佳化

---

## 小學生級別答案

### 1. 題型設計答案

**關係代詞 who/which 練習題的特色：**

1. **主題親和力**：
   - 使用熟悉主題：動物、朋友、家庭、校園生活
   - 例如：`The dog [who/which] has a long tail is cute.`

2. **視覺化呈現**：
   - 使用彩色磚塊/方塊讓學生拼組
   - 目標詞被標示為可拖拉的方塊
   - 空白位置提供視覺提示

3. **難度適中設計**：
   - **who**：只用於指代「人」（The student who studies hard）
   - **which**：只用於指代「物體或動物」（The book which is on the table）
   - 每道題只考 one 個關係代詞
   - 提供選項：通常給 2-3 個干擾項（distractors）

4. **學習目標**：
   - 理解 who/which 的基本使用差異
   - 練習在子句中正確放置關係代詞
   - 逐步從有選項的練習過渡到無選項的產生

**範例題目（簡化版）：**
```
The girl [who/which] is my friend likes music.
```
- 選項：who、which
- 正確答案：who（因為 girl 是人）

---

### 2. 技術實現答案

**TypeScript 與 AST 如何運作：**

1. **`generateTiles` 函式**：
   ```typescript
   const generateTiles = (sentence: string) => {
       const regex = /\\[([^\\]]+)\\]|([^\\s]+)/g;
       const tiles: string[] = [];
       let match;
       while ((match = regex.exec(sentence)) !== null) {
           if (match[1]) tiles.push(`[${match[1]}]`);
           else if (match[2]) tiles.push(match[2]);
       }
       return tiles;
   };
   ```
   - 正規表示號式 `/\\[([^\\]]+)\\]|([^\\s]+)/g` 匹配兩種情況：
     - `\\[word\\]` → 方塊模式（可拖拉的目標詞）
     - `word`（空白分隔）→ 一般文字方塊
   - 產出的 `tiles` 陣列是可重排序的方塊

2. **題目資料結構（FormPayload）**：
   - 包含 `questionType`（standard/contrast/build/grammar）
   - `grammarSentence`：原始句子
   - `grammarAnswer`：預期答案
   - `grammarChunks`：拆解後的字塊
   - `enabledStages`：啟用的教學階段

3. **從 CSV 到視覺化的流程**：
   - `questions_rows.csv`：每一行=一個問題
   - 資料欄位：`id,data,created_at`
   - `data` 欄位是 JSON：包含 `grammarFeature`（如 `relative`、`preposition`）
   - 前端從 JSON 重建：提取 `tiles`、`correctAnswer`、`explanation`
   - 視覺化：顯示可拖拉的方塊，學生重新排序

4. **答案驗證邏輯**：
   - 系統預先定義 `correctAnswer`（如 `"[with a bow tie]"`）
   - 學生排序完成後，比對 `studentAnswer` 與 `correctAnswer`
   - 顯示是否正確 + 中文解釋

---

### 3. 困難與解決答案

**大量資料（140,000+ 個問題）的處理挑戰與方案：**

| **挑戰** | **解決方案** |
|----------|--------------|
| **檔案載入效能** | - CSV 文字檔比 JSON 更輕量<br>- 使用動態導入，需要時再載入特定章節<br>- 客戶端只載入當前練習所需的問題子集 |
| **JSON 格式一致性** | - 規範化問題結構（FormPayload 介面）<br>- 執行前端驗證，確必 `data` 欄位包含必填欄位<br>- CSV 前 2 行為標頭：`id,data,created_at` |
| **記憶體管理** | - 僅載入當前題目而非全部 140,000+ 個<br>- 使用頁數分割或主題分區<br>- 問題 ID 索引，按需請求 |
| **答案驗證複雜度** | - 預先定義每道題的 `correctAnswer`<br>- 客戶端直接比對而非重新計算<br>- 容錯處理：若格式不符顯示錯誤訊息 |
| **國際化與本地化** | - `questions_rows.csv` 含有時間戳記（時區）<br>- 統一使用 UTC 時間格式<br>- 前端顯示時進行時區轉換 |

**技術實作細節：**
- ` questions_rows.csv` 使用 CSV 格式而非純 JSON，降低解析門檻
- 每個問題的 `data` 欄位使用 JSON 字串，結構統一：
  ```json
  {
    "mode": "build",
    "tags": [], 
    "type": "contrast",
    "isTimed": false,
    "grammarFeature": {
      "relative": {
        "label": "[with a bow tie]",
        "tiles": ["have", "[with a bow tie]", "she", "it", "wear"],
        "correctAnswer": ["[with a bow tie]"]
      }
    }
  }
  ```
- 前端 `QuestionBuilder.buildQuestion()` 執行驗證與轉換
- 測試確保 8/8 測試通過（`npm test`）

---

## 總結

此專案 SyntaxHunt 是一個語法練習工具，特別是英語語法，包含：
- 140,000+ 個問題存儲在 CSV 中
- 使用 TypeScript 與 Vue 前端框架
- 核心邏輯在 `src/domain/QuestionBuilder.ts` 與 `src/rules/grammarTopics.ts`
- 題目模式包括：BUILD（建構）、REDUCE（縮減）、MORPH（變形）
- 關於關係代詞的章節是 chapter 16：`relative-clause`

口試時的關鍵點在於：如何將技術實現轉化為適合學生的學習體驗，以及如何在大規模資料下維持系統的穩定性與一致性。

---

### 4. 各種題型實作邏輯（小學生級別解釋）

#### **CanvasMode 類型說明**

SyntaxHunt 使用不同的「畫布模式」來設計不同類型的練習。以下是六種主要模式，用小學生能理解的方式說明：

| **模式** | **全名** | **小學生級別解釋** | **練習類型** |
|----------|----------|-------------------|--------------|
| **BUILD** | 建構模式 | 「拼樂高」：學生從散亂的字塊中，組成完整的英文句子。就像把零件拼在一起，直到句子講得通。 | 最常見；大多數練習題都是這個模式 |
| **REDUCE** | 簡化模式 |「剪輯影片」：學生從長句中，找出並刪除重複或不需要的部分，只保留重點。 | 考驗「精簡」能力；刪除多餘字詞 |
| **MORPH** | 變形模式 |「改變外觀」：學生只需改變句子中目標詞的形式（如：改現在式變過去式、改單數變複數）。 | 考驗語法變化（時態、數、形式） |
| **MATRIX_GATE** | 矩陣關卡 |「密碼門檻」：學生必須先解開兩個句法謎題（如：找主詞、找動詞），才能開啟選擇正確目標動詞的權利。 | 難度較高；考驗邏輯先決條件 |
| **PRAGMATIC_HP** | 語情人性化 |「血條系統」：學生組句並送出；使用強硬語氣會扣除關係值，委婉語氣會補血。有點像遊戲的血量條。 | 考驗語氣選擇；情境互動 |
| **GRAVITY_SWITCH** | 重力開關 |「條件句開關」：學生處理「如果……那麼」的句子，須切換條件的真假，就像開關一樣。 | 考驗虛擬語氣與條件句 |

#### **每種模式的運作方式**

1. **BUILD（建構）**：
   - 句子被拆成字塊（如：`[have] [with a bow tie] [she] [it] [wear]`）
   - 學生拖拉方塊排序，組成正確句子
   - 範例：`The girl [who is] wearing a bow tie.`

2. **REDUCE（簡化）**：
   - 顯示完整句子，學生刪除目標部分
   - 範例：句子 `The dog which has a long tail is cute.` → 刪除 `which has a long tail` → `The dog is cute.`

3. **MORPH（變形）**：
   - 只顯示目標詞，學生選擇正確形式
   - 範例：`The boy study` → 選擇正確形式 `studies`（第三人稱單數）

4. **MATRIX_GATE（矩陣關卡）**：
   - 先解碼兩個特徵（如：主詞是誰？動詞是什麼？）
   - 解碼後，才能選擇正確的目標
   - 範例：先確認 `The book that` → 再選擇正確補語

5. **PRAGMATIC_HP（語情人性化）**：
   - 類似血條系統：答對得到補血，答錯扣血
   - 考驗在真實情境中使用得體語氣
   - 範例：對於請求使用「could」比「must」更委婉

6. **GRAVITY_SWITCH（重力開關）**：
   - 處理條件句（如果...那麼）
   - 切換條件的真假，就像切換重力方向
   - 範例：`If I study, I will pass` → 切換為 `If I didn't study, I wouldn't pass`

---

### 5. 同步性問題如何解決

**問題：** 專案中如何處理實時同步（Realtime Synchronization）的問題？

**同步性問題類型：**
1. **推播失敗**：伺服器推播的題目 ID 找不到
2. **本地找不到**：本地無法載入特定題目
3. **訂閱錯誤**：Realtime 訂閱狀態異常（CHANNEL_ERROR）
4. **重新連線**：斷線後需要重新同步

**解決方案：**

| **問題** | **解決方案** |
|----------|--------------|
| **推播失敗**（如：`q99` 找不到） | - 本地備用題目庫，找不到時顯示提示而不直接崩潰<br>- 顯示「切換、只顯示提示」的選項給使用者 |
| **本地找不到題目** | - 預先載入常用題目集到本地 IndexedDB<br>- 按需從伺服器載入，不一次載入全部 |
| **訂閱錯誤**（CHANNEL_ERROR） | - 自動重新連線機制<br>- 斷線後顯示錯誤訊息，但不中斷使用體驗<br>- 記錄錯誤並嘗試重新訂閱 |
| **重新連線** | - 斷線偵測 → 顯示「重新連線中」訊息<br>- 連線恢復後，自動重新同步學習進度<br>- 使用 localStorage 緩存進度，避免遺失 |

**技術實作細節：**
- 使用 Vue Reactivity 系統偵測狀態變化
- `useRealtimeSync` composable 負責處理連線狀態
- 錯誤處理：`try { ... } catch (e) { show error message }`
- 進度緩存：`localStorage.setItem('learning_progress', JSON.stringify(data))`
- 重新連線後：`ws reconnect → fetch missed records → update local state`

**範例錯誤訊息（從測試輸出）：**

❌ [Realtime] 嚴重錯誤：無法載入推播的題目 ID: q99

❌ [Student] 嚴重錯誤：無法載入推播的題目 ID: non-existent

教師看板 Realtime 訂閱失敗: CHANNEL_ERROR

**總結：**
同步性問題透過「優雅降級」處理——當伺服器無法提供題目時，使用本地備用方案；當連線中斷時，使用已緩存的進度，確保學習不中斷。

---
*本文件由口試教授視角整理，包含題型設計、技術實現與資料管理三個面向的問題與解答。*
## 0. Human-Harness Interaction Contract (Mandatory Affordance Rule)
- **The Contract**: The human never memorizes CLI flags; in return, **YOU MUST end every response with a 3-line Human Next-Step Prompt Card** so the human always knows what to say next:
  > 🧭 **[Harness 狀態]**：<一句話說明目前進度與綠燈狀態>

## 0. Quick Harness Fix Guide
- If `npm run verify` shows CRLF line-ending errors, file sync mismatches, or regex escape syntax errors, run `npm run harness:fix` to automatically repair.
- The `harness:fix` script is registered in `package.json` and can be invoked anytime to normalize line endings and fix common harness hygiene issues.\n<!-- HARNASS:TOOL-TIPS:START -->> ⚠️ 嚴禁使用 `sed`/`perl` 修改 `.json` 檔案，且嚴禁在 Windows Git Bash 中使用超過 30 行的 `cat << 'EOF'` heredoc 寫入檔案。<!-- HARNASS:TOOL-TIPS:END -->
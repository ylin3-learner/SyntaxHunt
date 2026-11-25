# Implementation Plan

## Overview

Improve the UI/UX and debuggability of the "unit decision to question assignment" flow in the SyntaxHunt application. The flow connects unit selection in the Teacher Admin modal with question creation/assignment in the Question Flow interface. Currently, the transition between selecting a unit and actively assigning questions to it could be more intuitive and the debugging state less opaque.

Scope: Modify `TeacherAdmin.vue`, `QuestionFlow.vue`, and `useQuestionForm.ts` to provide clearer visual feedback on unit selection, more explicit controls for unit assignment, and enhanced debug logging without changing core business logic.

## Types

No new type definitions required. The existing `QuestionData` interface (src/rules/types.ts) already supports `unit?: string` field, and `FormPayload` in `QuestionBuilder.ts` already includes `unitName: string`. The `useQuestionForm.ts` composable already manages `unitName` in the form state.

## Files

### New Files
- None

### Existing Files to Modify

1. **`src/components/TeacherAdmin.vue`**
   - Enhance `availableUnits` computed to include usage counts or status indicators
   - Improve `startQuestionInUnit` function to emit more debug info via console
   - Add `activeUnit` ref to track currently selected unit with better initial state
   - Update UI to show clearer unit selection feedback (selected class, count badges)

2. **`src/components/QuestionFlow.vue`**
   - Enhance `activeUnit` visual feedback with highlight/border when a unit is actively selected
   - Add `unitAssignmentInfo` computed that shows which questions will be assigned to the active unit
   - Improve `moveSelectedToUnit` and `copySelectedToUnit` to log unit assignment actions
   - Add `@focusunit` event emission when unit changes via UI interaction

3. **`src/composables/useQuestionForm.ts`**
   - Add `activeUnit` state to track the currently selected unit form-wide
   - Expose `setActiveUnit(unit: string)` helper function
   - Update `resetForm` to clear `unitName` and `activeUnit` together
   - Add `watch` on `activeUnit` to sync with form `unitName` automatically

## Dependencies

No new packages required. All modifications use existing dependencies (Vue 3, TypeScript, Vitest/Playwright for testing).

## Testing

- Existing 148 tests must continue to pass
- Modify/test existing `QuestionFlow.spec.ts` and `TeacherAdmin.vue` interaction patterns
- Add console/log verification that debug info is emitted correctly
- Verify `npm run verify` passes (0 static hygiene errors)

## Implementation Order

1. **Modify `useQuestionForm.ts`** - Add `activeUnit` state and `setActiveUnit` helper (foundation for all other changes)
2. **Modify `QuestionFlow.vue`** - Enhance unit selection visuals and add `@focusunit` event emission
3. **Modify `TeacherAdmin.vue`** - Improve unit selection UI, enhance `startQuestionInUnit` with debug logging, update template bindings
4. **Run `npm test`** - Verify all 148 tests still pass
5. **Run `npm run verify`** - Verify static hygiene gates pass (0 errors)
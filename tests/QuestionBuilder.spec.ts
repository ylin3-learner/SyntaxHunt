import { describe, it, expect } from 'vitest';
import { buildQuestion } from '../src/domain/QuestionBuilder';

describe('QuestionBuilder', () => {
  it('缺少目標名詞時應該回傳錯誤', () => {
    const form = { questionType: 'standard', targetNoun: '', relativeSentence: 'test' } as any;
    const { question, errors } = buildQuestion(form);
    expect(question).toBeUndefined();
    expect(errors).toContain('請填寫目標名詞！');
  });

  it('reduce 題：無圖也可建立，保留聽力上下文（文字選項）與 speechRate，enabledStages 保留老師勾選', () => {
    const form = {
      questionType: 'standard',
      questionMode: 'reduce',
      unitName: '',
      targetNoun: 'The girl',
      antecedentNumber: 'singular',
      antecedentPerson: 'person',
      relativeSentence: 'who wears a blue uniform',
      prepositionSentence: '[wears] a blue uniform',
      imageUrl: '',
      distractorsInput: '',
      tagsInput: '',
      speechRate: 0.8,
      isTimedForm: false,
      timeLimitForm: 60,
      explanationTitle: '',
      explanationDesc: '',
      clozePrefix: '',
      clozeSuffix: '',
      correctLabel: '',
      distractorLabel: '',
      distractorImageUrl: '',
      keptTiles: [],
      enabledStages: ['input', 'macro', 'micro', 'pronunciation', 'noticing'],
      editingId: null,
    } as any;
    const { question, errors } = buildQuestion(form);
    expect(errors).toEqual([]);
    expect(question).toBeDefined();
    expect(question?.imageUrl).toBeUndefined();
    expect(question?.inputData).toBeDefined();
    expect(question?.inputData?.options[0].image).toBe('');
    expect(question?.inputData?.options[1].image).toBe('');
    expect(question?.inputData?.options[0].text).not.toBe('');
    expect(question?.noticingData).toBeDefined();
    expect(question?.speechRate).toBe(0.8);
    expect(question?.enabledStages).toEqual(['input', 'macro', 'micro', 'pronunciation', 'noticing']);
    expect(question?.mode).toBe('reduce');
  });

  it('build 題：仍產生 inputData（聽力選圖）', () => {
    const form = {
      questionType: 'standard',
      questionMode: 'build',
      unitName: '',
      targetNoun: 'The girl',
      antecedentNumber: 'singular',
      antecedentPerson: 'person',
      relativeSentence: 'who wears a blue uniform',
      prepositionSentence: '',
      imageUrl: 'https://example.com/girl.png',
      distractorsInput: '',
      tagsInput: '',
      speechRate: 0.8,
      isTimedForm: false,
      timeLimitForm: 60,
      explanationTitle: '',
      explanationDesc: '',
      clozePrefix: '',
      clozeSuffix: '',
      correctLabel: '',
      distractorLabel: '',
      distractorImageUrl: '',
      keptTiles: [],
      enabledStages: ['input', 'macro', 'micro'],
      editingId: null,
    } as any;
    const { question, errors } = buildQuestion(form);
    expect(errors).toEqual([]);
    expect(question?.inputData).toBeDefined();
    expect(question?.imageUrl).toBe('https://example.com/girl.png');
  });
});
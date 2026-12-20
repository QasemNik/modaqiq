import { Schema, Type } from '@google/genai';

export const PROOFREAD_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    results: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          paragraphId: { type: Type.STRING },
          correctedText: { type: Type.STRING },
          edits: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                original: { type: Type.STRING },
                suggested: { type: Type.STRING },
                category: { type: Type.STRING },
                ruleName: { type: Type.STRING },
                reason: { type: Type.STRING },
                reference: { type: Type.STRING },
              },
              required: ['original', 'suggested', 'category', 'ruleName', 'reason'],
            },
          },
        },
        required: ['paragraphId', 'correctedText', 'edits'],
      },
    },
  },
  required: ['results'],
};

export const IMPROVE_PARAGRAPH_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    improvedText: { type: Type.STRING },
    summary: { type: Type.STRING },
    grammarNotes: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          original: { type: Type.STRING },
          suggested: { type: Type.STRING },
          ruleName: { type: Type.STRING },
          reason: { type: Type.STRING },
        },
        required: ['original', 'suggested', 'ruleName', 'reason'],
      },
    },
  },
  required: ['improvedText', 'summary', 'grammarNotes'],
};

export const GRAMMAR_AUDIT_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    results: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          paragraphId: { type: Type.STRING },
          warnings: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                original: { type: Type.STRING },
                suggested: { type: Type.STRING },
                discipline: { type: Type.STRING },
                severity: { type: Type.STRING },
                ruleName: { type: Type.STRING },
                reason: { type: Type.STRING },
              },
              required: [
                'original',
                'suggested',
                'discipline',
                'severity',
                'ruleName',
                'reason',
              ],
            },
          },
        },
        required: ['paragraphId', 'warnings'],
      },
    },
  },
  required: ['results'],
};

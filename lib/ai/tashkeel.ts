import { TashkeelLevel } from '../types';
import { maskProtectedQuotesForTashkeel } from '../tashkeel-utils';

export function buildTashkeelSystemPrompt(level: TashkeelLevel): string {
  const baseRules =
    'أنت خبير متخصص في التشكيل والنحو والصرف العربي التراثي والعلمي. ' +
    'مهمتك الوحيدة هي إضافة حركات التشكيل العربية الصحيحة إلى النص المُدخل فقط. ' +
    'قواعد صارمة: ' +
    '(1) لا تُغيّر أي كلمة ولا تحذف ولا تُضف أي حرف أو كلمة أو شرح أو مقدمة. ' +
    '(2) حافظ على علامات الترقيم والأقواس والأسطر والرموز المحجوزة مثل __QURAN_0__ و __MASOOM_0__ كما هي تماماً دون أي تعديل. ' +
    '(3) أعد النص العربي المشكول فقط.';

  if (level === 'case_endings') {
    return (
      `${baseRules} ` +
      'مستوى التشكيل المطلوب: ضبط أواخر الكلمات (علامات الإعراب والبناء) والشدّة والحروف الملتبسة فقط مع ترك الحركات الداخلية غير الضرورية.'
    );
  }
  if (level === 'light') {
    return (
      `${baseRules} ` +
      'مستوى التشكيل المطلوب: تشكيل تخفيفي ذكي يرفع اللبس فقط (الشدّة، الأفعال المبنية للمجهول، والكلمات الملتبسة نحوياً أو دلالياً).'
    );
  }
  return (
    `${baseRules} ` +
    'مستوى التشكيل المطلوب: تشكيل كامل ودقيق لجميع حروف الكلمات العربية (البنية الصرفية وأواخر الإعراب والشدّة والتنوين).'
  );
}

export function maskQuranQuotesForTashkeel(
  text: string,
  options: {
    protectQuranQuotes?: boolean;
    protectMasoomQuotes?: boolean;
  } = {}
): {
  maskedText: string;
  restore: (output: string) => string;
  restoreDetailed: (output: string) => {
    text: string;
    restoredCount: number;
    unrestoredCount: number;
  };
  protectedQuranCount: number;
  protectedMasoomCount: number;
  protectedCount: number;
} {
  const masked = maskProtectedQuotesForTashkeel(text, {
    protectQuranQuotes: options.protectQuranQuotes ?? true,
    protectMasoomQuotes: options.protectMasoomQuotes ?? false,
  });
  return {
    maskedText: masked.maskedText,
    protectedQuranCount: masked.protectedQuranCount,
    protectedMasoomCount: masked.protectedMasoomCount,
    protectedCount: masked.protectedCount,
    restoreDetailed: masked.restore,
    restore: (output: string) => masked.restore(output).text,
  };
}

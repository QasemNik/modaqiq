/**
 * Centralized translator converting raw runtime, network, storage, and worker errors
 * into clear, actionable Arabic RTL messages.
 */
export function formatAppError(
  err: unknown,
  fallback = 'حدث خطأ غير متوقع. يُرجى المحاولة مجدداً.'
): string {
  if (!err) return fallback;

  if (err instanceof DOMException) {
    if (err.name === 'AbortError') {
      return 'تم إلغاء العملية بطلب من المستخدم.';
    }
    if (err.name === 'QuotaExceededError') {
      return 'امتلأت مساحة التخزين المحلية في المتصفح (IndexedDB). احذف بعض المستندات القديمة من سجل الفصول أو صدّر عملك أولاً.';
    }
    if (err.name === 'InvalidStateError' || err.name === 'SecurityError') {
      return 'المتصفح منع الوصول إلى التخزين المحلي في هذا الوضع (مثل التصفّح الخاص المقيّد).';
    }
  }

  const rawMessage = err instanceof Error ? err.message : String(err);
  const rawName = err instanceof Error ? err.name : '';
  const combined = `${rawName}: ${rawMessage}`;
  const lower = combined.toLowerCase();

  // Preserve already-clear Arabic messages directly.
  if (rawMessage && /[\u0600-\u06FF]/.test(rawMessage) && rawMessage.length >= 6) {
    return rawMessage;
  }

  if (lower.includes('worker_fallback')) {
    return 'توقّف عامل المعالجة الخلفي مؤقتاً؛ يتم استكمال الفحص محلياً دون فقدان بياناتك.';
  }

  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('load failed') ||
    lower.includes('econnrefused')
  ) {
    return 'تعذّر الاتصال بالخادم المحلي أو بخدمة الذكاء الاصطناعي. تأكد من تشغيل التطبيق أو الاتصال بالشبكة ثم أعد المحاولة.';
  }

  if (lower.includes('timeout') || lower.includes('timed out')) {
    return 'استغرقت العملية وقتاً أطول من المهلة المحددة. حاول تقسيم الملف أو المحاولة مجدداً.';
  }

  if (lower.includes('quotaexceedederror') || lower.includes('quota')) {
    return 'امتلأت مساحة التخزين المحلية في المتصفح. يُرجى حذف بعض الفصول القديمة أو تفريغ الذاكرة غير المستخدمة.';
  }

  if (lower.includes('indexeddb')) {
    return 'تعذّر فتح قاعدة البيانات المحلية في المتصفح لحفظ أو استعادة الجلسة.';
  }

  if (
    lower.includes('chunkloaderror') ||
    lower.includes('loading chunk') ||
    lower.includes('failed to fetch dynamically imported module')
  ) {
    return 'تعذّر تحميل أحد أجزاء التطبيق بسبب تحديث في الخلفية أو انقطاع الاتصال. يُرجى تحديث الصفحة (F5) والمحاولة مجدداً.';
  }

  if (
    lower.includes('unexpected token') ||
    lower.includes('json.parse') ||
    lower.includes('unexpected end of json')
  ) {
    return 'أرجع الخادم استجابة غير مكتملة أو غير صالحة. يُرجى المحاولة مجدداً.';
  }

  if (lower.includes('401') || lower.includes('unauthorized')) {
    return 'الوصول غير مصرّح به (401). تأكد من صحة رمز الحماية (MODAQIQ_API_TOKEN) أو مفتاح API على الخادم.';
  }

  if (lower.includes('403') || lower.includes('forbidden')) {
    return 'الوصول مرفوض (403). تأكد من صلاحيات المفتاح أو إعدادات المنطقة.';
  }

  if (lower.includes('429') || lower.includes('rate limit')) {
    return 'تم تجاوز الحد المسموح به للطلبات مؤقتاً (429). انتظر قليلاً ثم أعد المحاولة.';
  }

  return fallback;
}

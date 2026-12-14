import {
  CATEGORY_META,
  EditorialDocument,
  EditorialEdit,
  SourceTableEntry,
} from './types';
import { ComplianceCheckItem } from './compliance-audit';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function generateAuditReportHtml(
  doc: EditorialDocument,
  edits: EditorialEdit[],
  sourcesTable: SourceTableEntry[] = [],
  complianceChecks: ComplianceCheckItem[] = []
): string {
  const actionableEdits = edits.filter((e) => !e.isVerified);
  const verifiedQuranCount = edits.length - actionableEdits.length;
  const accepted = actionableEdits.filter((e) => e.status === 'accepted').length;
  const rejected = actionableEdits.filter((e) => e.status === 'rejected').length;
  const pending = actionableEdits.filter((e) => e.status === 'pending').length;
  const dateStr = new Date().toLocaleDateString('ar-EG', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  const complianceRows = complianceChecks
    .map(
      (c) => `<tr>
        <td><strong>${escapeHtml(c.title)}</strong></td>
        <td>${escapeHtml(c.pageRef)}</td>
        <td class="${c.status === 'pass' ? 'status-pass' : 'status-warn'}">${
          c.status === 'pass' ? 'مطابق' : `يحتاج مراجعة (${c.issueCount})`
        }</td>
        <td>${escapeHtml(c.summary)}</td>
      </tr>`
    )
    .join('\n');

  const rows = actionableEdits
    .map((e, idx) => {
      const cat = CATEGORY_META[e.category];
      const statusLabel =
        e.status === 'accepted'
          ? 'مقبول'
          : e.status === 'rejected'
            ? 'مرفوض'
            : 'قيد المراجعة';
      return `<tr>
        <td>${idx + 1}</td>
        <td>${escapeHtml(cat.label)}</td>
        <td class="orig">${escapeHtml(e.original)}</td>
        <td class="sugg">${escapeHtml(e.suggested)}</td>
        <td>${escapeHtml(e.ruleName)} — ${escapeHtml(e.reason)}${
          e.reference ? ` (${escapeHtml(e.reference)})` : ''
        }</td>
        <td>${statusLabel}</td>
      </tr>`;
    })
    .join('\n');

  const sourceRows = sourcesTable
    .map(
      (s) => `<tr>
        <td><strong>${escapeHtml(s.bookTitle)}</strong>${
          s.advisoryNote
            ? `<div class="note">تنبيه تحريري: ${escapeHtml(s.advisoryNote)}</div>`
            : ''
        }</td>
        <td>${escapeHtml(s.obtainedFrom)}</td>
        <td>${s.occurrences}</td>
      </tr>`
    )
    .join('\n');

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="UTF-8" />
<title>تقرير التدقيق وجدول المصادر — ${escapeHtml(doc.fileName)}</title>
<style>
  body { font-family: "Lotus Linotype", "IBM Plex Sans Arabic", "Amiri", Tahoma, sans-serif; color: #18231F; background: #fff; margin: 32px; line-height: 1.75; }
  header { border-bottom: 2px solid #0F5C4D; padding-bottom: 16px; margin-bottom: 24px; }
  h1 { margin: 0 0 6px 0; color: #0F5C4D; font-size: 22px; }
  h2 { margin: 28px 0 12px 0; color: #18231F; font-size: 17px; }
  .meta { color: #52605B; font-size: 13px; }
  .summary { display: flex; flex-wrap: wrap; gap: 24px; margin: 16px 0 24px 0; padding: 12px 16px; background: #F8F9F7; border: 1px solid #E1E5DF; border-radius: 6px; font-size: 14px; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; margin-bottom: 24px; }
  th, td { border: 1px solid #D9DFD6; padding: 8px 10px; text-align: right; vertical-align: top; }
  th { background: #F1F3F0; font-weight: 600; color: #18231F; }
  .orig { color: #B91C1C; text-decoration: line-through; background: #FEF2F2; }
  .sugg { color: #15803D; font-weight: 600; background: #F0FDF4; }
  .status-pass { color: #15803D; font-weight: 600; background: #F0FDF4; }
  .status-warn { color: #9A3412; font-weight: 600; background: #FFFBEB; }
  .note { color: #9A3412; font-size: 12px; margin-top: 4px; }
  @media print {
    body { margin: 12mm; font-size: 12px; }
    tr { page-break-inside: avoid; }
    h2 { page-break-after: avoid; }
  }
</style>
</head>
<body>
  <header>
    <h1>تقرير التدقيق التحريري وجدول المصادر — وفق دليل «إرشادات وقواعد العمل»</h1>
    <div class="meta">اسم المستند: ${escapeHtml(doc.fileName)} · تاريخ التقرير: ${dateStr} · الخط المعتمد: Lotus Linotype (14) · عدد الكلمات: ${doc.wordCount}</div>
  </header>
  <div class="summary">
    <div>إجمالي الملاحظات: <strong>${actionableEdits.length}</strong></div>
    <div>المقبول: <strong>${accepted}</strong></div>
    <div>المرفوض: <strong>${rejected}</strong></div>
    <div>قيد المراجعة: <strong>${pending}</strong></div>
    ${
      verifiedQuranCount > 0
        ? `<div>آيات مطابقة للمصحف: <strong>${verifiedQuranCount}</strong></div>`
        : ''
    }
  </div>
  ${
    complianceChecks.length > 0
      ? `<h2>أولاً: خلاصة الامتثال لدليل العمل</h2>
  <table>
    <thead>
      <tr>
        <th>المعيار التحريري</th>
        <th>المرجع</th>
        <th>الحالة</th>
        <th>الخلاصة</th>
      </tr>
    </thead>
    <tbody>
      ${complianceRows}
    </tbody>
  </table>`
      : ''
  }
  <h2>${complianceChecks.length > 0 ? 'ثانياً' : 'أولاً'}: سجل التعديلات التحريرية</h2>
  <table>
    <thead>
      <tr>
        <th>#</th>
        <th>التصنيف</th>
        <th>النص الخام</th>
        <th>التصحيح المقترح</th>
        <th>القاعدة والتوجيه العلمي</th>
        <th>الحالة</th>
      </tr>
    </thead>
    <tbody>
      ${rows || '<tr><td colspan="6">لا توجد تعديلات مسجّلة.</td></tr>'}
    </tbody>
  </table>
  ${
    sourcesTable.length > 0
      ? `<h2>${complianceChecks.length > 0 ? 'ثالثاً' : 'ثانياً'}: جدول المصادر (إلزامي وفق دليل العمل ص١٢)</h2>
  <table>
    <thead>
      <tr>
        <th>اسم الكتاب</th>
        <th>من أين حصلت عليه (والطبعة عند التكرار)</th>
        <th>عدد المواضع</th>
      </tr>
    </thead>
    <tbody>
      ${sourceRows}
    </tbody>
  </table>`
      : ''
  }
</body>
</html>`;
}

export function triggerFileDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

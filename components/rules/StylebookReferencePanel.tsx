'use client';

import React from 'react';
import { ExternalLink } from 'lucide-react';
import { CERTIFIED_RESOURCES, SHIA_HADITH_CENTURIES } from '@/lib/stylebook-data';

export default function StylebookReferencePanel() {
  return (
    <div className="space-y-6">
      {/* Core Rules Summary Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-[#FFFFFF] border border-[#E1E5DF] rounded-xl p-5 space-y-3 text-xs leading-relaxed">
          <h2 className="text-sm font-bold text-[#0F5C4D]">
            ضوابط الكتابة الرئيسية والهوامش (ص٤–٦)
          </h2>
          <ul className="space-y-1.5 text-[#2B3732]">
            <li>
              • <strong>الخط والحجم المعتمد:</strong>{' '}
              <span className="font-mono">Lotus Linotype</span> بحجم <strong>١٤</strong>.
            </li>
            <li>
              • <strong>الآيات القرآنية:</strong> توضع داخل <strong>﴿ ﴾</strong> وعند تعدّد
              الآيات يُوضع بين كل آية وآية: <strong>(*)</strong>.
            </li>
            <li>
              • <strong>نهاية الهوامش:</strong> جميع الهوامش تنتهي بنقطة <strong>(.)</strong>.
            </li>
            <li>
              • <strong>هامش الآيات:</strong> سورة الإسراء، الآية ٤٥. / سورة الإسراء، الآيات
              ٤٥-٤٨.
            </li>
            <li>
              • <strong>هامش المصادر:</strong> بحار الأنوار، ج٥٤، ص٢٣٦. (وللمجلد الواحد يُحذف{' '}
              <strong>ج١</strong> المضاف من برامج نور مثل: الأمالي للصدوق، ص٣٤٥.).
            </li>
            <li>
              • <strong>هامش نهج البلاغة:</strong> نهج البلاغة، الخطبة / الرسالة / الحكمة رقم
              ٣٢.
            </li>
            <li>
              • <strong>الكتب المتكرّر اسمها:</strong> يجب ذكر اسم المؤلف (مثل: الأمالي للصدوق،
              ص٤٥.).
            </li>
          </ul>
        </div>

        <div className="bg-[#FFFFFF] border border-[#E1E5DF] rounded-xl p-5 space-y-3 text-xs leading-relaxed">
          <h2 className="text-sm font-bold text-[#0F5C4D]">
            صيغ السلام وكلام المعصوم والراوي (ص٧–١٠)
          </h2>
          <ul className="space-y-1.5 text-[#2B3732]">
            <li>
              • <strong>صيغ الصلاة والسلام (ص٧):</strong> <strong>(ص)</strong> ·{' '}
              <strong>(ع)</strong> · <strong>(عليها السلام)</strong> ·{' '}
              <strong>(عليهما السلام)</strong> · <strong>(عليهم السلام)</strong>.
            </li>
            <li>
              • <strong>تنبيه خطأ شائع:</strong> يُمنع كتابة «الإمام الصادق عليه السلام» أو
              «الأئمة (ع)»؛ الصواب: «الإمام الصادق (ع)» و«الأئمة (عليهم السلام)».
            </li>
            <li>
              • <strong>كلام المعصوم (ص٨):</strong> يكون{' '}
              <strong>مع التشكيل (الحركات الإعرابية)</strong> وبين أقواس <strong>« »</strong>.
            </li>
            <li>
              • <strong>كلام الراوي (ص٨–٩):</strong> يكون <strong>بدون تشكيل</strong> و
              <strong>بدون أقواس « »</strong>.
            </li>
            <li>
              • <strong>تحقيق الروايات (ص١٠):</strong> اعتماد المصدر الأقدم والأكثر اعتباراً
              (الكافي قبل الوافي، وإرجاع ميزان الحكمة إلى الكافي/الوسائل/البحار) مع احترام
              المصدر المتعمّد من المؤلف والمصادر السنية المقصودة لنكتة عقائدية، وتوحيد الطبعة
              في كامل الكتاب.
            </li>
          </ul>
        </div>
      </div>

      {/* Certified Resources (Page 11) */}
      <div className="bg-[#FFFFFF] border border-[#E1E5DF] rounded-xl p-5 space-y-3">
        <h2 className="text-sm font-bold text-[#18231F]">
          المواقع والبرامج المعتمدة لاستخراج الآيات والروايات (ص١١)
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          {CERTIFIED_RESOURCES.map((res) => (
            <div
              key={res.name}
              className="border border-[#ECEFE9] rounded-lg p-3 bg-[#FAFBF9] space-y-1"
            >
              <div className="font-semibold text-[#18231F]">{res.name}</div>
              {res.url && (
                <a
                  href={res.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-mono text-[11px] text-[#0F5C4D] hover:underline"
                >
                  <span>{res.url.replace(/^https?:\/\//, '')}</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
              {res.note && <div className="text-[11px] text-[#5C6B65]">{res.note}</div>}
            </div>
          ))}
        </div>
      </div>

      {/* Chronological Table of Shia Hadith Books (Page 13) */}
      <div className="bg-[#FFFFFF] border border-[#E1E5DF] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E1E5DF] bg-[#FAFBF9]">
          <h2 className="text-sm font-bold text-[#18231F]">
            التسلسل الزمني لكتب الحديث الشيعية لتحديد أولوية المصدر الأقدم (دليل العمل — ص١٣)
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-right border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#E1E5DF] bg-[#F8F9F7] text-[#4C5C56] font-semibold">
                <th className="py-2.5 px-4 w-36">القرن الهجري</th>
                <th className="py-2.5 px-4">أهم المصادر الحديثية والتفسيرية المعتمدة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECEFE9]">
              {SHIA_HADITH_CENTURIES.map((row) => (
                <tr key={row.century} className="hover:bg-[#FAFBF9]">
                  <td className="py-2.5 px-4 font-bold text-[#0F5C4D] whitespace-nowrap align-top">
                    {row.century}
                  </td>
                  <td className="py-2.5 px-4 text-[#2B3732] leading-relaxed">
                    {row.books.join(' · ')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

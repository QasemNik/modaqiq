import type { Metadata } from 'next';
import { Amiri, IBM_Plex_Mono, IBM_Plex_Sans_Arabic } from 'next/font/google';
import './globals.css';

const ibmArabic = IBM_Plex_Sans_Arabic({
  subsets: ['arabic', 'latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-ibm-arabic',
  display: 'swap',
});

const amiri = Amiri({
  subsets: ['arabic', 'latin'],
  weight: ['400', '700'],
  variable: '--font-amiri',
  display: 'swap',
});

const ibmMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-ibm-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'مدقّق (Modaqiq) — منصة التدقيق والتحرير اللغوي للنصوص العربية',
  description:
    'منصة متخصّصة للتدقيق اللغوي وتحرير مستندات Word العربية، وتوثيق الآيات القرآنية والأحاديث مع حفظ التنسيق وتعقّب التغييرات.',
  openGraph: {
    title: 'مدقّق (Modaqiq) — منصة التدقيق والتحرير اللغوي للنصوص العربية',
    description:
      'منصة متخصّصة للتدقيق اللغوي وتحرير مستندات Word العربية، وتوثيق الآيات القرآنية والأحاديث مع حفظ التنسيق وتعقّب التغييرات.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'مدقّق (Modaqiq) — منصة التدقيق والتحرير اللغوي للنصوص العربية',
    description:
      'منصة متخصّصة للتدقيق اللغوي وتحرير مستندات Word العربية، وتوثيق الآيات القرآنية والأحاديث مع حفظ التنسيق وتعقّب التغييرات.',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="ar"
      dir="rtl"
      data-theme="light-paper"
      suppressHydrationWarning
      className={`${ibmArabic.variable} ${amiri.variable} ${ibmMono.variable}`}
    >
      <body className="min-h-screen bg-[#F8F9F7] text-[#18231F] antialiased selection:bg-[#0F5C4D]/15 selection:text-[#0F5C4D]" suppressHydrationWarning>
        {children}
      </body>
    </html>
  );
}

import type { Metadata } from "next";
import Image from "next/image";
import { AndroidGlyph, SiteFooter, SiteNav } from "@/components/site/Chrome";
import { ANDROID_MIN, CONTACT_EMAIL } from "@/lib/site";

export const metadata: Metadata = {
  title: "BunnList على Android",
  description: "حمّل تطبيق BunnList لأجهزة Android من Google Play.",
};

// BunnList is on Google Play. This page used to walk people through installing the file
// from the site; it now sends them to the store, and tells those who did how to move over.
const notes: { title: string; body: string }[] = [
  {
    title: "ثبّتّه قبل من موقعنا؟",
    body: "نسخة الموقع ما تتحدّث من المتجر. احذفها أول، ثم ثبّت BunnList من Google Play وسجّل دخولك. حسابك ومجموعتك ووصفاتك محفوظة.",
  },
  {
    title: "التحديثات",
    body: "من الحين توصلك التحديثات تلقائيًا من Google Play، مثل أي تطبيق.",
  },
];

export default function AndroidPage() {
  return (
    <>
      <SiteNav />
      <main className="bg-[var(--bg)]">
        <section className="px-5 pb-14 pt-14 text-center sm:pt-20">
          <Image src="/site/app-icon.png" alt="أيقونة BunnList" width={80} height={80} priority className="mx-auto rounded-[20px] shadow-[0_10px_30px_rgba(74,52,40,0.18)]" />
          <p className="mt-6 inline-flex items-center gap-2 text-[17px] font-semibold text-[var(--accent)]">
            <AndroidGlyph size={18} /> Android
          </p>
          <h1 className="mx-auto mt-2 max-w-[16ch] text-[40px] font-bold leading-[1.1] tracking-tight sm:text-[60px]">BunnList على Google Play.</h1>
          <p className="mx-auto mt-5 max-w-[38ch] text-[19px] leading-relaxed text-[var(--ink-2)]">
            حمّله من المتجر بضغطة، والتحديثات توصلك لحالها.
          </p>
          <div className="mt-8">
            <a
              href="/get?p=android&from=android-page"
              className="inline-flex items-center gap-2 rounded-full bg-[var(--ink)] px-6 py-3 text-[17px] font-medium text-[var(--bg)] transition-opacity hover:opacity-85"
            >
              <AndroidGlyph size={16} />
              حمّله من Google Play
            </a>
          </div>
          <p className="mt-4 text-[14px] text-[var(--ink-2)]">{ANDROID_MIN} أو أحدث · مجاني</p>
        </section>

        <section className="bg-[var(--bg-alt)] px-5 py-16">
          <div className="mx-auto grid max-w-[720px] gap-4">
            {notes.map((n) => (
              <div key={n.title} className="rounded-[24px] bg-[var(--card)] p-5 shadow-[0_1px_0_var(--line)]">
                <h2 className="text-[19px] font-semibold">{n.title}</h2>
                <p className="mt-1 text-[16px] leading-relaxed text-[var(--ink-2)]">{n.body}</p>
              </div>
            ))}
            <p className="mt-2 text-center text-[15px] text-[var(--ink-2)]">
              واجهتك مشكلة؟{" "}
              <a className="font-medium text-[var(--accent)] underline-offset-4 hover:underline" href={`mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent("BunnList على Android")}`}>
                راسلنا
              </a>{" "}
              واكتب لنا نوع جوالك.
            </p>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}

import Link from "next/link";
import {
  ArrowRight,
  Award,
  BookOpen,
  Briefcase,
  Building2,
  CheckCircle2,
  GraduationCap,
  ShieldCheck,
} from "lucide-react";
import { JsonLd } from "@/shared/components/seo/JsonLd";
import {
  buildFaqSchema,
  buildWebSiteSchema,
} from "@/shared/lib/seo/json-ld";
import { buildPageMetadata } from "@/shared/lib/seo/metadata";
import { PublicMobileNav } from "@/shared/components/PublicMobileNav";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/shared/components/ui/card";

export const metadata = buildPageMetadata({
  title: "Nexorium Ed Tech — Pan-India Skills, Verified Students & Placements",
  description:
    "Connecting students across partner, non-partner, and regional Indian colleges with industry courses, collaborative projects, verified certificates, internships, and placements.",
  path: "/",
});

const HOME_FAQS = [
  {
    question: "Can students from non-partner or unlisted Indian colleges join Nexorium Ed Tech?",
    answer:
      "Yes. Any student across India can register under three paths: Partner College, Non-Partner College, or College Not Listed (which creates an admin-reviewed addition request).",
  },
  {
    question: "How does Nexorium verify student academic enrollment?",
    answer:
      "Nexorium uses zero-trust server-side verification via institutional domain email matching, partner college approved student whitelists, or private ID-proof document review.",
  },
  {
    question: "Are Nexorium certificates publicly verifiable by employers?",
    answer:
      "Yes. Every issued course completion certificate includes a unique high-entropy verification code with a public verification page and one-click LinkedIn credential sharing.",
  },
];

const HOW_IT_WORKS = [
  {
    step: "01",
    title: "Verify Your College Identity",
    description:
      "Choose Partner College, Non-Partner College, or submit an unlisted campus request with private ID verification.",
  },
  {
    step: "02",
    title: "Learn, Build & Get Graded",
    description:
      "Complete structured HLS video courses, submit deadline-enforced assignments, and collaborate on mentor-reviewed projects.",
  },
  {
    step: "03",
    title: "Earn Credentials & Apply",
    description:
      "Unlock publicly verifiable certificates and apply to eligibility-matched internships and campus placements.",
  },
];

export default function PublicHomePage() {
  return (
    <div className="flex min-h-screen flex-col bg-[#FAFAF9] text-[#1C1917]">
      <JsonLd data={buildWebSiteSchema()} />
      <JsonLd data={buildFaqSchema(HOME_FAQS)} />

      <header className="sticky top-0 z-40 border-b border-[#E7E5E4] bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link
            href="/"
            className="flex items-center gap-2 text-lg font-bold tracking-tight text-[#1C1917]"
          >
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#047857] text-white">
              <GraduationCap className="h-4 w-4" aria-hidden="true" />
            </span>
            <span>Nexorium</span>
          </Link>
          <nav aria-label="Primary" className="hidden items-center gap-6 text-sm font-medium md:flex">
            <Link href="/courses" className="text-[#57534E] transition-colors hover:text-[#047857]">
              Courses
            </Link>
            <Link href="/colleges" className="text-[#57534E] transition-colors hover:text-[#047857]">
              Colleges
            </Link>
            <Link href="/careers" className="text-[#57534E] transition-colors hover:text-[#047857]">
              Careers
            </Link>
            <div className="flex items-center gap-2.5 pl-2">
              <Link
                href="/login"
                className="inline-flex h-9 items-center justify-center rounded-lg border border-[#E7E5E4] bg-white px-4 text-xs font-semibold text-[#1C1917] transition-colors hover:bg-[#ECFDF5] hover:text-[#065F46]"
              >
                Sign in
              </Link>
              <Link
                href="/register"
                className="inline-flex h-9 items-center justify-center rounded-lg bg-[#047857] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#065F46]"
              >
                Get Started
              </Link>
            </div>
          </nav>
          <PublicMobileNav />
        </div>
      </header>

      <main id="main-content" className="flex-1">
        {/* Hero */}
        <section className="mx-auto max-w-5xl px-4 py-16 text-center sm:px-6 sm:py-24">
          <div className="mx-auto mb-6 inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-[#ECFDF5] px-3.5 py-1 text-xs font-semibold text-[#065F46]">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            Built for Indian Colleges &amp; Verified Student Careers
          </div>
          <h1 className="mx-auto max-w-4xl text-3xl font-bold tracking-tight text-[#1C1917] sm:text-5xl sm:leading-[1.15]">
            Industry Skills, Verified Credentials &amp; Real Career Pathways for Every Campus
          </h1>
          <p className="mx-auto mt-6 max-w-2xl text-base leading-relaxed text-[#57534E] sm:text-lg">
            Whether you study at a partner university, a non-partner college, or a regional
            institute, Nexorium unites verified academic identity with structured courses,
            mentored team projects, internships, and placement drives.
          </p>
          <div className="mt-9 flex flex-wrap justify-center gap-3">
            <Link
              href="/register"
              className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-[#047857] px-6 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-[#065F46]"
            >
              Register as a Student
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link
              href="/courses"
              className="inline-flex h-11 items-center justify-center rounded-lg border border-[#E7E5E4] bg-white px-6 text-sm font-semibold text-[#1C1917] transition-colors hover:bg-[#ECFDF5] hover:border-[#047857]/30 hover:text-[#065F46]"
            >
              Explore Course Catalog
            </Link>
          </div>
        </section>

        {/* How It Works */}
        <section aria-labelledby="how-it-works" className="border-y border-[#E7E5E4] bg-white py-16">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="mx-auto max-w-2xl text-center">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#047857]">
                How It Works
              </p>
              <h2 id="how-it-works" className="mt-2 text-2xl font-bold tracking-tight text-[#1C1917] sm:text-3xl">
                Three steps from campus to career readiness
              </h2>
            </div>
            <div className="mt-10 grid gap-6 md:grid-cols-3">
              {HOW_IT_WORKS.map((item) => (
                <div
                  key={item.step}
                  className="rounded-xl border border-[#E7E5E4] bg-[#FAFAF9] p-6"
                >
                  <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-[#ECFDF5] text-sm font-bold text-[#047857]">
                    {item.step}
                  </span>
                  <h3 className="mt-4 text-base font-semibold text-[#1C1917]">
                    {item.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#57534E]">
                    {item.description}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Platform Pillars */}
        <section aria-labelledby="platform-pillars" className="py-16">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="mx-auto max-w-2xl text-center">
              <h2 id="platform-pillars" className="text-2xl font-bold tracking-tight text-[#1C1917] sm:text-3xl">
                Built for Pan-India Academic Trust &amp; Employability
              </h2>
            </div>
            <div className="mt-10 grid gap-6 md:grid-cols-2 lg:grid-cols-4">
              <Card className="transition-colors hover:border-[#047857]/40">
                <CardHeader>
                  <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-[#ECFDF5] text-[#047857]">
                    <Building2 className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <CardTitle className="mt-3 text-base">3-Path College Onboarding</CardTitle>
                  <CardDescription>
                    Partner colleges, non-partner colleges, and unlisted college requests across India.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <Link href="/colleges" className="text-sm font-semibold text-[#047857] hover:underline">
                    Browse Colleges Directory →
                  </Link>
                </CardContent>
              </Card>

              <Card className="transition-colors hover:border-[#047857]/40">
                <CardHeader>
                  <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-[#ECFDF5] text-[#047857]">
                    <BookOpen className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <CardTitle className="mt-3 text-base">Structured LMS &amp; Projects</CardTitle>
                  <CardDescription>
                    Protected HLS video lessons, graded assignments, and mentor-reviewed team milestones.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <Link href="/courses" className="text-sm font-semibold text-[#047857] hover:underline">
                    View All Courses →
                  </Link>
                </CardContent>
              </Card>

              <Card className="transition-colors hover:border-[#047857]/40">
                <CardHeader>
                  <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-[#FFF7ED] text-[#C2410C]">
                    <Award className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <CardTitle className="mt-3 text-base">Verifiable Credentials</CardTitle>
                  <CardDescription>
                    High-entropy completion certificates with public verification and LinkedIn sharing.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <Link href="/login" className="text-sm font-semibold text-[#C2410C] hover:underline">
                    Claim Your Credentials →
                  </Link>
                </CardContent>
              </Card>

              <Card className="transition-colors hover:border-[#047857]/40">
                <CardHeader>
                  <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-[#ECFDF5] text-[#047857]">
                    <Briefcase className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <CardTitle className="mt-3 text-base">Internships &amp; Placements</CardTitle>
                  <CardDescription>
                    Eligibility-matched drives for verified students across partner organizations.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <Link href="/careers" className="text-sm font-semibold text-[#047857] hover:underline">
                    Explore Open Drives →
                  </Link>
                </CardContent>
              </Card>
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section aria-labelledby="faq-heading" className="border-t border-[#E7E5E4] bg-white py-16">
          <div className="mx-auto max-w-4xl px-4 sm:px-6">
            <h2 id="faq-heading" className="text-center text-2xl font-bold tracking-tight text-[#1C1917] sm:text-3xl">
              Frequently Asked Questions
            </h2>
            <div className="mt-8 space-y-4">
              {HOME_FAQS.map((faq) => (
                <Card key={faq.question}>
                  <CardHeader>
                    <CardTitle className="flex items-start gap-2.5 text-base">
                      <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#047857]" aria-hidden="true" />
                      <span>{faq.question}</span>
                    </CardTitle>
                    <CardDescription className="pl-7 text-[#57534E]">
                      {faq.answer}
                    </CardDescription>
                  </CardHeader>
                </Card>
              ))}
            </div>
          </div>
        </section>

        {/* Final CTA */}
        <section className="mx-auto max-w-5xl px-4 py-16 sm:px-6">
          <div className="rounded-2xl border border-emerald-200 bg-[#ECFDF5] px-6 py-12 text-center sm:px-12">
            <h2 className="text-2xl font-bold tracking-tight text-[#1C1917] sm:text-3xl">
              Ready to build verified skills?
            </h2>
            <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-[#57534E] sm:text-base">
              Create your student account, complete academic verification, and start learning today.
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Link
                href="/register"
                className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-[#047857] px-6 text-sm font-semibold text-white transition-colors hover:bg-[#065F46]"
              >
                Create Free Account
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                href="/colleges"
                className="inline-flex h-11 items-center justify-center rounded-lg border border-emerald-300 bg-white px-6 text-sm font-semibold text-[#065F46] transition-colors hover:bg-emerald-50"
              >
                Check Your College
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#E7E5E4] bg-white py-10 text-sm text-[#57534E]">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="space-y-1">
            <p className="font-bold text-[#1C1917]">Nexorium Ed Tech</p>
            <p className="text-xs text-[#6B7280]">
              &copy; {new Date().getUTCFullYear()} Nexorium Ed Tech. All rights reserved.
            </p>
          </div>
          <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-2 text-xs font-medium">
            <Link href="/courses" className="hover:text-[#047857]">Courses</Link>
            <Link href="/colleges" className="hover:text-[#047857]">Colleges</Link>
            <Link href="/careers" className="hover:text-[#047857]">Careers</Link>
            <Link href="/login" className="hover:text-[#047857]">Sign in</Link>
            <Link href="/register" className="hover:text-[#047857]">Register</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}

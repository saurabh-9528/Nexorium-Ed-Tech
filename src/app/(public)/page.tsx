import Link from "next/link";
import { ArrowRight, Award, BookOpen, Briefcase, Building2, ShieldCheck } from "lucide-react";
import { JsonLd } from "@/shared/components/seo/JsonLd";
import {
  buildFaqSchema,
  buildWebSiteSchema,
} from "@/shared/lib/seo/json-ld";
import { buildPageMetadata } from "@/shared/lib/seo/metadata";
import { Button } from "@/shared/components/ui/button";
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

export default function PublicHomePage() {
  return (
    <div className="flex min-h-screen flex-col bg-white text-slate-900">
      <JsonLd data={buildWebSiteSchema()} />
      <JsonLd data={buildFaqSchema(HOME_FAQS)} />

      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <Link href="/" className="text-lg font-bold tracking-tight text-slate-900">
            Nexorium Ed Tech
          </Link>
          <nav aria-label="Primary" className="flex items-center gap-4 text-sm">
            <Link href="/courses" className="text-slate-600 hover:text-slate-900">
              Courses
            </Link>
            <Link href="/colleges" className="text-slate-600 hover:text-slate-900">
              Colleges
            </Link>
            <Link href="/careers" className="text-slate-600 hover:text-slate-900">
              Internships &amp; Careers
            </Link>
            <Link href="/login">
              <Button variant="outline" size="sm">
                Sign in
              </Button>
            </Link>
            <Link href="/register">
              <Button size="sm">Get Started</Button>
            </Link>
          </nav>
        </div>
      </header>

      <main className="flex-1">
        <section className="mx-auto max-w-5xl px-6 py-16 text-center">
          <h1 className="text-4xl font-bold tracking-tight text-slate-900 sm:text-5xl">
            Pan-India EdTech Connecting Every College Student to Real Careers
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg text-slate-600">
            Whether you study at a partner university, a non-partner campus, or a regional
            institute, Nexorium pairs verified academic identity with industry courses,
            mentored projects, internships, and placement drives.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link href="/register">
              <Button size="lg">
                Register as a Student
                <ArrowRight className="h-4 w-4" />
              </Button>
            </Link>
            <Link href="/courses">
              <Button variant="outline" size="lg">
                Explore Course Catalog
              </Button>
            </Link>
          </div>
        </section>

        <section
          aria-labelledby="platform-pillars"
          className="border-t border-slate-200 bg-slate-50 py-14"
        >
          <div className="mx-auto max-w-6xl px-6">
            <h2
              id="platform-pillars"
              className="text-center text-2xl font-bold text-slate-900"
            >
              Built for Pan-India Academic Trust &amp; Employability
            </h2>
            <div className="mt-8 grid gap-6 md:grid-cols-2 lg:grid-cols-4">
              <Card>
                <CardHeader>
                  <Building2 className="h-6 w-6 text-slate-800" />
                  <CardTitle className="mt-2 text-base">3-Path College Onboarding</CardTitle>
                  <CardDescription>
                    Partner colleges, non-partner colleges, and unlisted college requests across all Indian states.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <Link href="/colleges" className="text-sm font-medium underline">
                    Browse Colleges Directory
                  </Link>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <BookOpen className="h-6 w-6 text-slate-800" />
                  <CardTitle className="mt-2 text-base">Structured LMS &amp; Projects</CardTitle>
                  <CardDescription>
                    Video lessons, graded assignments, and mentor-reviewed team milestones.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <Link href="/courses" className="text-sm font-medium underline">
                    View All Courses
                  </Link>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <Award className="h-6 w-6 text-slate-800" />
                  <CardTitle className="mt-2 text-base">Verifiable Credentials</CardTitle>
                  <CardDescription>
                    Tamper-evident completion certificates with public verification and LinkedIn sharing.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <Link href="/login" className="text-sm font-medium underline">
                    Claim Your Credentials
                  </Link>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <Briefcase className="h-6 w-6 text-slate-800" />
                  <CardTitle className="mt-2 text-base">Internships &amp; Placements</CardTitle>
                  <CardDescription>
                    Eligibility-matched drives for verified students across India.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <Link href="/careers" className="text-sm font-medium underline">
                    Explore Open Drives
                  </Link>
                </CardContent>
              </Card>
            </div>
          </div>
        </section>

        <section aria-labelledby="faq-heading" className="mx-auto max-w-4xl px-6 py-14">
          <h2 id="faq-heading" className="text-2xl font-bold text-slate-900">
            Frequently Asked Questions
          </h2>
          <div className="mt-6 space-y-4">
            {HOME_FAQS.map((faq) => (
              <Card key={faq.question}>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <ShieldCheck className="h-4 w-4 text-emerald-600" />
                    {faq.question}
                  </CardTitle>
                  <CardDescription className="text-slate-700">
                    {faq.answer}
                  </CardDescription>
                </CardHeader>
              </Card>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-slate-50 py-8 text-sm text-slate-600">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6">
          <p>&copy; {new Date().getUTCFullYear()} Nexorium Ed Tech. All rights reserved.</p>
          <div className="flex gap-4">
            <Link href="/courses" className="hover:text-slate-900">
              Courses
            </Link>
            <Link href="/colleges" className="hover:text-slate-900">
              Colleges
            </Link>
            <Link href="/careers" className="hover:text-slate-900">
              Careers
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}

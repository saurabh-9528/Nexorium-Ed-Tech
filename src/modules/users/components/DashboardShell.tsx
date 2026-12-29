import Link from "next/link";
import {
  Award,
  BarChart3,
  Bell,
  BookOpen,
  Briefcase,
  ClipboardCheck,
  FolderGit2,
  GraduationCap,
  MessageSquare,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Users,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/shared/components/ui/alert";
import { Badge } from "@/shared/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/shared/components/ui/card";
import { LogoutButton } from "@/modules/auth/components/LogoutButton";
import type { AuthenticatedContext } from "@/modules/auth/types/auth.types";

interface DashboardShellProps {
  context: AuthenticatedContext;
  hasVerifiedStudentProfile: boolean;
}

const tileClass =
  "flex items-center gap-3 rounded-xl border border-[#E7E5E4] bg-white px-4 py-3 text-sm font-medium text-[#1C1917] transition-colors hover:border-[#047857]/40 hover:bg-[#ECFDF5] hover:text-[#065F46]";

export function DashboardShell({
  context,
  hasVerifiedStudentProfile,
}: DashboardShellProps) {
  const isStudent = context.activeRoles.includes("student");
  const isPartnerOrAdmin =
    context.activeRoles.includes("partner") ||
    context.activeRoles.includes("platform_admin") ||
    context.activeRoles.includes("super_admin");
  const isInstructorOrAdmin =
    context.activeRoles.includes("instructor") ||
    context.activeRoles.includes("platform_admin") ||
    context.activeRoles.includes("super_admin");
  const isPlatformOrSuperAdmin =
    context.activeRoles.includes("super_admin") ||
    context.activeRoles.includes("platform_admin");
  const isVerifierAdmin =
    context.activeRoles.includes("super_admin") ||
    context.activeRoles.includes("platform_admin") ||
    (context.activeRoles.includes("college_admin") && Boolean(context.partnerCollegeId));
  const canViewAnalytics = isStudent || isVerifierAdmin;

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E7E5E4] pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#1C1917]">
            Welcome back, {context.profile.fullName}
          </h1>
          <p className="mt-1 text-sm text-[#57534E]">
            Authoritative workspace tailored to your active roles.
          </p>
        </div>
        <LogoutButton />
      </div>

      {isStudent && !hasVerifiedStudentProfile && (
        <Alert variant="warning">
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
            <div className="space-y-2">
              <AlertTitle>College verification pending</AlertTitle>
              <AlertDescription className="space-y-3">
                <p>
                  Your student account is active, but college verification has not been
                  completed yet. Paid course enrollments, certificates, internships, and
                  placement applications unlock after verification.
                </p>
                <Link
                  href="/dashboard/onboarding"
                  className="inline-flex h-9 items-center justify-center rounded-lg bg-[#047857] px-4 text-xs font-semibold text-white hover:bg-[#065F46]"
                >
                  Complete College Verification
                </Link>
              </AlertDescription>
            </div>
          </div>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-[#047857]" aria-hidden="true" />
            Account &amp; Role Overview
          </CardTitle>
          <CardDescription>
            Server-verified identity and assigned access boundaries.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-[#6B7280]">Email</p>
            <p className="mt-1 text-sm font-medium text-[#1C1917]">{context.email}</p>
          </div>
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-[#6B7280]">Account Status</p>
            <div className="mt-1">
              <Badge
                variant={
                  context.profile.accountStatus === "active" ? "success" : "warning"
                }
              >
                {context.profile.accountStatus}
              </Badge>
            </div>
          </div>
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-[#6B7280]">Active Roles</p>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {context.activeRoles.map((role) => (
                <Badge key={role} variant="secondary">
                  {role}
                </Badge>
              ))}
            </div>
          </div>
          {context.partnerCollegeId && (
            <div className="sm:col-span-2 lg:col-span-3">
              <p className="text-xs font-medium uppercase tracking-wide text-[#6B7280]">
                Partner College Tenant
              </p>
              <p className="mt-1 font-mono text-xs text-[#57534E]">
                {context.partnerCollegeId}
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      <section aria-labelledby="workspace-actions-heading" className="space-y-3">
        <h2
          id="workspace-actions-heading"
          className="text-sm font-semibold uppercase tracking-wider text-[#57534E]"
        >
          Workspace Modules
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Link href="/courses" className={tileClass}>
            <BookOpen className="h-4 w-4 text-[#047857]" aria-hidden="true" />
            Browse Courses
          </Link>
          {isStudent && (
            <>
              <Link href="/dashboard/courses" className={tileClass}>
                <GraduationCap className="h-4 w-4 text-[#047857]" aria-hidden="true" />
                My Learning
              </Link>
              <Link href="/dashboard/certificates" className={tileClass}>
                <Award className="h-4 w-4 text-[#C2410C]" aria-hidden="true" />
                My Certificates
              </Link>
            </>
          )}
          {isInstructorOrAdmin && (
            <Link href="/dashboard/instructor/courses" className={tileClass}>
              <BookOpen className="h-4 w-4 text-[#047857]" aria-hidden="true" />
              Instructor Studio
            </Link>
          )}
          <Link href="/dashboard/projects" className={tileClass}>
            <FolderGit2 className="h-4 w-4 text-[#047857]" aria-hidden="true" />
            Projects
          </Link>
          <Link href="/dashboard/internships" className={tileClass}>
            <Briefcase className="h-4 w-4 text-[#047857]" aria-hidden="true" />
            Internships
          </Link>
          <Link href="/dashboard/placements" className={tileClass}>
            <Briefcase className="h-4 w-4 text-[#047857]" aria-hidden="true" />
            Placements
          </Link>
          <Link href="/dashboard/community" className={tileClass}>
            <MessageSquare className="h-4 w-4 text-[#047857]" aria-hidden="true" />
            Community &amp; Q&amp;A
          </Link>
          <Link href="/dashboard/notifications" className={tileClass}>
            <Bell className="h-4 w-4 text-[#047857]" aria-hidden="true" />
            Notifications
          </Link>
          {canViewAnalytics && (
            <Link href="/dashboard/analytics" className={tileClass}>
              <BarChart3 className="h-4 w-4 text-[#047857]" aria-hidden="true" />
              Analytics
            </Link>
          )}
          {isPartnerOrAdmin && (
            <Link href="/dashboard/partner" className={tileClass}>
              <Briefcase className="h-4 w-4 text-[#C2410C]" aria-hidden="true" />
              Partner Portal
            </Link>
          )}
          {isVerifierAdmin && (
            <Link href="/dashboard/admin/verifications" className={tileClass}>
              <ClipboardCheck className="h-4 w-4 text-[#047857]" aria-hidden="true" />
              Verification Reviews
            </Link>
          )}
          {isPlatformOrSuperAdmin && (
            <>
              <Link href="/dashboard/admin/users" className={tileClass}>
                <Users className="h-4 w-4 text-[#047857]" aria-hidden="true" />
                User Administration
              </Link>
              <Link href="/dashboard/admin/audit-logs" className={tileClass}>
                <Shield className="h-4 w-4 text-[#047857]" aria-hidden="true" />
                Audit Logs
              </Link>
            </>
          )}
        </div>
      </section>
    </div>
  );
}

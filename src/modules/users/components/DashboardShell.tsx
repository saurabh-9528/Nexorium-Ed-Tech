import Link from "next/link";
import { ShieldAlert, ShieldCheck } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/shared/components/ui/alert";
import { Badge } from "@/shared/components/ui/badge";
import { Button } from "@/shared/components/ui/button";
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

  return (
    <div className="mx-auto max-w-5xl px-6 py-8">
      <header className="mb-8 flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Nexorium Ed Tech
          </h1>
          <p className="text-sm text-slate-600">
            Welcome, {context.profile.fullName}
          </p>
        </div>
        <LogoutButton />
      </header>

      <div className="space-y-6">
        {isStudent && !hasVerifiedStudentProfile && (
          <Alert variant="warning">
            <div className="flex items-start gap-3">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0" />
              <div>
                <AlertTitle>College verification pending</AlertTitle>
                <AlertDescription className="space-y-3">
                  <p>
                    Your student account is active, but college verification has not been
                    completed yet. Paid course enrollments, certificates, internships, and
                    placement applications unlock after verification.
                  </p>
                  <Link href="/dashboard/onboarding" className="inline-block">
                    <Button size="sm">Complete College Verification</Button>
                  </Link>
                </AlertDescription>
              </div>
            </div>
          </Alert>
        )}

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-emerald-600" />
              Account &amp; Role Overview
            </CardTitle>
            <CardDescription>
              Authoritative server-verified identity and role assignments.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div>
              <p className="text-xs font-medium uppercase text-slate-500">Email</p>
              <p className="mt-1 text-sm text-slate-900">{context.email}</p>
            </div>
            <div>
              <p className="text-xs font-medium uppercase text-slate-500">Account Status</p>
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
              <p className="text-xs font-medium uppercase text-slate-500">Active Roles</p>
              <div className="mt-1 flex flex-wrap gap-2">
                {context.activeRoles.map((role) => (
                  <Badge key={role} variant="secondary">
                    {role}
                  </Badge>
                ))}
              </div>
            </div>
            {context.partnerCollegeId && (
              <div>
                <p className="text-xs font-medium uppercase text-slate-500">
                  Partner College Tenant
                </p>
                <p className="mt-1 font-mono text-xs text-slate-700">
                  {context.partnerCollegeId}
                </p>
              </div>
            )}
            <div className="flex flex-wrap gap-2 sm:col-span-2">
              <Link href="/courses">
                <Button variant="outline" size="sm">
                  Browse Courses
                </Button>
              </Link>
              {isStudent && (
                <>
                  <Link href="/dashboard/courses">
                    <Button variant="outline" size="sm">
                      My Learning
                    </Button>
                  </Link>
                  <Link href="/dashboard/certificates">
                    <Button variant="outline" size="sm">
                      My Certificates
                    </Button>
                  </Link>
                </>
              )}
              {isInstructorOrAdmin && (
                <Link href="/dashboard/instructor/courses">
                  <Button variant="outline" size="sm">
                    Instructor Studio
                  </Button>
                </Link>
              )}
              <Link href="/dashboard/projects">
                <Button variant="outline" size="sm">
                  Projects
                </Button>
              </Link>
              <Link href="/dashboard/internships">
                <Button variant="outline" size="sm">
                  Internships
                </Button>
              </Link>
              <Link href="/dashboard/placements">
                <Button variant="outline" size="sm">
                  Placements
                </Button>
              </Link>
              <Link href="/dashboard/community">
                <Button variant="outline" size="sm">
                  Community
                </Button>
              </Link>
              <Link href="/dashboard/notifications">
                <Button variant="outline" size="sm">
                  Notifications
                </Button>
              </Link>
              <Link href="/dashboard/analytics">
                <Button variant="outline" size="sm">
                  Analytics
                </Button>
              </Link>
              {isPartnerOrAdmin && (
                <Link href="/dashboard/partner">
                  <Button variant="outline" size="sm">
                    Partner Portal
                  </Button>
                </Link>
              )}
              {isVerifierAdmin && (
                <Link href="/dashboard/admin/verifications">
                  <Button variant="outline" size="sm">
                    Verification Review Workspace
                  </Button>
                </Link>
              )}
              {isPlatformOrSuperAdmin && (
                <Link href="/dashboard/admin/audit-logs">
                  <Button variant="outline" size="sm">
                    Audit Logs
                  </Button>
                </Link>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

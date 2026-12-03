import Link from "next/link";
import { Briefcase } from "lucide-react";
import { Badge } from "@/shared/components/ui/badge";
import { Button } from "@/shared/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/shared/components/ui/card";
import type { OpportunityDTO } from "@/modules/internships/types/internships.types";

export function PublicCareersDirectory({
  opportunities,
}: {
  opportunities: OpportunityDTO[];
}) {
  return (
    <div className="mx-auto max-w-6xl space-y-6 px-6 py-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900">
            Internships &amp; Placement Drives Across India
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Explore open internships and full-time placement roles. Verify your student profile to apply.
          </p>
        </div>
        <Link href="/dashboard/onboarding">
          <Button>Verify Student Profile to Apply</Button>
        </Link>
      </div>

      {opportunities.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-slate-500">
            No active public drives at the moment. Register to get notified when new partner roles open.
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {opportunities.map((opp) => (
            <Card key={opp.id}>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle className="flex items-center gap-2 text-lg">
                    <Briefcase className="h-4 w-4 text-slate-700" />
                    {opp.title}
                  </CardTitle>
                  <div className="flex gap-2">
                    <Badge variant="secondary">{opp.opportunityType}</Badge>
                    <Badge variant="outline">{opp.locationMode}</Badge>
                  </div>
                </div>
                <CardDescription>
                  {opp.organizationName} • {opp.stipendOrCtcText}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="line-clamp-3 text-sm text-slate-600">
                  {opp.description}
                </p>
                <Link href="/register">
                  <Button size="sm" variant="outline">
                    Sign up &amp; Verify to Apply
                  </Button>
                </Link>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

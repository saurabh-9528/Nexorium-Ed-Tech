import Link from "next/link";
import { Briefcase } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/shared/components/ui/alert";
import { Badge } from "@/shared/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/shared/components/ui/card";
import type { OpportunityDTO } from "@/modules/internships/types/internships.types";

interface PublicCareersDirectoryProps {
  opportunities?: OpportunityDTO[];
  internships?: OpportunityDTO[];
  placements?: OpportunityDTO[];
  internshipsError?: boolean;
  placementsError?: boolean;
}

function OpportunitySection({
  heading,
  items,
  hasError,
  emptyCopy,
  testIdPrefix,
}: {
  heading: string;
  items: OpportunityDTO[];
  hasError: boolean;
  emptyCopy: string;
  testIdPrefix: string;
}) {
  return (
    <section className="space-y-4">
      <h2 className="text-xl font-semibold text-slate-900">{heading}</h2>
      {hasError ? (
        <Alert variant="destructive" data-testid={`${testIdPrefix}-error`}>
          <AlertTitle>{heading} Temporarily Unavailable</AlertTitle>
          <AlertDescription>
            We could not load {heading.toLowerCase()} right now due to a temporary service issue. Please try again shortly.
          </AlertDescription>
        </Alert>
      ) : items.length === 0 ? (
        <Card>
          <CardContent
            className="py-10 text-center text-sm text-slate-500"
            data-testid={`${testIdPrefix}-empty`}
          >
            {emptyCopy}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {items.map((opp) => (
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
                <Link
                  href="/register"
                  className="inline-flex h-8 items-center justify-center rounded-md border border-slate-200 bg-white px-3 text-xs font-medium text-slate-900 transition-colors hover:bg-slate-50"
                >
                  Sign up &amp; Verify to Apply
                </Link>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </section>
  );
}

export function PublicCareersDirectory({
  opportunities,
  internships,
  placements,
  internshipsError = false,
  placementsError = false,
}: PublicCareersDirectoryProps) {
  const internshipList =
    internships ??
    (opportunities ?? []).filter((o) => o.opportunityType === "internship");
  const placementList =
    placements ??
    (opportunities ?? []).filter((o) => o.opportunityType === "placement");

  return (
    <main id="main-content" className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-6 sm:py-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900">
            Internships &amp; Placement Drives Across India
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Explore open internships and full-time placement roles. Verify your student profile to apply.
          </p>
        </div>
        <Link
          href="/dashboard/onboarding"
          className="inline-flex h-10 items-center justify-center rounded-lg bg-[#047857] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#065F46]"
        >
          Verify Student Profile to Apply
        </Link>
      </div>

      <OpportunitySection
        heading="Open Internships"
        items={internshipList}
        hasError={internshipsError}
        emptyCopy="No active internship drives at the moment. Register to get notified when new partner roles open."
        testIdPrefix="careers-internships"
      />

      <OpportunitySection
        heading="Campus & Full-Time Placements"
        items={placementList}
        hasError={placementsError}
        emptyCopy="No active placement drives at the moment. Register to get notified when new partner roles open."
        testIdPrefix="careers-placements"
      />
    </main>
  );
}

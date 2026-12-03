"use client";

import * as React from "react";
import Link from "next/link";
import { Building2, Search } from "lucide-react";
import { Badge } from "@/shared/components/ui/badge";
import { Button } from "@/shared/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/shared/components/ui/card";
import { Input } from "@/shared/components/ui/input";
import type { CollegeDTO } from "@/modules/colleges/types/colleges.types";

export function PublicCollegesDirectory({
  initialColleges,
}: {
  initialColleges: CollegeDTO[];
}) {
  const [colleges, setColleges] = React.useState(initialColleges);
  const [q, setQ] = React.useState("");
  const [state, setState] = React.useState("");
  const [district, setDistrict] = React.useState("");
  const [loading, setLoading] = React.useState(false);

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set("q", q.trim());
      if (state.trim()) params.set("state", state.trim());
      if (district.trim()) params.set("district", district.trim());
      const res = await fetch(`/api/v1/colleges?${params.toString()}`);
      const payload = (await res.json()) as { success: boolean; data?: CollegeDTO[] };
      if (res.ok && payload.success && payload.data) {
        setColleges(payload.data);
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-6 py-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900">
            Indian Colleges &amp; Universities Directory
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Search partner and non-partner colleges across India, or request to list your campus.
          </p>
        </div>
        <Link href="/register">
          <Button>Register Your College / Join as Student</Button>
        </Link>
      </div>

      <form onSubmit={handleSearch} className="grid gap-3 sm:grid-cols-4">
        <Input
          placeholder="College name..."
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <Input
          placeholder="State (e.g. Maharashtra)"
          value={state}
          onChange={(e) => setState(e.target.value)}
        />
        <Input
          placeholder="District"
          value={district}
          onChange={(e) => setDistrict(e.target.value)}
        />
        <Button type="submit" disabled={loading}>
          <Search className="h-4 w-4" />
          Search Colleges
        </Button>
      </form>

      {colleges.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-sm text-slate-500">
            No colleges matched your filter. Can&apos;t find your campus? Register and submit an unlisted college request!
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {colleges.map((c) => (
            <Card key={c.id}>
              <CardHeader>
                <div className="flex items-start justify-between gap-2">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Building2 className="h-4 w-4 shrink-0 text-slate-700" />
                    {c.name}
                  </CardTitle>
                  <Badge variant={c.isPartner ? "success" : "secondary"}>
                    {c.isPartner ? "Partner" : "Listed"}
                  </Badge>
                </div>
                <CardDescription>
                  {c.universityName} • {c.district}, {c.state}
                </CardDescription>
              </CardHeader>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

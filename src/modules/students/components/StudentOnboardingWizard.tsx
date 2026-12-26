"use client";

import * as React from "react";
import { AlertCircle, CheckCircle2, FileUp, Search, ShieldAlert } from "lucide-react";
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
import { Input } from "@/shared/components/ui/input";
import { Label } from "@/shared/components/ui/label";
import type { CollegeDTO } from "@/modules/colleges/types/colleges.types";
import type {
  RegistrationCategory,
  StudentProfileDTO,
} from "@/modules/students/types/students.types";

export function StudentOnboardingWizard({
  initialProfile,
}: {
  initialProfile: StudentProfileDTO | null;
}) {
  const [profile, setProfile] = React.useState<StudentProfileDTO | null>(initialProfile);
  const [category, setCategory] = React.useState<RegistrationCategory>(
    initialProfile?.registrationCategory ?? "partner_college"
  );
  const [searchQuery, setSearchQuery] = React.useState("");
  const [colleges, setColleges] = React.useState<CollegeDTO[]>([]);
  const [selectedCollege, setSelectedCollege] = React.useState<CollegeDTO | null>(null);

  // Unlisted college request fields (Path C)
  const [unlistedName, setUnlistedName] = React.useState(
    initialProfile?.collegeNameSnapshot ?? ""
  );
  const [unlistedWebsite, setUnlistedWebsite] = React.useState("");
  const [collegeAdditionRequestId, setCollegeAdditionRequestId] = React.useState<
    string | null
  >(initialProfile?.collegeAdditionRequestId ?? null);

  // Academic fields
  const [state, setState] = React.useState(initialProfile?.state ?? "");
  const [district, setDistrict] = React.useState(initialProfile?.district ?? "");
  const [universityName, setUniversityName] = React.useState(
    initialProfile?.universityName ?? ""
  );
  const [degree, setDegree] = React.useState(initialProfile?.degree ?? "");
  const [courseName, setCourseName] = React.useState(initialProfile?.course ?? "");
  const [department, setDepartment] = React.useState(initialProfile?.department ?? "");
  const [academicYear, setAcademicYear] = React.useState(
    String(initialProfile?.academicYear ?? 1)
  );
  const [semester, setSemester] = React.useState(String(initialProfile?.semester ?? 1));
  const [rollNumber, setRollNumber] = React.useState(initialProfile?.rollNumber ?? "");

  const [selectedFile, setSelectedFile] = React.useState<File | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);

  function handleSwitchCategory(nextCategory: RegistrationCategory) {
    if (nextCategory === category) return;
    setCategory(nextCategory);
    // Clear incompatible college selection and search results when changing path.
    setSelectedCollege(null);
    setColleges([]);
    setSearchQuery("");
    setError(null);
    setSuccess(null);
    if (nextCategory !== "unlisted_college") {
      setUnlistedWebsite("");
    }
  }

  async function handleSearchColleges() {
    setError(null);
    try {
      const params = new URLSearchParams();
      if (searchQuery.trim()) params.set("q", searchQuery.trim());
      if (category === "partner_college") params.set("isPartner", "true");
      if (category === "non_partner_college") params.set("isPartner", "false");

      const res = await fetch(`/api/v1/colleges?${params.toString()}`);
      const payload = (await res.json().catch(() => null)) as {
        success?: boolean;
        data?: CollegeDTO[];
        error?: { message?: string };
      } | null;
      if (res.ok && payload?.success && payload.data) {
        setColleges(payload.data);
      } else {
        setError(payload?.error?.message ?? "Failed to search colleges.");
      }
    } catch {
      setError("Unable to search colleges right now. Please try again.");
    }
  }

  const trimmedUnlistedName = unlistedName.trim();
  const trimmedUniversity = universityName.trim();
  const trimmedState = state.trim();
  const trimmedDistrict = district.trim();
  const trimmedWebsite = unlistedWebsite.trim();
  const isUnlistedFormComplete =
    trimmedUnlistedName.length >= 3 &&
    trimmedUniversity.length >= 3 &&
    trimmedState.length >= 2 &&
    trimmedDistrict.length >= 2;

  async function handleRequestUnlistedCollege() {
    if (loading || collegeAdditionRequestId) return;
    setError(null);
    setSuccess(null);

    if (trimmedUnlistedName.length < 3) {
      setError("Proposed college name must be at least 3 characters.");
      return;
    }
    if (trimmedUniversity.length < 3) {
      setError("University name is required (at least 3 characters).");
      return;
    }
    if (trimmedState.length < 2) {
      setError("State is required.");
      return;
    }
    if (trimmedDistrict.length < 2) {
      setError("District is required.");
      return;
    }
    if (trimmedWebsite) {
      try {
        new URL(trimmedWebsite);
      } catch {
        setError("Enter a valid official college website URL (e.g. https://gec.ac.in).");
        return;
      }
    }

    setLoading(true);
    try {
      const res = await fetch("/api/v1/colleges/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          collegeName: trimmedUnlistedName,
          universityName: trimmedUniversity,
          state: trimmedState,
          district: trimmedDistrict,
          websiteUrl: trimmedWebsite,
        }),
      });
      const payload = (await res.json().catch(() => null)) as {
        success?: boolean;
        data?: { id: string };
        error?: { message?: string };
      } | null;
      if (!res.ok || !payload?.success || !payload.data) {
        setError(payload?.error?.message ?? "Could not submit unlisted college request.");
        return;
      }
      setCollegeAdditionRequestId(payload.data.id);
      setSuccess(
        "Unlisted college request submitted and pending admin review. Now save your academic profile below."
      );
    } catch {
      setError("Unable to submit unlisted college request right now. Your input is preserved.");
    } finally {
      setLoading(false);
    }
  }

  async function handleSaveAcademics(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setLoading(true);

    try {
      const isResubmit = profile?.verificationStatus === "rejected";
      const endpoint = isResubmit
        ? "/api/v1/students/me/resubmit"
        : "/api/v1/students/me/academics";
      const method = isResubmit ? "POST" : "PUT";

      const res = await fetch(endpoint, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          registrationCategory: category,
          state,
          district,
          universityName,
          collegeId:
            category === "unlisted_college"
              ? null
              : (selectedCollege?.id ?? profile?.collegeId ?? null),
          collegeAdditionRequestId:
            category === "unlisted_college" ? collegeAdditionRequestId : null,
          collegeNameSnapshot:
            category === "unlisted_college"
              ? unlistedName
              : (selectedCollege?.name ?? profile?.collegeNameSnapshot),
          degree,
          courseName,
          department,
          academicYear: Number(academicYear),
          semester: Number(semester),
          rollNumber,
        }),
      });

      const payload = (await res.json()) as {
        success: boolean;
        data?: StudentProfileDTO;
        error?: { message: string };
      };

      if (!res.ok || !payload.success || !payload.data) {
        setError(payload.error?.message ?? "Failed to save academic details.");
        return;
      }

      setProfile(payload.data);
      setSuccess(
        payload.data.verificationStatus === "verified"
          ? `Automatically verified via ${payload.data.verificationMethod}!`
          : payload.data.verificationStatus === "pending_review"
            ? "Your profile is currently pending administrative review. No additional upload is required unless requested."
            : "Academic details saved. Upload your college ID proof to complete verification."
      );
    } catch {
      setError("Unable to save academic details right now. Your input is preserved.");
    } finally {
      setLoading(false);
    }
  }

  async function handleUploadDoc(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!selectedFile) return;
    setError(null);
    setSuccess(null);
    setLoading(true);

    try {
      const formData = new FormData();
      formData.append("file", selectedFile);

      const res = await fetch("/api/v1/students/me/verification-doc", {
        method: "POST",
        body: formData,
      });

      const payload = (await res.json()) as {
        success: boolean;
        data?: StudentProfileDTO;
        error?: { message: string };
      };

      if (!res.ok || !payload.success || !payload.data) {
        setError(payload.error?.message ?? "Failed to upload document.");
        return;
      }

      setProfile(payload.data);
      setSuccess("Verification document uploaded securely and queued for review.");
    } catch {
      setError("Unable to upload document right now. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  const isLockedVerified = profile?.verificationStatus === "verified";

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Student Academic Onboarding &amp; Verification
          </h1>
          <p className="text-sm text-slate-600">
            Select your Indian college path, complete academic details, and verify enrollment.
          </p>
        </div>
        {profile && (
          <Badge
            variant={
              profile.verificationStatus === "verified"
                ? "success"
                : profile.verificationStatus === "rejected"
                  ? "destructive"
                  : "warning"
            }
          >
            {profile.verificationStatus}
          </Badge>
        )}
      </div>

      {profile?.verificationStatus === "verified" && (
        <Alert variant="success">
          <div className="flex items-start gap-2">
            <CheckCircle2 className="mt-0.5 h-5 w-5" />
            <div>
              <AlertTitle>Verified Student</AlertTitle>
              <AlertDescription>
                Verified via <strong>{profile.verificationMethod}</strong> for{" "}
                <strong>{profile.collegeNameSnapshot}</strong>.
              </AlertDescription>
            </div>
          </div>
        </Alert>
      )}

      {profile?.verificationStatus === "rejected" && (
        <Alert variant="destructive">
          <div className="flex items-start gap-2">
            <ShieldAlert className="mt-0.5 h-5 w-5" />
            <div>
              <AlertTitle>
                Verification Rejected (Attempt {profile.resubmissionCount}/3)
              </AlertTitle>
              <AlertDescription>
                Reason: {profile.rejectionReason}. Correct your details below and resubmit.
              </AlertDescription>
            </div>
          </div>
        </Alert>
      )}

      {error && (
        <Alert variant="destructive">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>{error}</AlertDescription>
          </div>
        </Alert>
      )}

      {success && (
        <Alert variant="success">
          <AlertDescription>{success}</AlertDescription>
        </Alert>
      )}

      {!isLockedVerified && (
        <Card>
          <CardHeader>
            <CardTitle>Step 1: Select College Registration Path</CardTitle>
            <CardDescription>
              Choose Partner College (Path A), Non-Partner College (Path B), or request an
              Unlisted College (Path C).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ["partner_college", "Path A: Partner College"],
                  ["non_partner_college", "Path B: Non-Partner College"],
                  ["unlisted_college", "Path C: College Not Listed"],
                ] as const
              ).map(([value, label]) => (
                <Button
                  key={value}
                  type="button"
                  variant={category === value ? "default" : "outline"}
                  onClick={() => handleSwitchCategory(value)}
                  data-testid={`path-button-${value}`}
                >
                  {label}
                </Button>
              ))}
            </div>

            {category !== "unlisted_college" ? (
              <div className="space-y-3">
                <div className="flex gap-2">
                  <Input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search college name across India..."
                  />
                  <Button type="button" variant="outline" onClick={handleSearchColleges}>
                    <Search className="h-4 w-4" />
                    Search
                  </Button>
                </div>
                {colleges.length > 0 && (
                  <div className="max-h-48 space-y-2 overflow-y-auto rounded-md border p-2">
                    {colleges.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setSelectedCollege(c);
                          setState(c.state);
                          setDistrict(c.district);
                          setUniversityName(c.universityName);
                        }}
                        className={`w-full rounded px-3 py-2 text-left text-sm transition-colors ${
                          selectedCollege?.id === c.id
                            ? "bg-slate-900 text-white"
                            : "hover:bg-slate-100"
                        }`}
                      >
                        <div className="font-medium">{c.name}</div>
                        <div className="text-xs opacity-80">
                          {c.universityName} — {c.district}, {c.state}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="grid gap-3 rounded-md border bg-slate-50 p-4 sm:grid-cols-2">
                <div className="space-y-1 sm:col-span-2">
                  <Label htmlFor="unlisted-college-name">Proposed College Name *</Label>
                  <Input
                    id="unlisted-college-name"
                    value={unlistedName}
                    onChange={(e) => setUnlistedName(e.target.value)}
                    placeholder="Government Engineering College..."
                    data-testid="unlisted-college-name-input"
                  />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label htmlFor="unlisted-university">University Name *</Label>
                  <Input
                    id="unlisted-university"
                    value={universityName}
                    onChange={(e) => setUniversityName(e.target.value)}
                    placeholder="State Technical University"
                    data-testid="unlisted-university-input"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="unlisted-state">State *</Label>
                  <Input
                    id="unlisted-state"
                    value={state}
                    onChange={(e) => setState(e.target.value)}
                    placeholder="Uttar Pradesh"
                    data-testid="unlisted-state-input"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="unlisted-district">District *</Label>
                  <Input
                    id="unlisted-district"
                    value={district}
                    onChange={(e) => setDistrict(e.target.value)}
                    placeholder="Lucknow"
                    data-testid="unlisted-district-input"
                  />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label htmlFor="unlisted-website">Official Website URL (optional)</Label>
                  <Input
                    id="unlisted-website"
                    value={unlistedWebsite}
                    onChange={(e) => setUnlistedWebsite(e.target.value)}
                    placeholder="https://gec.ac.in"
                    data-testid="unlisted-website-input"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleRequestUnlistedCollege}
                    disabled={loading || Boolean(collegeAdditionRequestId) || !isUnlistedFormComplete}
                    data-testid="submit-unlisted-college-button"
                  >
                    {collegeAdditionRequestId
                      ? "Request Submitted (Pending Review)"
                      : "Submit Unlisted College Request"}
                  </Button>
                  {!collegeAdditionRequestId && !isUnlistedFormComplete && (
                    <span className="text-xs text-slate-500">
                      Complete college name, university, state, and district to submit.
                    </span>
                  )}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {!isLockedVerified && (
        <Card>
          <CardHeader>
            <CardTitle>Step 2: Academic Details</CardTitle>
          </CardHeader>
          <form onSubmit={handleSaveAcademics}>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>State</Label>
                <Input value={state} onChange={(e) => setState(e.target.value)} required />
              </div>
              <div className="space-y-1">
                <Label>District</Label>
                <Input
                  value={district}
                  onChange={(e) => setDistrict(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label>University Name</Label>
                <Input
                  value={universityName}
                  onChange={(e) => setUniversityName(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1">
                <Label>Degree</Label>
                <Input
                  value={degree}
                  onChange={(e) => setDegree(e.target.value)}
                  placeholder="B.Tech"
                  required
                />
              </div>
              <div className="space-y-1">
                <Label>Course</Label>
                <Input
                  value={courseName}
                  onChange={(e) => setCourseName(e.target.value)}
                  placeholder="Computer Science"
                  required
                />
              </div>
              <div className="space-y-1">
                <Label>Department</Label>
                <Input
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  placeholder="CSE"
                  required
                />
              </div>
              <div className="space-y-1">
                <Label>Roll Number</Label>
                <Input
                  value={rollNumber}
                  onChange={(e) => setRollNumber(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1">
                <Label>Academic Year (1–6)</Label>
                <Input
                  type="number"
                  min={1}
                  max={6}
                  value={academicYear}
                  onChange={(e) => setAcademicYear(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1">
                <Label>Semester (1–12)</Label>
                <Input
                  type="number"
                  min={1}
                  max={12}
                  value={semester}
                  onChange={(e) => setSemester(e.target.value)}
                  required
                />
              </div>
              <div className="sm:col-span-2">
                <Button type="submit" disabled={loading}>
                  {profile?.verificationStatus === "rejected"
                    ? "Resubmit Academic Profile"
                    : "Save Academic Profile"}
                </Button>
              </div>
            </CardContent>
          </form>
        </Card>
      )}

      {profile && !isLockedVerified && profile.verificationStatus !== "pending_review" && (
        <Card>
          <CardHeader>
            <CardTitle>Step 3: Upload College ID Proof</CardTitle>
            <CardDescription>
              Accepted formats: PDF, JPEG, PNG, WebP (max 5 MB). Stored in an encrypted
              private bucket.
            </CardDescription>
          </CardHeader>
          <form onSubmit={handleUploadDoc}>
            <CardContent className="flex flex-wrap items-center gap-4">
              <Input
                type="file"
                accept="application/pdf,image/jpeg,image/png,image/webp"
                onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
              />
              <Button type="submit" disabled={loading || !selectedFile}>
                <FileUp className="h-4 w-4" />
                Upload Verification Document
              </Button>
            </CardContent>
          </form>
        </Card>
      )}

      {profile?.verificationStatus === "pending_review" && (
        <Alert data-testid="pending-review-notice">
          <AlertTitle>Verification Under Review</AlertTitle>
          <AlertDescription>
            Your academic profile and verification request are currently awaiting review. You will be notified as soon as a decision is made.
          </AlertDescription>
        </Alert>
      )}
    </div>
  );
}

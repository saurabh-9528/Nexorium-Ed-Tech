"use client";

import * as React from "react";
import { Award, Check, Copy, ExternalLink, Share2 } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import { buildSocialShareUrls } from "@/modules/certificates/lib/share";

interface CertificateShareActionsProps {
  courseTitle: string;
  certificateNumber: string;
  verificationCode: string;
  issuedAt: string;
}

const linkPrimaryClass =
  "inline-flex h-8 items-center justify-center gap-1.5 rounded-md bg-slate-900 px-3 text-xs font-medium text-white transition-colors hover:bg-slate-800";
const linkOutlineClass =
  "inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-xs font-medium text-slate-900 transition-colors hover:bg-slate-50";

export function CertificateShareActions(props: CertificateShareActionsProps) {
  const [copiedLink, setCopiedLink] = React.useState(false);
  const [copiedBadge, setCopiedBadge] = React.useState(false);
  const [copyError, setCopyError] = React.useState<string | null>(null);

  const urls = buildSocialShareUrls(props);

  async function copyText(value: string, kind: "link" | "badge") {
    setCopyError(null);
    try {
      if (!navigator.clipboard || typeof navigator.clipboard.writeText !== "function") {
        throw new Error("Clipboard unavailable");
      }
      await navigator.clipboard.writeText(value);
      if (kind === "link") {
        setCopiedLink(true);
        window.setTimeout(() => setCopiedLink(false), 2000);
      } else {
        setCopiedBadge(true);
        window.setTimeout(() => setCopiedBadge(false), 2000);
      }
    } catch {
      setCopyError(
        kind === "link"
          ? "Could not copy automatically. Please select and copy the verification URL below."
          : "Could not copy embed badge automatically. Clipboard access was blocked."
      );
    }
  }

  return (
    <div className="space-y-2 pt-2">
      <div className="flex flex-wrap items-center gap-2">
        <a
          href={urls.linkedInAddUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={linkPrimaryClass}
        >
          <Award className="h-4 w-4" />
          Add to LinkedIn Profile
        </a>
        <a
          href={urls.linkedInShareUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={linkOutlineClass}
        >
          <Share2 className="h-4 w-4" />
          Share on LinkedIn
        </a>
        <a
          href={urls.xShareUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={linkOutlineClass}
        >
          <ExternalLink className="h-4 w-4" />
          Share on X
        </a>
        <a
          href={urls.whatsappShareUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={linkOutlineClass}
        >
          WhatsApp
        </a>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => void copyText(urls.verificationUrl, "link")}
        >
          {copiedLink ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
          {copiedLink ? "Link Copied" : "Copy Link"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => void copyText(urls.embedBadgeHtml, "badge")}
        >
          {copiedBadge ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
          {copiedBadge ? "Badge Copied" : "Copy Embed Badge"}
        </Button>
      </div>
      {copyError && (
        <div role="status" className="space-y-1 rounded-md border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">
          <p>{copyError}</p>
          <input
            type="text"
            readOnly
            value={urls.verificationUrl}
            aria-label="Certificate verification URL"
            onFocus={(e) => e.currentTarget.select()}
            className="w-full rounded border border-amber-300 bg-white px-2 py-1 font-mono text-[11px] text-slate-800"
          />
        </div>
      )}
    </div>
  );
}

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

export function CertificateShareActions(props: CertificateShareActionsProps) {
  const [copiedLink, setCopiedLink] = React.useState(false);
  const [copiedBadge, setCopiedBadge] = React.useState(false);

  const urls = buildSocialShareUrls(props);

  async function copyText(value: string, kind: "link" | "badge") {
    await navigator.clipboard.writeText(value);
    if (kind === "link") {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } else {
      setCopiedBadge(true);
      setTimeout(() => setCopiedBadge(false), 2000);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2 pt-2">
      <a href={urls.linkedInAddUrl} target="_blank" rel="noopener noreferrer">
        <Button size="sm">
          <Award className="h-4 w-4" />
          Add to LinkedIn Profile
        </Button>
      </a>
      <a href={urls.linkedInShareUrl} target="_blank" rel="noopener noreferrer">
        <Button size="sm" variant="outline">
          <Share2 className="h-4 w-4" />
          Share on LinkedIn
        </Button>
      </a>
      <a href={urls.xShareUrl} target="_blank" rel="noopener noreferrer">
        <Button size="sm" variant="outline">
          <ExternalLink className="h-4 w-4" />
          Share on X
        </Button>
      </a>
      <a href={urls.whatsappShareUrl} target="_blank" rel="noopener noreferrer">
        <Button size="sm" variant="outline">
          WhatsApp
        </Button>
      </a>
      <Button
        size="sm"
        variant="outline"
        onClick={() => copyText(urls.verificationUrl, "link")}
      >
        {copiedLink ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
        {copiedLink ? "Link Copied" : "Copy Link"}
      </Button>
      <Button
        size="sm"
        variant="outline"
        onClick={() => copyText(urls.embedBadgeHtml, "badge")}
      >
        {copiedBadge ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
        {copiedBadge ? "Badge Copied" : "Copy Embed Badge"}
      </Button>
    </div>
  );
}

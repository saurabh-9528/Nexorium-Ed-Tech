"use client";

import { useEffect } from "react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    void error;
  }, [error]);

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "#FAFAF9",
          color: "#1C1917",
          fontFamily:
            'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
          padding: "16px",
        }}
      >
        <main
          role="alert"
          style={{
            width: "100%",
            maxWidth: "460px",
            backgroundColor: "#FFFFFF",
            border: "1px solid #E7E5E4",
            borderRadius: "12px",
            padding: "24px",
            boxShadow: "0 1px 2px rgba(28, 25, 23, 0.04)",
          }}
        >
          <p
            style={{
              margin: "0 0 8px",
              fontSize: "12px",
              fontWeight: 600,
              letterSpacing: "0.04em",
              textTransform: "uppercase",
              color: "#B91C1C",
            }}
          >
            Unexpected error
          </p>
          <h1
            style={{
              margin: "0 0 8px",
              fontSize: "20px",
              fontWeight: 700,
              lineHeight: 1.3,
              color: "#1C1917",
            }}
          >
            Something went wrong
          </h1>
          <p
            style={{
              margin: "0 0 20px",
              fontSize: "14px",
              lineHeight: 1.5,
              color: "#57534E",
            }}
          >
            We couldn&apos;t load the application right now. Please try again or
            return to the home page.
          </p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "10px" }}>
            <button
              type="button"
              onClick={() => reset()}
              style={{
                height: "40px",
                padding: "0 16px",
                borderRadius: "8px",
                border: "none",
                backgroundColor: "#047857",
                color: "#FFFFFF",
                fontSize: "14px",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Try again
            </button>
            {/* Standalone recovery intentionally avoids Next.js router providers. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a
              href="/"
              style={{
                display: "inline-flex",
                alignItems: "center",
                height: "40px",
                padding: "0 16px",
                borderRadius: "8px",
                border: "1px solid #E7E5E4",
                backgroundColor: "#FFFFFF",
                color: "#1C1917",
                fontSize: "14px",
                fontWeight: 600,
                textDecoration: "none",
              }}
            >
              Go Home
            </a>
          </div>
        </main>
      </body>
    </html>
  );
}

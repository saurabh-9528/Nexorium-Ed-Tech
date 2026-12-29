export const LOCAL_TEST_DB_PATTERN =
  /^postgresql:\/\/postgres@127\.0\.0\.1:\d{4,5}\/\w*test\w*$/;

export function assertLocalTestDatabaseUrl(url: string | undefined): string {
  const value = (url ?? "").trim();
  if (!value || !LOCAL_TEST_DB_PATTERN.test(value)) {
    throw new Error(
      "Refusing database operation: dedicated local loopback test database URL required (postgresql://postgres@127.0.0.1:<port>/*test*)."
    );
  }
  return value;
}

export function redactSecrets(input: string): string {
  return input
    .replace(/postgresql:\/\/[^@\s]+@/gi, "postgresql://[REDACTED]@")
    .replace(/Bearer\s+[A-Za-z0-9._\-]+/gi, "Bearer [REDACTED]")
    .replace(/(password|secret|token|key)=\S+/gi, "$1=[REDACTED]");
}

export function parseCliArgs(argv: string[]): {
  command: string;
  flags: Record<string, string | boolean>;
} {
  const [command = "validate", ...rest] = argv;
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < rest.length; i++) {
    const token = rest[i];
    if (!token || !token.startsWith("--")) continue;
    const eq = token.indexOf("=");
    if (eq > -1) {
      flags[token.slice(2, eq)] = token.slice(eq + 1);
    } else {
      const next = rest[i + 1];
      if (next && !next.startsWith("--")) {
        flags[token.slice(2)] = next;
        i++;
      } else {
        flags[token.slice(2)] = true;
      }
    }
  }
  return { command, flags };
}

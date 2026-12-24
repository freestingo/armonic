// The Docker image sets APP_VERSION to the commit it was built from.
export function appVersion(environment: Record<string, string | undefined> = process.env): string {
  return environment.APP_VERSION?.trim() || "development";
}

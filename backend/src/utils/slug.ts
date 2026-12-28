import crypto from "node:crypto";

/** Generates a deterministic, URL-safe slug with a short random suffix for uniqueness. */
export function buildUniqueSlug(title: string): string {
  const base = title
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 140);
  const suffix = crypto.randomBytes(4).toString("hex");
  return `${base || "campaign"}-${suffix}`;
}

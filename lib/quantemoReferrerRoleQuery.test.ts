import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { REFERRER_ROLES } from "./quantemoReferrers.ts";

/**
 * public.users.role is the Postgres enum user_role. ILIKE / LIKE are not
 * defined on enums, so a query such as `.or("role.ilike.coach,…")` fails
 * with `operator does not exist: user_role ~~* unknown` and the Add
 * customer dropdown cannot load referrers. These checks scan the repo for
 * that pattern so it cannot land again.
 */

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SKIP_DIRS = new Set([".git", ".next", "node_modules", "coverage"]);
const SOURCE_EXT = /\.(ts|tsx|js|jsx|mjs|cjs)$/;

const ROLE_ILIKE_PATTERNS: RegExp[] = [
  /\.i?like\(\s*["']role["']/i,
  /\brole\.i?like\./i,
  /\.filter\(\s*["']role["']\s*,\s*["']i?like["']/i,
  /\.or\(\s*["'][^"']*\brole\.i?like\./i,
];

function walk(dir: string): string[] {
  const found: string[] = [];
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const path = join(dir, name);
    const stat = statSync(path);
    if (stat.isDirectory()) found.push(...walk(path));
    else if (SOURCE_EXT.test(name)) found.push(path);
  }
  return found;
}

function roleIlikeHits(source: string): string[] {
  return ROLE_ILIKE_PATTERNS.filter((pattern) => pattern.test(source)).map((pattern) => pattern.source);
}

describe("Quantemo users.role queries", () => {
  it("does not use ILIKE or LIKE on the user_role enum", () => {
    const offenders: string[] = [];
    for (const file of walk(ROOT)) {
      const rel = relative(ROOT, file);
      if (rel.endsWith(".test.ts") || rel.endsWith(".test.tsx")) continue;
      const hits = roleIlikeHits(readFileSync(file, "utf8"));
      if (hits.length > 0) offenders.push(`${rel}: ${hits.join(", ")}`);
    }
    assert.deepEqual(offenders, []);
  });

  it("lists referrers with an exact role match", () => {
    const source = readFileSync(join(ROOT, "lib/officeCustomers.ts"), "utf8");
    assert.match(source, /\.in\(\s*["']role["']\s*,/);
    assert.doesNotMatch(source, /role\.i?like/i);
    assert.deepEqual([...REFERRER_ROLES], ["coach", "master", "grandmaster"]);
  });

  it("would fail if listQuantemoReferrers still filtered role with ILIKE", () => {
    const broken = `.or("role.ilike.coach,role.ilike.master,role.ilike.grandmaster")`;
    assert.ok(roleIlikeHits(broken).length > 0);
    assert.equal(roleIlikeHits(`.in("role", ["coach", "master", "grandmaster"])`).length, 0);
    assert.equal(roleIlikeHits(`.ilike("referral_code", pattern)`).length, 0);
  });
});

// Settings, from the environment. Part of the FET web app (AGPL-3.0).
import path from "node:path";

const here = import.meta.dirname;
// In the source tree this is app/src/server; in the image's bundle it is /app/dist.
const appRoot = path.basename(here) === "dist" ? path.dirname(here) : path.resolve(here, "../..");

export const config = {
  port: Number(process.env.PORT ?? 8080),
  db: process.env.FET_DB ?? path.join(appRoot, "data/fet.db"),
  migrations: process.env.FET_MIGRATIONS ?? path.join(appRoot, "drizzle"),
  webRoot: process.env.FET_WEB_ROOT ?? path.join(appRoot, "dist/web"),
  examples: process.env.FET_EXAMPLES ?? path.resolve(appRoot, "../upstream/fet-7.14.1/examples"),
  /** The sign-in for development: anyone who types an email is signed in. Never on in a real deployment. */
  devSignIn: (process.env.FET_DEV_SIGNIN ?? "false") === "true",
  /** Cookies are Secure unless the app is served over plain http on this machine. */
  secureCookies: (process.env.FET_SECURE_COOKIES ?? "false") === "true",
  /** Extra origins allowed to make changes, besides the one the request names as its Host. */
  origins: (process.env.FET_ORIGINS ?? "").split(",").filter(Boolean),
  maxUploadBytes: Number(process.env.FET_MAX_UPLOAD_BYTES ?? 20 * 1024 * 1024),
  maxTimeLimitSeconds: Number(process.env.FET_MAX_TIME_LIMIT ?? 3600),
  /** A generation starts only with this much free on the database's disk, and its files are kept whole only if this much stays
   * free after them (src/server/disk.ts). 0 turns the check off. */
  minFreeBytes: Number(process.env.FET_MIN_FREE_MB ?? 2048) * 1024 * 1024,
  /** And with this much free in the temporary folder, where FET writes its files while it runs (a few hundred MB for the
   * largest examples). The worker's is a 2 GB memory disk in compose.yaml. */
  minFreeTmpBytes: Number(process.env.FET_MIN_FREE_TMP_MB ?? 1536) * 1024 * 1024,
  /** The most timetables one "generate several" may ask for (FET's own form allows 1,000). */
  maxSeries: Math.min(1000, Number(process.env.FET_MAX_SERIES ?? 100)),
  /** In a series, FET's full files are kept for this many of the best timetables; the others keep only what the app needs. */
  seriesKeepFiles: Number(process.env.FET_SERIES_KEEP_FILES ?? 5),
  /** Generations waiting or running at once, per organisation: more are refused until one ends. */
  maxActiveJobsPerOrg: Number(process.env.FET_MAX_ACTIVE_JOBS ?? 3),
  /** The address people open the app at, such as http://localhost:8080: for sign-in callbacks and links in emails. */
  publicUrl: (process.env.FET_PUBLIC_URL ?? "http://localhost:8080").replace(/\/$/, ""),
  /** Sign-in with OpenID Connect: a JSON list of {id, name, issuer, clientId, clientSecret, trustEmail?}. Google:
   * issuer https://accounts.google.com. Microsoft: https://login.microsoftonline.com/TENANT-ID/v2.0 for one school's tenant,
   * with trustEmail true, since Microsoft sends no email_verified (its tenant's administrator sets the addresses). */
  oidc: readOidc(process.env.FET_OIDC ?? "[]"),
  /** Email: an SMTP address (smtps://user:password@host:465), or FET_MAIL_DIR to write each email to a file instead, for
   * trying the app on one machine. With neither, sign-in codes can't be sent and that way of signing in is off. */
  smtpUrl: process.env.FET_SMTP_URL ?? "",
  mailDir: process.env.FET_MAIL_DIR ?? "",
  mailFrom: process.env.FET_MAIL_FROM ?? "Timetabler <timetabler@localhost>",
  /** People who may create organisations and see the list of them (comma-separated emails). */
  admins: (process.env.FET_ADMIN_EMAILS ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean),
  /** Backups (src/db/backup.ts): where, how many to keep, and how often. FET_BACKUP_HOURS=0 turns them off. */
  backupDir: process.env.FET_BACKUP_DIR ?? path.join(appRoot, "data/backups"),
  backupKeep: Number(process.env.FET_BACKUP_KEEP ?? 14),
  backupHours: Number(process.env.FET_BACKUP_HOURS ?? 24),
  /** How often an open timetable's page is told of changes, in milliseconds. */
  liveIntervalMs: Number(process.env.FET_LIVE_INTERVAL_MS ?? 1000),
  /** Where the source of this running version is (AGPL-3.0, section 13). */
  sourceUrl: process.env.FET_SOURCE_URL ?? "",
};

function readOidc(text: string): OidcProvider[] {
  let list: unknown;
  try {
    list = JSON.parse(text);
  } catch {
    throw new Error("FET_OIDC isn't JSON. It is a list like [{\"id\":\"google\",\"name\":\"Google\",\"issuer\":\"https://accounts.google.com\",\"clientId\":\"...\",\"clientSecret\":\"...\"}]");
  }
  const ok = (p: any) => p && typeof p === "object" && /^[a-z0-9]{1,30}$/.test(p.id) && [p.name, p.issuer, p.clientId, p.clientSecret].every((v) => typeof v === "string" && v.length > 0);
  if (!Array.isArray(list) || !list.every(ok)) throw new Error("FET_OIDC: each sign-in needs id (lower-case letters and digits), name, issuer, clientId and clientSecret");
  return list as OidcProvider[];
}

export interface OidcProvider {
  /** Letters and digits: it goes in the callback's address. */
  id: string;
  /** Shown on the button: "Continue with NAME". */
  name: string;
  issuer: string;
  clientId: string;
  clientSecret: string;
  /** Take the email as verified even without an email_verified claim. Only for a provider whose addresses an administrator sets. */
  trustEmail?: boolean;
}

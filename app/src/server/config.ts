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
  examples: process.env.FET_EXAMPLES ?? path.resolve(appRoot, "../upstream/fet-7.14.0/examples"),
  /** The sign-in for development: anyone who types an email is signed in. Never on in a real deployment. */
  devSignIn: (process.env.FET_DEV_SIGNIN ?? "false") === "true",
  /** Cookies are Secure unless the app is served over plain http on this machine. */
  secureCookies: (process.env.FET_SECURE_COOKIES ?? "false") === "true",
  /** Extra origins allowed to make changes, besides the one the request names as its Host. */
  origins: (process.env.FET_ORIGINS ?? "").split(",").filter(Boolean),
  maxUploadBytes: Number(process.env.FET_MAX_UPLOAD_BYTES ?? 20 * 1024 * 1024),
  maxTimeLimitSeconds: Number(process.env.FET_MAX_TIME_LIMIT ?? 3600),
  /** Generations waiting or running at once, per organisation: more are refused until one ends. */
  maxActiveJobsPerOrg: Number(process.env.FET_MAX_ACTIVE_JOBS ?? 3),
  /** Where the source of this running version is (AGPL-3.0, section 13). */
  sourceUrl: process.env.FET_SOURCE_URL ?? "",
};

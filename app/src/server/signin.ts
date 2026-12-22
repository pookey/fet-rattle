// Signing in (docs/design/webapp.md, "Signing in, and who is who"): OpenID Connect with a maintained library (openid-client),
// with PKCE, state and nonce, and one-time codes sent by email (nodemailer). Only a verified email signs a person in. What is
// stored goes through the data layer; this file holds no database code.
// Part of the FET web app. Derived from FET by Liviu Lalescu, Volker Dirr and contributors. AGPL-3.0.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import nodemailer from "nodemailer";
import * as oidc from "openid-client";
import { config, type OidcProvider } from "./config.js";

/** A refusal to show the person, as opposed to a fault of the provider or the network. */
export class SignInRefused extends Error {}

const discovered = new Map<string, Promise<oidc.Configuration>>();

function configuration(p: OidcProvider): Promise<oidc.Configuration> {
  let c = discovered.get(p.id);
  if (!c) {
    const url = new URL(p.issuer);
    // Plain http only for a provider on this machine, as the tests' mock is.
    const options = url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname) ? { execute: [oidc.allowInsecureRequests] } : undefined;
    c = oidc.discovery(url, p.clientId, p.clientSecret, undefined, options);
    c.catch(() => discovered.delete(p.id)); // try again next time
    discovered.set(p.id, c);
  }
  return c;
}

export function provider(id: string): OidcProvider | undefined {
  return config.oidc.find((p) => p.id === id);
}

export const callbackUrl = (id: string) => `${config.publicUrl}/api/v1/sign-in/oidc/${id}/callback`;

/** Where to send the browser, and what the callback must match. */
export async function startOidc(p: OidcProvider) {
  const c = await configuration(p);
  const codeVerifier = oidc.randomPKCECodeVerifier();
  const state = oidc.randomState();
  const nonce = oidc.randomNonce();
  const url = oidc.buildAuthorizationUrl(c, {
    redirect_uri: callbackUrl(p.id),
    scope: "openid email profile",
    code_challenge: await oidc.calculatePKCECodeChallenge(codeVerifier),
    code_challenge_method: "S256",
    state,
    nonce,
    prompt: "select_account",
  });
  return { url: url.href, state, codeVerifier, nonce };
}

/** The callback: exchanges the code and checks the ID token (signature, issuer, audience, nonce, PKCE: the library does).
 * Returns the person's verified email and name, or throws with a message for them. */
export async function finishOidc(p: OidcProvider, current: URL, saved: { state: string; codeVerifier: string; nonce: string }) {
  const c = await configuration(p);
  const tokens = await oidc.authorizationCodeGrant(c, current, { pkceCodeVerifier: saved.codeVerifier, expectedState: saved.state, expectedNonce: saved.nonce, idTokenExpected: true });
  const claims = tokens.claims();
  if (!claims) throw new SignInRefused("The sign-in gave no identity");
  const email = typeof claims.email === "string" ? claims.email.trim().toLowerCase() : "";
  if (!email) throw new SignInRefused(`${p.name} didn't share your email address, which this app needs`);
  if (claims.email_verified !== true && !p.trustEmail) throw new SignInRefused(`${p.name} says your email address isn't verified`);
  const name = typeof claims.name === "string" ? claims.name : "";
  return { email, name };
}

// ---- email

export const mailOn = () => !!(config.smtpUrl || config.mailDir);

let transport: ReturnType<typeof nodemailer.createTransport> | null = null;

/** Sends an email, or in FET_MAIL_DIR mode writes it to a file there (for one machine and the tests). */
export async function sendMail(to: string, subject: string, text: string) {
  if (config.mailDir) {
    mkdirSync(config.mailDir, { recursive: true });
    writeFileSync(path.join(config.mailDir, `${Date.now()}-${randomUUID()}.json`), JSON.stringify({ to, subject, text }));
    return;
  }
  if (!config.smtpUrl) throw new Error("Email isn't set up on this server");
  transport ??= nodemailer.createTransport(config.smtpUrl);
  await transport.sendMail({ from: config.mailFrom, to, subject, text });
}

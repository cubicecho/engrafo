import { mkdtemp, writeFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as dbSchema from '@cubicecho/engrafo-db/schema';
import { eq } from 'drizzle-orm';
import express from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Auth } from '../../auth/better-auth.ts';
import { createRateLimiter } from '../../auth/rate-limit.ts';
import { OIDC_PROVIDER_ID, type OidcConfig, oidcRedirectUri } from '../../core/config.ts';
import { ErrorCode } from '../../core/errors.ts';
import { HttpStatus } from '../../core/wire.ts';
import { createApp } from '../../http/app.ts';
import { SSO_CALLBACK_PATH, ssoSignInPath } from '../../http/sso.ts';
import { createPipelineEvents } from '../../pipeline/events.ts';
import {
  createClient,
  createFakeEmbedder,
  createFakeStorage,
  createSessionToken,
  createTestAuth,
  createTestDb,
  createUser,
  inertMergeSuggester,
  sessionUserId,
  type TestDb,
} from '../helpers.ts';
import { CLIENT_ID, CLIENT_SECRET, type FakeProvider, startFakeProvider } from '../sso/fake-provider.ts';

// The whole OIDC sign-in through the real app, against a stand-in provider that
// does what heautou (oidc-provider) does: discovery, a JWKS, a code flow with a
// client secret in a Basic header, PKCE, and a signed id token. The provider is
// either paired first, through the app's GraphQL, or named by the environment
// (the `pinned` provider index.ts passes), with its redirect URI registered by hand.

const VERIFY = 'mutation ($token: String!) { verifyOneTimeToken(token: $token) { token user { id name } } }';
const CONFIG = '{ authConfig { ssoProviders { providerId name signInPath } } }';
const SETUP = '{ ssoSetup { providers { providerId name source redirectUri } } }';
const PAIR = 'mutation ($url: String!) { pairSso(setupUrl: $url) { providers { providerId source } } }';
const UNPAIR = 'mutation ($id: String!) { unpairSso(providerId: $id) { canPair } }';
const PROVIDER_ID = 'heautou';

let db: TestDb;
let provider: FakeProvider;
let auth: Auth;
let appServer: Server;
let appUrl: string;

beforeEach(async () => {
  db = await createTestDb();
  provider = await startFakeProvider();
  // Logged refusals are expected here; keep them out of the run's output.
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await startApp({ setAppUrl: true });
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await stopApp();
  await provider.close();
});

/** What a test changes about the app it starts. */
interface StartOptions {
  /** Whether APP_URL names the app. Unset, every URL has to come from the request. */
  setAppUrl: boolean;
  /** Whether the environment names the fake provider, as OIDC_ISSUER would. */
  pinProvider?: boolean;
}

/**
 * Starts the app.
 *
 * @param options - What to change.
 */
async function startApp({ setAppUrl, pinProvider = false }: StartOptions): Promise<void> {
  // createApp builds the routes before it is listening, and APP_URL has to name
  // the port it ends up on, so the app is mounted into an outer one.
  const outer = express();
  appServer = await new Promise<Server>((resolve) => {
    const listening = outer.listen(0, '127.0.0.1', () => resolve(listening));
  });
  appUrl = `http://127.0.0.1:${(appServer.address() as AddressInfo).port}`;
  vi.stubEnv('APP_URL', setAppUrl ? appUrl : '');
  const pinned: OidcConfig | null = pinProvider
    ? {
        issuer: provider.issuer,
        clientId: CLIENT_ID,
        clientSecret: CLIENT_SECRET,
        clientAuth: 'client_secret_basic',
        name: 'Corp',
      }
    : null;
  if (pinProvider) {
    // What the operator registers by hand: the URI the server logs at boot.
    provider.redirectUris = [oidcRedirectUri(appUrl)];
  }
  auth = createTestAuth(db, { pinned }).auth;
  // With a built client, so a route missing here would be answered by its SPA fallback, not a 404.
  const staticDir = await mkdtemp(join(tmpdir(), 'engrafo-sso-'));
  await writeFile(join(staticDir, 'index.html'), '<!doctype html><title>Engrafo</title>');
  outer.use(
    createApp({
      db,
      auth,
      limiter: createRateLimiter(),
      storage: createFakeStorage(),
      events: createPipelineEvents(),
      ocrAvailable: false,
      mergeAvailable: false,
      embedder: createFakeEmbedder(),
      mergeSuggester: inertMergeSuggester,
      staticDir,
    }),
  );
}

async function stopApp(): Promise<void> {
  appServer.closeAllConnections();
  await new Promise<void>((resolve) => appServer.close(() => resolve()));
}

/**
 * Pairs a provider over HTTP, as the Settings page does, so the redirect URI is built from the address used.
 *
 * @param [userId] - Who pairs: the admin, or nobody while there are no accounts.
 * @param [setupUrl] - The setup URL. The fake provider's, by default.
 * @returns The providers the instance has afterwards.
 */
async function pair(
  userId: string | null = null,
  setupUrl = provider.setupUrl(),
): Promise<{ providerId: string; source: string }[]> {
  const token = userId === null ? undefined : await createSessionToken(auth, userId);
  const response = await fetch(`${appUrl}/graphql`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ query: PAIR, variables: { url: setupUrl } }),
  });
  const body = (await response.json()) as {
    data?: { pairSso: { providers: { providerId: string; source: string }[] } };
    errors?: unknown;
  };
  expect(body.errors).toBeUndefined();
  return body.data?.pairSso.providers ?? [];
}

/** Makes an account the admin, as the first account better-auth creates would be. */
async function createAdmin(email: string): Promise<string> {
  const id = await createUser(db, email);
  await db.update(dbSchema.users).set({ isAdmin: true }).where(eq(dbSchema.users.id, id));
  return id;
}

/** The cookies a response set, as a request's Cookie header. */
function cookiesFrom(response: Response): string {
  return response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(';')[0])
    .join('; ');
}

/** Walks the browser through a sign-in: the start route, the provider, the callback. */
async function signIn(
  tamper?: (callback: URL) => void,
  providerId = PROVIDER_ID,
): Promise<{ location: URL; callback: Response }> {
  const start = await fetch(`${appUrl}${ssoSignInPath(providerId)}`, { redirect: 'manual' });
  expect(start.status).toBe(HttpStatus.Found);
  const authorizeUrl = start.headers.get('location') ?? '';
  expect(authorizeUrl.startsWith(`${provider.issuer}/auth?`)).toBe(true);

  const { code, state, redirectUri } = provider.authorize(authorizeUrl);
  expect(redirectUri).toBe(`${appUrl}${SSO_CALLBACK_PATH}/${providerId}`);
  const back = new URL(redirectUri);
  back.searchParams.set('code', code);
  back.searchParams.set('state', state);
  back.searchParams.set('iss', provider.issuer);
  tamper?.(back);
  const callback = await fetch(back, { redirect: 'manual', headers: { cookie: cookiesFrom(start) } });
  expect(callback.status).toBe(HttpStatus.Found);
  return { location: new URL(callback.headers.get('location') ?? ''), callback };
}

function verify(token: string) {
  return createClient(db, null, { auth }).run(VERIFY, { token });
}

type Verified = { verifyOneTimeToken: { token: string; user: { id: string; name: string | null } } };

/** Signs in and spends the one-time token, as the app's /auth/sso page does. */
async function signInAndVerify(providerId = PROVIDER_ID): Promise<Verified['verifyOneTimeToken']> {
  const { location } = await signIn(undefined, providerId);
  expect(location.origin + location.pathname).toBe(`${appUrl}/auth/sso`);
  const result = await verify(location.searchParams.get('token') ?? '');
  expect(result.errors).toBeUndefined();
  return (result.data as Verified).verifyOneTimeToken;
}

describe('OIDC sign-in', () => {
  it('lands on /auth/sso with a one-time token the app swaps for a session', async () => {
    await pair();
    const { location, callback } = await signIn();
    expect(location.origin + location.pathname).toBe(`${appUrl}/auth/sso`);
    // The session goes to the app as a bearer token, never as a cookie or a header on the redirect.
    expect(callback.headers.getSetCookie().some((cookie) => cookie.includes('session_token'))).toBe(false);
    expect(callback.headers.get('set-auth-token')).toBeNull();

    const token = location.searchParams.get('token') ?? '';
    const result = await verify(token);
    expect(result.errors).toBeUndefined();
    const session = (result.data as Verified).verifyOneTimeToken;
    expect(await sessionUserId(auth, session.token)).toBe(session.user.id);
    expect(session.user.name).toBe('Ada');

    // Spent, and a spent token is bad input, not a signed-out session.
    const again = await createClient(db, null, { auth }).expectError(VERIFY, { token });
    expect(again.code).toBe(ErrorCode.BadUserInput);
  });

  it('hands the session over the same way with sessions kept in Postgres', async () => {
    // The default keeps sessions in memory (secondaryStorage); the one-time token has to work with both.
    await stopApp();
    vi.stubEnv('SESSION_STORE', 'database');
    await startApp({ setAppUrl: true });
    await pair();
    const session = await signInAndVerify();
    expect(await sessionUserId(auth, session.token)).toBe(session.user.id);
    const [row] = await db.select().from(dbSchema.sessions).where(eq(dbSchema.sessions.token, session.token));
    expect(row?.userId).toBe(session.user.id);
  });

  it('builds the redirect URI from the address the browser used when APP_URL is unset', async () => {
    await stopApp();
    await startApp({ setAppUrl: false });
    await pair();
    // signIn checks the redirect URI is under appUrl — here the listener's own 127.0.0.1 port, not the
    // localhost:3004 default — and the provider refuses the code unless the token exchange sends the same one.
    await signInAndVerify();
  });

  // A browser drops a Secure cookie over http, so the state cookie would never
  // come back. better-auth would make it Secure in production on its own.
  it('sets the state cookie without Secure when APP_URL is unset, so it survives plain http', async () => {
    await stopApp();
    await startApp({ setAppUrl: false });
    await pair();
    const start = await fetch(`${appUrl}${ssoSignInPath(PROVIDER_ID)}`, { redirect: 'manual' });
    const cookies = start.headers.getSetCookie();
    expect(cookies.length).toBeGreaterThan(0);
    expect(cookies.some((cookie) => /;\s*secure/i.test(cookie) || cookie.startsWith('__Secure-'))).toBe(false);
  });

  it('sets the state cookie Secure when APP_URL is https', async () => {
    vi.stubEnv('APP_URL', 'https://engrafo.example.com');
    const ctx = await createTestAuth(db).auth.$context;
    expect(ctx.authCookies.sessionToken.attributes.secure).toBe(true);
  });

  it('signs an existing account in by the address the provider vouches for', async () => {
    const existing = await createAdmin('ada@example.com');
    await pair(existing);
    expect((await signInAndVerify()).user.id).toBe(existing);
  });

  it('makes a new account for another address, which is not the admin', async () => {
    const admin = await createAdmin('admin@example.com');
    await pair(admin);
    const session = await signInAndVerify();
    expect(session.user.id).not.toBe(admin);
    const [row] = await db.select().from(dbSchema.users).where(eq(dbSchema.users.id, session.user.id));
    expect(row?.isAdmin).toBe(false);
  });

  it('names a new account from preferred_username when the provider sends no name', async () => {
    await pair();
    // A username unlike the address's local part, so the local-part fallback cannot pass for it.
    provider.profile = { sub: 'u2', email: 'bob@example.com', preferred_username: 'bobby' };
    expect((await signInAndVerify()).user.name).toBe('bobby');
  });

  it("names a new account from the address's local part when the provider sends no name or username", async () => {
    await pair();
    provider.profile = { sub: 'u2', email: 'bob@example.com' };
    expect((await signInAndVerify()).user.name).toBe('bob');
  });

  it('sends a user with no address back to the login page', async () => {
    await pair();
    provider.profile = { sub: 'u3', name: 'No Mail' };
    const { location } = await signIn();
    expect(location.pathname).toBe('/login');
    expect(location.searchParams.get('error')).toBeTruthy();
    expect(location.searchParams.get('token')).toBeNull();
  });

  it('refuses a callback whose state does not match', async () => {
    await pair();
    const { location } = await signIn((back) => back.searchParams.set('state', 'forged'));
    expect(location.pathname).toBe('/login');
    expect(location.searchParams.get('error')).toBeTruthy();
    expect(location.searchParams.get('token')).toBeNull();
  });
});

describe("the environment's provider", () => {
  beforeEach(async () => {
    await stopApp();
    await startApp({ setAppUrl: true, pinProvider: true });
  });

  it('signs in through the redirect URI the operator registered', async () => {
    expect(oidcRedirectUri(appUrl)).toBe(`${appUrl}/api/auth/sso/callback/${OIDC_PROVIDER_ID}`);
    const session = await signInAndVerify(OIDC_PROVIDER_ID);
    expect(session.user.name).toBe('Ada');
    expect(await sessionUserId(auth, session.token)).toBe(session.user.id);
  });

  it('is listed as ENV on the login page and in Settings', async () => {
    const client = createClient(db, null, { auth });
    expect((await client.expectOk(CONFIG)).authConfig.ssoProviders).toEqual([
      { providerId: OIDC_PROVIDER_ID, name: 'Corp', signInPath: ssoSignInPath(OIDC_PROVIDER_ID) },
    ]);
    expect((await client.expectOk(SETUP)).ssoSetup.providers).toEqual([
      { providerId: OIDC_PROVIDER_ID, name: 'Corp', source: 'ENV', redirectUri: oidcRedirectUri() },
    ]);
  });

  it('takes a paired provider beside it, and both sign in', async () => {
    // Another provider at another issuer: the plugin refuses to pair one issuer twice.
    const other = await startFakeProvider();
    try {
      expect(await pair(null, other.setupUrl())).toEqual(
        expect.arrayContaining([
          { providerId: OIDC_PROVIDER_ID, source: 'ENV' },
          { providerId: PROVIDER_ID, source: 'PAIRED' },
        ]),
      );
      const config = await createClient(db, null, { auth }).expectOk(CONFIG);
      const ids = config.authConfig.ssoProviders.map((one: { providerId: string }) => one.providerId);
      expect(ids.sort()).toEqual([PROVIDER_ID, OIDC_PROVIDER_ID].sort());
      expect((await signInAndVerify(OIDC_PROVIDER_ID)).user.name).toBe('Ada');
    } finally {
      await other.close();
    }
  });

  it('cannot be unpaired from the app', async () => {
    const result = await createClient(db, null, { auth }).run(UNPAIR, { id: OIDC_PROVIDER_ID });
    expect(result.errors?.[0]?.extensions).toMatchObject({ code: ErrorCode.Forbidden, reason: 'SET_BY_ENVIRONMENT' });
  });

  it('is removed when the environment no longer names it', async () => {
    await stopApp();
    await startApp({ setAppUrl: true, pinProvider: false });
    const data = await createClient(db, null, { auth }).expectOk(CONFIG);
    expect(data.authConfig.ssoProviders).toEqual([]);
  });
});

describe('authConfig.ssoProviders', () => {
  it('is empty without a provider', async () => {
    const data = await createClient(db, null, { auth }).expectOk(CONFIG);
    expect(data.authConfig.ssoProviders).toEqual([]);
  });

  it('names the paired provider and where to start', async () => {
    await pair();
    const data = await createClient(db, null, { auth }).expectOk(CONFIG);
    expect(data.authConfig.ssoProviders).toEqual([
      { providerId: PROVIDER_ID, name: 'heautou', signInPath: ssoSignInPath(PROVIDER_ID) },
    ]);
  });
});

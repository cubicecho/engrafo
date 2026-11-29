import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { oidcSettings, ssoProviders } from '@cubicecho/engrafo-db/schema';
import express from 'express';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRateLimiter } from '../../auth/rate-limit.ts';
import { OIDC_PROVIDER_ID } from '../../core/config.ts';
import { HttpStatus } from '../../core/wire.ts';
import { createApp } from '../../http/app.ts';
import { SSO_CALLBACK_PATH, ssoSignInPath } from '../../http/sso.ts';
import { createPipelineEvents } from '../../pipeline/events.ts';
import { movePairing, PairingMove } from '../../sso/migrate.ts';
import {
  createFakeEmbedder,
  createFakeStorage,
  createTestAuth,
  createTestDb,
  inertMergeSuggester,
  type TestDb,
} from '../helpers.ts';
import { CLIENT_ID, CLIENT_SECRET, type FakeProvider, REGISTRATION_TOKEN, startFakeProvider } from './fake-provider.ts';

// Moving a pairing kept the old way (`oidc_settings`, signed in through
// genericOAuth on /api/auth/callback/oidc) to the pairing plugin's providers.

/** Where the instance was reached when it was paired: not APP_URL, so the move has to keep it. */
const PAIRED_ON = 'http://nas.lan:3004';

let db: TestDb;
let provider: FakeProvider;

beforeEach(async () => {
  db = await createTestDb();
  provider = await startFakeProvider();
  provider.redirectUris = [`${PAIRED_ON}/api/auth/callback/oidc`];
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await provider.close();
});

async function seedPairing(
  registrationAccessToken: string | null = REGISTRATION_TOKEN,
  name = 'heautou',
): Promise<void> {
  await db.insert(oidcSettings).values({
    issuer: provider.issuer,
    clientId: CLIENT_ID,
    clientSecret: CLIENT_SECRET,
    clientAuth: 'client_secret_basic',
    name,
    registrationAccessToken,
    registrationClientUri: `${provider.issuer}/reg/${CLIENT_ID}`,
  });
}

describe('movePairing', () => {
  it('does nothing without a pairing', async () => {
    expect(await movePairing(db)).toEqual({ move: PairingMove.None });
  });

  it('moves the client to the new callback on the origin it was paired on, and keeps the provider', async () => {
    await seedPairing();
    expect(await movePairing(db)).toEqual({ move: PairingMove.Moved, providerId: 'heautou' });
    expect(provider.redirectUris).toEqual([`${PAIRED_ON}${SSO_CALLBACK_PATH}/heautou`]);
    expect(await db.select().from(oidcSettings)).toEqual([]);
    expect(await db.select().from(ssoProviders)).toEqual([
      expect.objectContaining({
        providerId: 'heautou',
        issuer: provider.issuer,
        name: 'heautou',
        source: 'paired',
        registrationAccessToken: REGISTRATION_TOKEN,
        userId: null,
      }),
    ]);
  });

  it('leaves a moved provider signing in on an instance built after it', async () => {
    await seedPairing();
    await movePairing(db);
    // The instance is still reached where it was paired.
    vi.stubEnv('APP_URL', PAIRED_ON);
    const auth = createTestAuth(db).auth;
    const outer = express();
    const server = await new Promise<Server>((resolve) => {
      const listening = outer.listen(0, '127.0.0.1', () => resolve(listening));
    });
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
      }),
    );
    try {
      const appUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const start = await fetch(`${appUrl}${ssoSignInPath('heautou')}`, { redirect: 'manual' });
      expect(start.status).toBe(HttpStatus.Found);
      // The authorize step accepts only a registered client and redirect URI.
      expect(provider.authorize(start.headers.get('location') ?? '').redirectUri).toBe(
        `${PAIRED_ON}${SSO_CALLBACK_PATH}/heautou`,
      );
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('drops a pairing the provider no longer lets the instance change, to be paired again', async () => {
    await seedPairing('rat-stale');
    const result = await movePairing(db);
    expect(result).toMatchObject({ move: PairingMove.Dropped, reason: expect.stringMatching(/paired again/) });
    expect(await db.select().from(oidcSettings)).toEqual([]);
    expect(await db.select().from(ssoProviders)).toEqual([]);
  });

  it('keeps the pairing for the next start when the provider cannot be reached', async () => {
    await seedPairing();
    await provider.close();
    const result = await movePairing(db, { providerTimeoutMs: 1000 });
    expect(result.move).toBe(PairingMove.Deferred);
    expect(await db.select().from(oidcSettings)).toHaveLength(1);
    expect(await db.select().from(ssoProviders)).toEqual([]);
  });

  it("keeps both when the environment names a provider too, never taking the environment's id", async () => {
    // Named so its id would be the environment's, had providerIdFor not kept that one back.
    await seedPairing(REGISTRATION_TOKEN, 'OIDC');
    const { move, providerId } = await movePairing(db);
    expect(move).toBe(PairingMove.Moved);
    expect(providerId).not.toBe(OIDC_PROVIDER_ID);
    const pinned = {
      issuer: 'https://env.example.com/oidc',
      clientId: 'env-client',
      clientSecret: 'env-secret',
      clientAuth: 'client_secret_basic',
      name: 'Corp',
    } as const;
    const auth = createTestAuth(db, { pinned }).auth;
    const { providers } = await auth.api.listOidcProviders({ headers: new Headers() });
    expect(providers.map((each) => [each.providerId, each.source]).sort()).toEqual(
      [
        [OIDC_PROVIDER_ID, 'env'],
        [providerId, 'paired'],
      ].sort(),
    );
  });
});

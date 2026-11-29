import type { DB } from '@cubicecho/engrafo-db';
import * as dbSchema from '@cubicecho/engrafo-db/schema';
import { and, eq, sql } from 'drizzle-orm';
import { AUTH_DEFAULTS } from '../core/defaults.ts';
import { MS_PER_MINUTE } from '../core/wire.ts';

// Who runs the instance, and so who may change how people sign in (the pairing
// plugin asks `mayChangeSignIn`). Whoever sets an instance up is its first
// account, so that account becomes the admin, and nobody is asked to edit a
// database row.

/**
 * Whether a user is an admin.
 *
 * @param db - The database.
 * @param userId - The user.
 * @returns Their flag; false for a user that does not exist.
 */
export async function isAdmin(db: DB, userId: string): Promise<boolean> {
  const [user] = await db
    .select({ isAdmin: dbSchema.users.isAdmin })
    .from(dbSchema.users)
    .where(eq(dbSchema.users.id, userId));
  return user?.isAdmin === true;
}

/**
 * Makes a new account the admin when the instance has none.
 *
 * @param db - The database.
 * @param userId - The account just created.
 *
 * @remarks
 * One statement, so two first sign-ins at once cannot both claim it.
 */
export async function claimFirstAdmin(db: DB, userId: string): Promise<void> {
  await db
    .update(dbSchema.users)
    .set({ isAdmin: true })
    .where(and(eq(dbSchema.users.id, userId), sql`NOT EXISTS (SELECT 1 FROM users WHERE is_admin)`));
}

/**
 * Whether anyone has an account yet.
 *
 * @param db - The database.
 * @returns True once the first account exists.
 */
export async function hasUsers(db: DB): Promise<boolean> {
  const [row] = await db.select({ id: dbSchema.users.id }).from(dbSchema.users).limit(1);
  return row !== undefined;
}

/**
 * How long a new instance may be set up from its login page. It opens when the server starts, so whoever
 * installs it can pair a provider before there is an account, and closes `AUTH_DEFAULTS.ssoSetupWindowMinutes`
 * later: a stranger who finds an unclaimed instance later cannot point its sign-in at a provider of their own.
 */
export interface SetupWindow {
  /** When pairing without an account stops being allowed. */
  endsAt: Date;
}

/**
 * Opens the setup window.
 *
 * @param startedAt - When the server started. `index.ts` captures it once, at boot; tests pass their own.
 * @returns The window, `AUTH_DEFAULTS.ssoSetupWindowMinutes` long.
 */
export function openSetupWindow(startedAt: Date): SetupWindow {
  return { endsAt: new Date(startedAt.getTime() + AUTH_DEFAULTS.ssoSetupWindowMinutes * MS_PER_MINUTE) };
}

/**
 * Whether the setup window is still open.
 *
 * @param window - The window.
 * @param [now] - The time to ask about.
 * @returns True before it ends.
 */
export function isSetupWindowOpen(window: SetupWindow, now = new Date()): boolean {
  return now.getTime() < window.endsAt.getTime();
}

/**
 * Whether a caller may change how people sign in: pair or unpair a provider, and see its issuer.
 *
 * @param db - The database.
 * @param userId - The signed-in user, or null.
 * @param window - The setup window, opened at boot.
 * @param [now] - The time to ask about.
 * @returns True for the admin, at any time. While there are no accounts, true for anyone, but only within
 *   the setup window, so whoever installs Engrafo can set sign-in up from the login page. Once anyone has an
 *   account, a stranger could otherwise point sign-in at a provider of their own and, with accounts linked by
 *   address, sign in as any existing one.
 */
export async function mayChangeSignIn(
  db: DB,
  userId: string | null,
  window: SetupWindow,
  now = new Date(),
): Promise<boolean> {
  if (userId !== null && (await isAdmin(db, userId))) {
    return true;
  }
  return (await hasUsers(db)) === false && isSetupWindowOpen(window, now);
}

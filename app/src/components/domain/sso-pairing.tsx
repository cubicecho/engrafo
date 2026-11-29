import { useMutation, useQuery } from '@apollo/client/react';
import { type ReactNode, useState } from 'react';
import { graphql } from '@/__generated__';
import { type SsoSetupQuery as SsoSetupData, SsoSource } from '@/__generated__/graphql';
import { InputField, useAppForm } from '@/components/app-form';
import { CardLayout } from '@/components/card-layout';
import { ConfirmButton } from '@/components/confirm-button';
import { EmptyState } from '@/components/empty-state';
import { List } from '@/components/list';
import { ListItem } from '@/components/list-item';
import { LoadState } from '@/components/load-state';
import { Alert } from '@/components/ui/alert';
import { Code } from '@/components/ui/code';
import { FormElement } from '@/components/ui/form-element';
import { describeError } from '@/lib/error-message';
import { formatDateTime } from '@/lib/format';
import { queryLike } from '@/lib/query';

// Pairing the instance with OIDC providers (heautou, or any that supports
// Dynamic Client Registration) by pasting the setup URL each gives you, beside
// the one the server's environment may name (OIDC_ISSUER). The login page's
// buttons are `authConfig.ssoProviders`, so both queries are asked again after a
// change: the answers have no id to update in place.

export const SsoSetupQuery = graphql(`
  query SsoSetup {
    ssoSetup {
      canPair
      maxProviders
      setupWindowEndsAt
      providers {
        providerId
        name
        source
        issuer
        redirectUri
      }
    }
  }
`);

const PairSso = graphql(`
  mutation PairSso($setupUrl: String!) {
    pairSso(setupUrl: $setupUrl) {
      canPair
      providers {
        providerId
        name
      }
    }
  }
`);

const UnpairSso = graphql(`
  mutation UnpairSso($providerId: String!) {
    unpairSso(providerId: $providerId) {
      canPair
    }
  }
`);

const REFETCH = { refetchQueries: ['SsoSetup', 'SignInOptions'], awaitRefetchQueries: true };

/** What `ssoSetup` answers. */
export type SsoSetup = SsoSetupData['ssoSetup'];

/**
 * Whether another provider can be paired beside the ones there are.
 *
 * @param setup - What `ssoSetup` answered.
 * @returns True while fewer than `maxProviders` are paired. The environment's provider is not counted.
 */
export function hasRoomForProvider(setup: SsoSetup): boolean {
  const paired = setup.providers.filter((provider) => provider.source === SsoSource.Paired);
  return paired.length < setup.maxProviders;
}

/** What the paste field says to whoever is about to add a provider. */
const PAIRING_HINT =
  "Your provider's admin makes this for Engrafo. It works once, and only for a short while. Anyone the provider vouches for can sign in as their address here.";

/**
 * The paste-and-connect form. The server decides who may pair; this only asks.
 *
 * @param onPaired - Called with the new provider's name once it is paired.
 */
export function PairSsoForm({ onPaired }: { onPaired?: ((name: string) => void) | undefined }) {
  const [pairSso] = useMutation(PairSso, REFETCH);
  const known = useQuery(SsoSetupQuery).data?.ssoSetup.providers ?? [];
  const [error, setError] = useState<string | null>(null);

  const form = useAppForm({
    defaultValues: { setupUrl: '' },
    onSubmit: async ({ value, formApi }) => {
      setError(null);
      try {
        const { data } = await pairSso({ variables: { setupUrl: value.setupUrl.trim() } });
        formApi.reset();
        const knownIds = new Set(known.map((provider) => provider.providerId));
        const added = data?.pairSso.providers.find((provider) => knownIds.has(provider.providerId) === false);
        onPaired?.(added?.name ?? 'SSO');
      } catch (cause) {
        setError(describeError(cause));
      }
    },
  });

  return (
    <form.AppForm>
      <FormElement onSubmit={() => form.handleSubmit()} className="gap-4">
        {error ? <Alert variant="destructive" title="Could not pair" description={error} /> : null}
        <InputField
          form={form}
          name="setupUrl"
          label="Setup URL"
          type="url"
          placeholder="https://id.example.com/oidc#setup=…"
          description={PAIRING_HINT}
          autoComplete="off"
          required
          validators={{ onSubmit: ({ value }) => (value.trim() ? undefined : 'Paste the setup URL') }}
        />
        <form.SubmitButton createLabel="Connect" loadingLabel="Connecting…" />
      </FormElement>
    </form.AppForm>
  );
}

/**
 * Says where a provider came from and what it signs in through.
 *
 * @param provider - One of `ssoSetup`'s providers.
 * @returns The row's description. The environment's names the redirect URI to register at the provider.
 */
function providerDetails(provider: SsoSetup['providers'][number]): ReactNode {
  const where = provider.issuer ?? 'An OpenID Connect provider';
  if (provider.source === SsoSource.Env) {
    return (
      <>
        {where}. Set by <Code>OIDC_ISSUER</Code> in the server's environment, so it is changed there. Its redirect URI
        is <Code>{provider.redirectUri}</Code>.
      </>
    );
  }
  return `${where}.`;
}

/**
 * Settings' sign-in card: the providers the login page offers, an unpair for each paired one, and a
 * paste field to add another. A provider set in the server's environment is listed but cannot be
 * changed here. The page shows this card to the admin only.
 */
export function SsoSettings() {
  const result = useQuery(SsoSetupQuery);
  const [unpairSso] = useMutation(UnpairSso, REFETCH);
  const [unpairing, setUnpairing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const setup = result.data?.ssoSetup;
  const providers = setup?.providers ?? [];

  async function unpair(providerId: string) {
    setError(null);
    setUnpairing(providerId);
    try {
      await unpairSso({ variables: { providerId } });
    } catch (cause) {
      setError(describeError(cause));
    } finally {
      setUnpairing(null);
    }
  }

  const hasRoom = setup ? hasRoomForProvider(setup) : false;
  const canAdd = setup?.canPair === true && hasRoom;

  return (
    <CardLayout
      level={2}
      title="Sign-in"
      description="People can always sign in with an emailed link. Each OpenID Connect provider here adds a button for it on the login page."
      contentClassName="gap-4"
      contentSlot={
        <>
          {error ? <Alert variant="destructive" title="Could not unpair" description={error} /> : null}
          {providers.length === 0 ? (
            <LoadState
              compact
              query={queryLike(result)}
              what="the sign-in providers"
              count={providers.length}
              emptySlot={<EmptyState compact title="No providers yet. Paste a setup URL to pair one." />}
            />
          ) : (
            <List
              label="Sign-in providers"
              contentSlot={providers.map((provider) => (
                <ListItem
                  key={provider.providerId}
                  title={`Sign in with ${provider.name}`}
                  description={providerDetails(provider)}
                  actionSlot={
                    provider.source === SsoSource.Paired && setup?.canPair ? (
                      <ConfirmButton
                        size="sm"
                        variant="destructive-outline"
                        content="Unpair"
                        loading={unpairing === provider.providerId}
                        title={`Unpair ${provider.name}?`}
                        description="Its button leaves the login page and Engrafo's client is deleted at the provider. Accounts stay, and can still sign in with an emailed link or another provider."
                        confirmLabel="Unpair"
                        onConfirm={() => void unpair(provider.providerId)}
                      />
                    ) : undefined
                  }
                />
              ))}
            />
          )}
          {canAdd ? <PairSsoForm /> : null}
          {setup?.canPair && hasRoom === false ? (
            <Alert
              variant="info"
              title={`${setup.maxProviders} providers are paired`}
              description="That is as many as an instance can have. Unpair one to add another."
            />
          ) : null}
        </>
      }
    />
  );
}

/**
 * Says when pairing from the login page closes, for an instance with no accounts.
 *
 * @param endsAt - `ssoSetup.setupWindowEndsAt`.
 * @returns The time, written out.
 */
export function setupWindowEnd(endsAt: string | null | undefined): string {
  return endsAt ? formatDateTime(endsAt) : 'a few minutes after it started';
}

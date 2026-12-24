import type { Meta, StoryObj } from '@storybook/react-vite';
import { GraphQLError } from 'graphql';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import {
  MOCK_BUCKET_DENIED,
  MOCK_BUCKET_ETAG,
  MOCK_BUCKET_HANGS,
  MOCK_BUCKET_NO_ETAG,
  MOCK_BUCKET_OK,
} from '../../../.storybook/mock-bucket.ts';
import {
  AbortImportUpload,
  BackupSettings,
  CompleteImportUpload,
  CreateImportUpload,
  LatestImport,
  SignImportPart,
  StartImport,
} from './backup-settings';

/**
 * Settings' Backup tab against a mock server built from the real SDL, and the harness's mock
 * bucket for the import's parts: the branches worth watching are between the calls — a link
 * refused, an archive too large to ask about, a bucket that says no, and what a finished or
 * running import reports.
 */

const MAX_IMPORT_BYTES = 5_242_880;
const ARCHIVE_BYTES = 2048;
/** The archive is two of these and a bit, so it goes up in three parts. */
const PART_BYTES = 1000;
const PART_COUNT = 3;
const KEY = 'imports/u/archive.tar';
const UPLOAD_ID = 'upload-1';
const OVER_THE_LIMIT_BYTES = 6_291_456;
const JOB_ID = '5b0c7a1e-2d3f-4e5a-8b6c-7d8e9f0a1b2c';

/** An import run as `latestImport` answers it. */
function job(overrides: Record<string, unknown> = {}) {
  return {
    id: JOB_ID,
    state: 'DONE',
    total: 4,
    imported: 2,
    skipped: [{ title: 'Hardware store', reason: 'Already in the archive as "Hardware store".' }],
    failed: [{ title: 'Old scan', reason: 'Its original is missing from the archive.' }],
    error: null,
    startedAt: '2026-10-23T09:00:00.000Z',
    finishedAt: '2026-10-23T09:01:00.000Z',
    ...overrides,
  };
}

/** What the stories saw the server asked. */
interface Calls {
  exportLinks: number;
  uploads: number[];
  signedParts: number[];
  completed: { partNumber: number; etag: string }[][];
  aborted: string[];
  imports: string[];
}

/** A server whose import lands in `bucket`, or whose part URLs never come, and whose export link may be refused. */
function server({
  bucket = MOCK_BUCKET_OK,
  latest = null as ReturnType<typeof job> | null,
  exportRefused = false,
  signs = true,
} = {}) {
  const calls: Calls = { exportLinks: 0, uploads: [], signedParts: [], completed: [], aborted: [], imports: [] };
  let current = latest;
  const resolvers = {
    Query: { latestImport: () => current },
    Mutation: {
      createExportLink: () => {
        calls.exportLinks += 1;
        if (exportRefused) {
          // Not UNAUTHENTICATED: that one signs the client out and sends the page to /login.
          throw new GraphQLError('The export could not be prepared.', { extensions: { code: 'BAD_USER_INPUT' } });
        }
        return { path: '/export/a-single-use-token', expiresAt: '2026-10-23T09:05:00.000Z' };
      },
      createImportUpload: (_parent: unknown, args: { sizeBytes: number }) => {
        calls.uploads.push(args.sizeBytes);
        return { key: KEY, uploadId: UPLOAD_ID, partSizeBytes: PART_BYTES, partCount: PART_COUNT };
      },
      signImportPart: (_parent: unknown, args: { partNumber: number }) => {
        calls.signedParts.push(args.partNumber);
        return signs ? `${bucket}?partNumber=${args.partNumber}` : new Promise(() => undefined);
      },
      completeImportUpload: (_parent: unknown, args: { parts: Calls['completed'][number] }) => {
        calls.completed.push(args.parts.map(({ partNumber, etag }) => ({ partNumber, etag })));
        return true;
      },
      abortImportUpload: (_parent: unknown, args: { uploadId: string }) => {
        calls.aborted.push(args.uploadId);
        return true;
      },
      importArchive: (_parent: unknown, args: { key: string }) => {
        calls.imports.push(args.key);
        current = job();
        return current;
      },
    },
  };
  return { calls, resolvers };
}

function archive(bytes: number): File {
  return new File([new Uint8Array(bytes)], 'engrafo-export-2026-10-23.tar', { type: 'application/x-tar' });
}

/** The picker's file input, which is hidden behind its drop zone and has no role. */
function fileInput(canvasElement: HTMLElement): HTMLInputElement {
  const input = canvasElement.querySelector('input[type="file"]');
  if (input instanceof HTMLInputElement) {
    return input;
  }
  throw new Error('The import card rendered no file input');
}

const meta = {
  title: 'Domain/BackupSettings',
  component: BackupSettings,
  args: { maxImportBytes: MAX_IMPORT_BYTES, saveExport: fn(async () => {}) },
  render: (args) => (
    <div className="flex max-w-3xl flex-col gap-6 p-4">
      <BackupSettings {...args} />
    </div>
  ),
} satisfies Meta<typeof BackupSettings>;

export default meta;
type Story = StoryObj<typeof meta>;

const exporting = server();

/** "Download export" mints a single-use link and hands it to the browser to save. */
export const Exports: Story = {
  parameters: { apolloClient: { resolvers: exporting.resolvers } },
  play: async ({ args, canvas }) => {
    await expect(await canvas.findByRole('button', { name: /Drop an export here/ })).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Download export' }));
    await waitFor(() =>
      expect(args.saveExport).toHaveBeenCalledWith(
        '/export/a-single-use-token',
        expect.stringMatching(/^engrafo-export-.*\.tar$/),
      ),
    );
    await expect(exporting.calls.exportLinks).toBe(1);
    await expect(canvas.queryByText('Could not start the export')).not.toBeInTheDocument();
  },
};

const refusingExport = server({ exportRefused: true });

/** A link the server will not mint is said, not swallowed. */
export const ExportRefused: Story = {
  parameters: { apolloClient: { resolvers: refusingExport.resolvers } },
  play: async ({ canvas }) => {
    await userEvent.click(await canvas.findByRole('button', { name: 'Download export' }));
    await expect(await canvas.findByText('Could not start the export')).toBeInTheDocument();
  },
};

const importing = server();

/** The import end to end: PUT each part to the bucket, complete, start, and the summary it reports. */
export const Imports: Story = {
  parameters: { apolloClient: { resolvers: importing.resolvers } },
  play: async ({ canvas, canvasElement }) => {
    await canvas.findByRole('button', { name: /Drop an export here/ });
    await userEvent.upload(fileInput(canvasElement), archive(ARCHIVE_BYTES));

    await expect(await canvas.findByText('Finished')).toBeInTheDocument();
    await expect(importing.calls.uploads).toEqual([ARCHIVE_BYTES]);
    await expect(importing.calls.completed).toEqual([
      Array.from({ length: PART_COUNT }, (_, index) => ({ partNumber: index + 1, etag: MOCK_BUCKET_ETAG })),
    ]);
    await expect(importing.calls.imports).toEqual([KEY]);
    await expect(importing.calls.aborted).toEqual([]);
    await expect(canvas.getByText('2 documents')).toBeInTheDocument();

    await userEvent.click(canvas.getByRole('button', { name: 'Failed (1)' }));
    const failed = within(await canvas.findByRole('list', { name: 'Failed (1)' }));
    await expect(failed.getByText('Old scan')).toBeInTheDocument();
    await expect(failed.getByText('Its original is missing from the archive.')).toBeInTheDocument();
  },
};

const tooLarge = server();

/** An archive over the limit is refused before anything is asked of the server. */
export const ImportTooLarge: Story = {
  parameters: { apolloClient: { resolvers: tooLarge.resolvers } },
  play: async ({ canvas, canvasElement }) => {
    await canvas.findByRole('button', { name: /Drop an export here/ });
    await userEvent.upload(fileInput(canvasElement), archive(OVER_THE_LIMIT_BYTES));
    await expect(await canvas.findByText('Could not import')).toBeInTheDocument();
    await expect(canvas.getByText(/an import takes up to 5\.0 MB/)).toBeInTheDocument();
    await expect(tooLarge.calls.uploads).toEqual([]);
  },
};

const denied = server({ bucket: MOCK_BUCKET_DENIED });

/** The bucket refuses a part: the upload is dropped, and no import is started. */
export const BucketRefuses: Story = {
  parameters: { apolloClient: { resolvers: denied.resolvers } },
  play: async ({ canvas, canvasElement }) => {
    await canvas.findByRole('button', { name: /Drop an export here/ });
    await userEvent.upload(fileInput(canvasElement), archive(ARCHIVE_BYTES));
    await expect(await canvas.findByText(/Storage rejected the upload \(HTTP 403\)/)).toBeInTheDocument();
    await expect(denied.calls.aborted).toEqual([UPLOAD_ID]);
    await expect(denied.calls.imports).toEqual([]);
  },
};

const hidingEtag = server({ bucket: MOCK_BUCKET_NO_ETAG });

/** A CORS rule that does not expose ETag, which is the server's owner's to fix, so it is named. */
export const EtagHidden: Story = {
  parameters: { apolloClient: { resolvers: hidingEtag.resolvers } },
  play: async ({ canvas, canvasElement }) => {
    await canvas.findByRole('button', { name: /Drop an export here/ });
    await userEvent.upload(fileInput(canvasElement), archive(ARCHIVE_BYTES));
    await expect(await canvas.findByText(/CORS rule hides the ETag header/)).toBeInTheDocument();
    await expect(hidingEtag.calls.aborted).toEqual([UPLOAD_ID]);
    await expect(hidingEtag.calls.completed).toEqual([]);
  },
};

const hanging = server({ bucket: MOCK_BUCKET_HANGS });

/** Cancel drops the upload and brings the picker back, with nothing to report as an error. */
export const Cancelled: Story = {
  parameters: { apolloClient: { resolvers: hanging.resolvers } },
  play: async ({ canvas, canvasElement }) => {
    await canvas.findByRole('button', { name: /Drop an export here/ });
    await userEvent.upload(fileInput(canvasElement), archive(ARCHIVE_BYTES));
    await expect(await canvas.findByRole('progressbar', { name: /upload progress/ })).toBeInTheDocument();
    await waitFor(() => expect(hanging.calls.signedParts).toHaveLength(PART_COUNT));

    await userEvent.click(canvas.getByRole('button', { name: 'Cancel upload' }));
    await expect(await canvas.findByRole('button', { name: /Drop an export here/ })).toBeInTheDocument();
    await expect(hanging.calls.aborted).toEqual([UPLOAD_ID]);
    await expect(hanging.calls.imports).toEqual([]);
    await expect(canvas.queryByText('Could not import')).not.toBeInTheDocument();
  },
};

const notSigning = server({ signs: false });

/** Cancel works while the server has yet to answer with a part's URL. */
export const CancelledWhileSigning: Story = {
  parameters: { apolloClient: { resolvers: notSigning.resolvers } },
  play: async ({ canvas, canvasElement }) => {
    await canvas.findByRole('button', { name: /Drop an export here/ });
    await userEvent.upload(fileInput(canvasElement), archive(ARCHIVE_BYTES));
    await waitFor(() => expect(notSigning.calls.signedParts).toHaveLength(PART_COUNT));

    await userEvent.click(canvas.getByRole('button', { name: 'Cancel upload' }));
    await expect(await canvas.findByRole('button', { name: /Drop an export here/ })).toBeInTheDocument();
    await expect(notSigning.calls.aborted).toEqual([UPLOAD_ID]);
    await expect(canvas.queryByText('Could not import')).not.toBeInTheDocument();
  },
};

const DROPPED = new TypeError('Failed to fetch');
/** Longer than the wait before a second try. */
const AFTER_A_RETRY = { timeout: 5000 };

/** A server that takes an import whole, except that the first call of `droppedCall` gets no answer. */
function droppingServer(droppedCall: typeof CompleteImportUpload | typeof StartImport) {
  const aborted = fn(() => ({ data: { abortImportUpload: true } }));
  const mocks = [
    { request: { query: LatestImport }, result: { data: { latestImport: null } } },
    {
      request: { query: CreateImportUpload, variables: { sizeBytes: ARCHIVE_BYTES } },
      result: {
        data: {
          createImportUpload: {
            __typename: 'ImportUpload',
            key: KEY,
            uploadId: UPLOAD_ID,
            partSizeBytes: PART_BYTES,
            partCount: PART_COUNT,
          },
        },
      },
    },
    {
      request: { query: SignImportPart, variables: () => true },
      maxUsageCount: PART_COUNT,
      result: { data: { signImportPart: MOCK_BUCKET_OK } },
    },
    { request: { query: droppedCall, variables: () => true }, error: DROPPED },
    {
      request: { query: CompleteImportUpload, variables: () => true },
      result: { data: { completeImportUpload: true } },
    },
    { request: { query: AbortImportUpload, variables: () => true }, result: aborted },
    {
      request: { query: StartImport, variables: { key: KEY } },
      result: { data: { importArchive: { __typename: 'ImportJob', ...job({ skipped: [], failed: [] }) } } },
    },
  ];
  return { aborted, mocks };
}

const droppingCompletion = droppingServer(CompleteImportUpload);

/** The call that completes the upload is dropped once: it is made again, and the upload is kept. */
export const CompletionDropped: Story = {
  parameters: { apolloClient: { mocks: droppingCompletion.mocks } },
  play: async ({ canvas, canvasElement }) => {
    droppingCompletion.aborted.mockClear();
    await canvas.findByRole('button', { name: /Drop an export here/ });
    await userEvent.upload(fileInput(canvasElement), archive(ARCHIVE_BYTES));

    await expect(await canvas.findByText('Finished', {}, AFTER_A_RETRY)).toBeInTheDocument();
    await expect(droppingCompletion.aborted).not.toHaveBeenCalled();
  },
};

const droppingStart = droppingServer(StartImport);

/** The call that starts the import is dropped once: it is made again, and the finished upload is used. */
export const StartDropped: Story = {
  parameters: { apolloClient: { mocks: droppingStart.mocks } },
  play: async ({ canvas, canvasElement }) => {
    droppingStart.aborted.mockClear();
    await canvas.findByRole('button', { name: /Drop an export here/ });
    await userEvent.upload(fileInput(canvasElement), archive(ARCHIVE_BYTES));

    await expect(await canvas.findByText('Finished', {}, AFTER_A_RETRY)).toBeInTheDocument();
    await expect(canvas.queryByText('Could not import')).not.toBeInTheDocument();
    await expect(droppingStart.aborted).not.toHaveBeenCalled();
  },
};

const running = server({
  latest: job({ state: 'RUNNING', total: 10, imported: 3, skipped: [], failed: [], finishedAt: null }),
});

/**
 * An import still running when the tab is opened: its progress, and no second picker, since the
 * server would refuse a second run while this one goes.
 */
export const ImportRunning: Story = {
  parameters: { apolloClient: { resolvers: running.resolvers } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText('Importing…')).toBeInTheDocument();
    await expect(canvas.getByRole('progressbar', { name: 'Import progress' })).toHaveAttribute(
      'aria-valuetext',
      '3 of 10 documents',
    );
    await expect(canvas.queryByRole('button', { name: /Drop an export here/ })).not.toBeInTheDocument();
  },
};

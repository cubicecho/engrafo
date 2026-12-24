import { useApolloClient, useMutation, useQuery } from '@apollo/client/react';
import { useEffect, useState } from 'react';
import { graphql } from '@/__generated__';
import { type ImportJobFieldsFragment, ImportState } from '@/__generated__/graphql';
import { CardLayout } from '@/components/card-layout';
import { Collapsible } from '@/components/collapsible';
import { List } from '@/components/list';
import { ListItem } from '@/components/list-item';
import { PropertyList, PropertyRow } from '@/components/property-list';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { downloadUrl } from '@/components/ui/download-button';
import { FilePicker } from '@/components/ui/file-picker';
import type { PickedFile } from '@/components/ui/file-picker-base';
import { Download } from '@/components/ui/icons';
import { Progress } from '@/components/ui/progress';
import { PART_UPLOAD_DEFAULTS, POLLING_DEFAULTS } from '@/defaults';
import { messageOf } from '@/lib/error-message';
import { formatBytes, formatCount, formatDateTime } from '@/lib/format';
import { retryWhenDropped, uploadParts, withTimeLimit } from '@/lib/upload-parts';

// Settings' Backup tab: the whole archive out as one tar, and an export back in. Neither passes
// the bytes through GraphQL. The export is a single-use link the browser follows and streams to
// disk itself, because a session is a bearer token a plain link cannot carry; the import is PUT
// straight to the bucket in parts, then read there by the server in the background while this polls.

const ImportJobFields = graphql(`
  fragment ImportJobFields on ImportJob {
    id
    state
    total
    imported
    skipped {
      title
      reason
    }
    failed {
      title
      reason
    }
    error
    startedAt
    finishedAt
  }
`);

export const LatestImport = graphql(`
  query LatestImport {
    latestImport {
      ...ImportJobFields
    }
  }
`);

export const CreateExportLink = graphql(`
  mutation CreateExportLink {
    createExportLink {
      path
      expiresAt
    }
  }
`);

export const CreateImportUpload = graphql(`
  mutation CreateImportUpload($sizeBytes: Float!) {
    createImportUpload(sizeBytes: $sizeBytes) {
      key
      uploadId
      partSizeBytes
      partCount
    }
  }
`);

export const SignImportPart = graphql(`
  mutation SignImportPart($key: String!, $uploadId: String!, $sizeBytes: Float!, $partNumber: Int!) {
    signImportPart(key: $key, uploadId: $uploadId, sizeBytes: $sizeBytes, partNumber: $partNumber)
  }
`);

export const CompleteImportUpload = graphql(`
  mutation CompleteImportUpload($key: String!, $uploadId: String!, $parts: [ImportPartInput!]!) {
    completeImportUpload(key: $key, uploadId: $uploadId, parts: $parts)
  }
`);

export const AbortImportUpload = graphql(`
  mutation AbortImportUpload($key: String!, $uploadId: String!) {
    abortImportUpload(key: $key, uploadId: $uploadId)
  }
`);

export const StartImport = graphql(`
  mutation StartImport($key: String!) {
    importArchive(key: $key) {
      ...ImportJobFields
    }
  }
`);

const PERCENT = 100;

const { requestTimeoutSeconds, completeTimeoutSeconds } = PART_UPLOAD_DEFAULTS;

/**
 * The Apollo context that ends a request when a signal fires.
 *
 * @param signal - Ends it.
 * @returns The context, to pass as a call's `context`.
 */
function stoppedBy(signal: AbortSignal) {
  return { fetchOptions: { signal } };
}

/** The name a download is saved as, matching what the server's own header says. */
export function exportFilename(now: Date): string {
  return `engrafo-export-${now.toISOString().slice(0, 10)}.tar`;
}

/** Hands a minted export link to the browser to save: `downloadUrl`, unless a story says otherwise. */
export type SaveExport = (path: string, filename: string) => Promise<void>;

interface ExportCardProps {
  /** Left out, the browser's own download. A story passes a spy: a real download ends its page. */
  saveExport?: SaveExport | undefined;
}

/** The export card: one button, which mints a link and hands it to the browser. */
export function ExportCard({ saveExport = downloadUrl }: ExportCardProps) {
  const [createLink, { loading }] = useMutation(CreateExportLink);
  const [error, setError] = useState<string | undefined>();

  async function download() {
    setError(undefined);
    try {
      const { data } = await createLink();
      if (!data) {
        throw new Error('The server returned no link');
      }
      await saveExport(data.createExportLink.path, exportFilename(new Date()));
    } catch (failure) {
      setError(messageOf(failure) ?? 'The server refused it');
    }
  }

  return (
    <CardLayout
      level={2}
      title="Export"
      description="Every original you uploaded, the searchable PDF and the text read from each, and a metadata.json with titles, folders, dates, receipts and checksums — one .tar, for a backup or for leaving."
      contentSlot={
        error ? <Alert variant="destructive" title="Could not start the export" description={error} /> : null
      }
      footerActionsSlot={
        <Button iconSlot={<Download />} content="Download export" loading={loading} onClick={() => void download()} />
      }
    />
  );
}

/** What an import did, as it stands. */
export function ImportSummary({ job }: { job: ImportJobFieldsFragment }) {
  const running = job.state === ImportState.Running;
  const done = job.imported + job.skipped.length + job.failed.length;
  return (
    <div className="flex flex-col gap-4">
      {running ? (
        <Progress
          value={job.total ? (done / job.total) * PERCENT : null}
          label="Import progress"
          valueLabel={job.total ? `${done} of ${job.total} documents` : undefined}
        />
      ) : null}
      {job.error ? <Alert variant="destructive" title="The import stopped" description={job.error} /> : null}
      <PropertyList
        contentSlot={
          <>
            <PropertyRow
              label="Status"
              value={running ? 'Importing…' : job.state === ImportState.Done ? 'Finished' : 'Stopped'}
            />
            <PropertyRow label="Started" value={formatDateTime(job.startedAt)} />
            <PropertyRow label="Imported" value={formatCount(job.imported, 'document')} />
            <PropertyRow
              label="Skipped"
              value={formatCount(job.skipped.length, 'document')}
              hint="Already in your archive, by checksum."
            />
            <PropertyRow label="Failed" value={formatCount(job.failed.length, 'item')} />
          </>
        }
      />
      {job.failed.length > 0 ? <ImportItems title={`Failed (${job.failed.length})`} items={job.failed} /> : null}
      {job.skipped.length > 0 ? <ImportItems title={`Skipped (${job.skipped.length})`} items={job.skipped} /> : null}
    </div>
  );
}

function ImportItems({ title, items }: { title: string; items: ImportJobFieldsFragment['failed'] }) {
  return (
    <Collapsible
      title={title}
      contentSlot={
        <List
          label={title}
          contentSlot={items.map((item, index) => (
            // Two documents may share a title in different folders, so the index keeps them apart.
            // biome-ignore lint/suspicious/noArrayIndexKey: the list is never reordered
            <ListItem key={`${item.title}-${index}`} title={item.title} description={item.reason} />
          ))}
        />
      }
    />
  );
}

/** An archive on its way to the bucket. */
interface ImportUploadState {
  name: string;
  /** The fraction sent so far, from 0 to 1. */
  progress: number;
  /** Stops it. Null once every part is sent, when there is nothing left to stop. */
  cancel: (() => void) | null;
}

interface ImportCardProps {
  /** `serverConfig.maxImportBytes`. */
  maxImportBytes: number;
}

/** The import card: pick an export, watch it upload, then watch the server read it. */
export function ImportCard({ maxImportBytes }: ImportCardProps) {
  const client = useApolloClient();
  const latest = useQuery(LatestImport);
  const { startPolling, stopPolling } = latest;
  const [createUpload] = useMutation(CreateImportUpload);
  const [signPart] = useMutation(SignImportPart);
  const [completeUpload] = useMutation(CompleteImportUpload);
  const [abortUpload] = useMutation(AbortImportUpload);
  const [startImport] = useMutation(StartImport);
  const [upload, setUpload] = useState<ImportUploadState | null>(null);
  const [error, setError] = useState<string | undefined>();

  const job = latest.data?.latestImport ?? null;
  const running = job?.state === ImportState.Running;
  useEffect(() => {
    if (running) {
      startPolling(POLLING_DEFAULTS.intervalMs);
    } else {
      stopPolling();
    }
    return () => stopPolling();
  }, [running, startPolling, stopPolling]);

  /**
   * Puts an archive in the bucket and answers its key. The parts of one that fails or is cancelled are
   * dropped, as long as the server can be reached to say so.
   */
  async function uploadArchive(name: string, archive: Blob, cancellation: AbortController): Promise<string> {
    const { signal } = cancellation;
    const cancel = () => cancellation.abort();
    const sizeBytes = archive.size;
    setUpload({ name, progress: 0, cancel });
    const { data } = await withTimeLimit(
      (stop) => createUpload({ variables: { sizeBytes }, context: stoppedBy(stop) }),
      { signal, timeoutSeconds: requestTimeoutSeconds },
    );
    if (!data) {
      throw new Error('The server returned no upload');
    }
    const { key, uploadId, ...plan } = data.createImportUpload;
    try {
      const parts = await uploadParts(archive, plan, {
        signal,
        signPart: async (partNumber, stop) => {
          const variables = { key, uploadId, sizeBytes, partNumber };
          const signed = await signPart({ variables, context: stoppedBy(stop) });
          if (!signed.data) {
            throw new Error('The server returned no upload URL');
          }
          return signed.data.signImportPart;
        },
        onProgress: (progress) => setUpload({ name, progress, cancel }),
      });
      setUpload({ name, progress: 1, cancel: null });
      const complete = () =>
        withTimeLimit((stop) => completeUpload({ variables: { key, uploadId, parts }, context: stoppedBy(stop) }), {
          signal,
          timeoutSeconds: completeTimeoutSeconds,
        });
      // A try whose answer was lost may have worked, and completing again is then a success.
      await retryWhenDropped(complete, { signal });
      return key;
    } catch (failure) {
      // Best effort: parts this leaves behind are the bucket's own cleanup rule's to remove.
      const abort = (stop: AbortSignal) => abortUpload({ variables: { key, uploadId }, context: stoppedBy(stop) });
      await withTimeLimit(abort, { timeoutSeconds: requestTimeoutSeconds }).catch(() => undefined);
      throw failure;
    }
  }

  /** Starts reading an uploaded archive in, and shows the run. */
  async function startRun(key: string, signal: AbortSignal) {
    const start = () =>
      withTimeLimit((stop) => startImport({ variables: { key }, context: stoppedBy(stop) }), {
        signal,
        timeoutSeconds: requestTimeoutSeconds,
      });
    // A try whose answer was lost may have started the run, and starting again then answers that run.
    const { data } = await retryWhenDropped(start, { signal });
    if (data) {
      client.writeQuery({ query: LatestImport, data: { latestImport: data.importArchive } });
    }
  }

  async function importFile(file: PickedFile) {
    setError(undefined);
    if (file.size > maxImportBytes) {
      setError(`${file.name} is ${formatBytes(file.size)}; an import takes up to ${formatBytes(maxImportBytes)}.`);
      return;
    }
    const cancellation = new AbortController();
    try {
      if (!file.blob) {
        throw new Error('The browser did not hand over the file');
      }
      const key = await uploadArchive(file.name, file.blob, cancellation);
      await startRun(key, cancellation.signal);
    } catch (failure) {
      const wasCancelled = cancellation.signal.aborted;
      if (!wasCancelled) {
        setError(messageOf(failure) ?? 'The import could not start');
      }
    } finally {
      setUpload(null);
    }
  }

  const cancelUpload = upload?.cancel ?? null;
  const canCancel = cancelUpload !== null;
  return (
    <CardLayout
      level={2}
      title="Import"
      description="Reads an export back in, from this instance or another. Folders are made where missing, a document already here is skipped, and each new one is processed like an upload."
      contentClassName="gap-4"
      contentSlot={
        <>
          {upload ? (
            <div className="flex items-center gap-4">
              <Progress
                className="flex-1"
                value={upload.progress * PERCENT}
                label={`${upload.name} upload progress`}
                valueLabel={`${Math.round(upload.progress * PERCENT)}%`}
              />
              {canCancel && (
                <Button
                  variant="outline"
                  size="sm"
                  content="Cancel"
                  aria-label="Cancel upload"
                  onClick={cancelUpload}
                />
              )}
            </div>
          ) : running ? null : (
            <FilePicker
              label="Drop an export here, or click to choose"
              hint={`An Engrafo .tar (or .tar.gz) · up to ${formatBytes(maxImportBytes)}`}
              // No `accept`, as on the upload panel: the picker drops a file that does not match without
              // a word, where the server refuses anything that is not an export and says why.
              read="none"
              onPickMany={([file]) => {
                if (file) {
                  void importFile(file);
                }
              }}
            />
          )}
          {error ? <Alert variant="destructive" title="Could not import" description={error} /> : null}
          {job ? <ImportSummary job={job} /> : null}
        </>
      }
    />
  );
}

interface BackupSettingsProps {
  maxImportBytes: number;
  saveExport?: SaveExport | undefined;
}

/** Settings' Backup tab. */
export function BackupSettings({ maxImportBytes, saveExport }: BackupSettingsProps) {
  return (
    <>
      <ExportCard saveExport={saveExport} />
      <ImportCard maxImportBytes={maxImportBytes} />
    </>
  );
}

export { ImportJobFields };

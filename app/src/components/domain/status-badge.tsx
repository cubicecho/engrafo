import { DocumentStatusEnum, StepStatusEnum } from '@/__generated__/graphql';
import { StatusBadge, type StatusLook } from '@/components/ui/status-badge';

// Keyed by the generated enums, so a status added to the schema is a type error
// here until it has a label. A word the server sends that neither map knows
// (the server can be newer than this bundle) is drawn as it came, in outline.
const DOCUMENT_STATUSES = {
  [DocumentStatusEnum.PendingUpload]: { label: 'Uploading', variant: 'outline' },
  [DocumentStatusEnum.Uploaded]: { label: 'Queued', variant: 'secondary' },
  [DocumentStatusEnum.Processing]: { label: 'Processing', variant: 'info' },
  [DocumentStatusEnum.Ready]: { label: 'Ready', variant: 'positive' },
  [DocumentStatusEnum.Failed]: { label: 'Failed', variant: 'destructive' },
} as const satisfies Record<DocumentStatusEnum, StatusLook>;

const STEP_STATUSES = {
  [StepStatusEnum.Queued]: { label: 'Queued', variant: 'outline' },
  [StepStatusEnum.Running]: { label: 'Running', variant: 'info' },
  [StepStatusEnum.Succeeded]: { label: 'Done', variant: 'positive' },
  [StepStatusEnum.Skipped]: { label: 'Skipped', variant: 'outline' },
  [StepStatusEnum.Failed]: { label: 'Failed', variant: 'destructive' },
} as const satisfies Record<StepStatusEnum, StatusLook>;

interface StatusBadgeProps {
  /** The status as the server sent it. A word neither map knows is shown as it came. */
  status: string;
}

/**
 * A document's status as a word and a colour: "Queued" rather than `uploaded`.
 *
 * @param props - The document's status.
 * @returns The status badge.
 */
export function DocumentStatusBadge({ status }: StatusBadgeProps) {
  return <StatusBadge status={status} statuses={DOCUMENT_STATUSES} />;
}

/**
 * A pipeline step's status as a word and a colour.
 *
 * @param props - The step's status.
 * @returns The status badge.
 */
export function StepStatusBadge({ status }: StatusBadgeProps) {
  return <StatusBadge status={status} statuses={STEP_STATUSES} />;
}

/**
 * Whether the server is still working through a document, which is when a page
 * showing it should poll.
 *
 * @param status - The document's status.
 * @returns True while the document is queued or being processed.
 */
export function isInProgress(status: string): boolean {
  return status === DocumentStatusEnum.Uploaded || status === DocumentStatusEnum.Processing;
}

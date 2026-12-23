import { BACKUP_DEFAULTS } from '../core/defaults.ts';
import { BYTES_PER_MEBIBYTE, S3_MAX_PARTS } from '../core/wire.ts';

/** How an archive is cut up to be uploaded. */
export interface PartPlan {
  /** Every part's size in bytes but the last's, which is what remains. R2 refuses parts of different sizes. */
  partSizeBytes: number;
  partCount: number;
}

/**
 * Cuts an archive into parts.
 *
 * @param sizeBytes - The archive's size, more than zero.
 * @returns Parts of `BACKUP_DEFAULTS.importPartBytes`, or larger ones in whole MiB where those would be too many.
 */
export function planParts(sizeBytes: number): PartPlan {
  const smallestPartMebibytes = Math.ceil(sizeBytes / S3_MAX_PARTS / BYTES_PER_MEBIBYTE);
  const partSizeBytes = Math.max(BACKUP_DEFAULTS.importPartBytes, smallestPartMebibytes * BYTES_PER_MEBIBYTE);
  return { partSizeBytes, partCount: Math.ceil(sizeBytes / partSizeBytes) };
}

/**
 * The size of one part of an archive.
 *
 * @param sizeBytes - The archive's size.
 * @param partNumber - The part, from 1 to the plan's `partCount`.
 * @returns Its length in bytes.
 */
export function partLength(sizeBytes: number, partNumber: number): number {
  const { partSizeBytes } = planParts(sizeBytes);
  const start = (partNumber - 1) * partSizeBytes;
  return Math.min(partSizeBytes, sizeBytes - start);
}

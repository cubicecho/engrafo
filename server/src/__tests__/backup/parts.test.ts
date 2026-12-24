import { describe, expect, it } from 'vitest';
import { partLength, planParts } from '../../backup/parts.ts';
import { BACKUP_DEFAULTS } from '../../core/defaults.ts';
import { BYTES_PER_MEBIBYTE, S3_MAX_PARTS } from '../../core/wire.ts';

const { importPartBytes } = BACKUP_DEFAULTS;

describe('planParts', () => {
  it('cuts equal parts, and the last is what remains', () => {
    const size = importPartBytes * 2 + 7;
    expect(planParts(size)).toEqual({ partSizeBytes: importPartBytes, partCount: 3 });
    expect([1, 2, 3].map((part) => partLength(size, part))).toEqual([importPartBytes, importPartBytes, 7]);
  });

  it('has no empty last part', () => {
    expect(planParts(importPartBytes).partCount).toBe(1);
    expect(partLength(importPartBytes, 1)).toBe(importPartBytes);
  });

  it('grows the parts in whole MiB rather than pass the most S3 takes', () => {
    expect(planParts(importPartBytes * S3_MAX_PARTS).partSizeBytes).toBe(importPartBytes);
    const { partSizeBytes, partCount } = planParts(importPartBytes * S3_MAX_PARTS + 1);
    expect(partSizeBytes).toBe(importPartBytes + BYTES_PER_MEBIBYTE);
    expect(partCount).toBeLessThanOrEqual(S3_MAX_PARTS);
  });
});

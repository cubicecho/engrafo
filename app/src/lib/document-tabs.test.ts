import { describe, expect, it } from 'vitest';
import { documentTab } from './document-tabs';

const BOTH = { preview: true, tables: true };

describe('documentTab', () => {
  it('shows the tab the URL names when the page has it', () => {
    expect(documentTab('tables', BOTH)).toBe('tables');
    expect(documentTab('history', { preview: false, tables: false })).toBe('history');
  });

  it('falls back to the preview, or the text without one', () => {
    expect(documentTab(null, BOTH)).toBe('preview');
    expect(documentTab('nonsense', BOTH)).toBe('preview');
    expect(documentTab('tables', { preview: true, tables: false })).toBe('preview');
    expect(documentTab('tables', { preview: false, tables: false })).toBe('text');
    expect(documentTab('preview', { preview: false, tables: true })).toBe('text');
  });
});

import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, waitFor, within } from 'storybook/test';
import { TABLE_PREVIEW_DEFAULTS } from '@/defaults';
import { DocumentTablesCard, type TextTable } from './document-tables-card';

const FEES: TextTable = {
  heading: 'Fees',
  header: ['Item', ''],
  rows: [
    ['Late payment', '-4.50'],
    ['Card', '12.00\nper year'],
  ],
  csv: 'Item,\r\nLate payment,-4.50\r\nCard,"12.00\nper year"\r\n',
};
const UNTITLED: TextTable = { heading: null, header: ['Part'], rows: [['R1']], csv: 'Part\r\nR1\r\n' };

const LONG_ROW_COUNT = 205;

const meta = {
  title: 'Domain/DocumentTablesCard',
  component: DocumentTablesCard,
  parameters: { layout: 'padded' },
  args: { documentTitle: 'Statement', tables: [FEES, UNTITLED] },
} satisfies Meta<typeof DocumentTablesCard>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Each table under its heading, or its number without one, with its own copy and download. */
export const SeveralTables: Story = {
  play: async ({ canvas }) => {
    const headings = canvas.getAllByRole('heading', { level: 3 });
    await expect(headings.map((heading) => heading.textContent)).toEqual(['Fees', 'Table 2']);
    const fees = within(canvas.getByRole('table', { name: 'Table 1' }));
    await expect(fees.getByRole('columnheader', { name: 'Column 2' })).toBeInTheDocument();
    await expect(fees.getByRole('cell', { name: '-4.50' })).toBeInTheDocument();
    await expect(canvas.getByText(/Check them before you rely on them/)).toBeInTheDocument();
    await expect(canvas.getByRole('button', { name: 'Copy table 2 as CSV' })).toBeInTheDocument();
    await expect(canvas.getByRole('button', { name: 'Download table 2 as CSV' })).toBeInTheDocument();
  },
};

/** The download is the server's CSV, named for the document and the table. */
export const Downloads: Story = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    const saved: { name: string; url: string }[] = [];
    const { body } = canvasElement.ownerDocument;
    // Caught before the browser saves it: a test run should not leave files behind.
    const catchDownload = (event: Event) => {
      const link = event.target instanceof Element ? event.target.closest('a[download]') : null;
      if (link instanceof HTMLAnchorElement) {
        event.preventDefault();
        saved.push({ name: link.download, url: link.href });
      }
    };
    body.addEventListener('click', catchDownload, true);
    try {
      await userEvent.click(canvas.getByRole('button', { name: 'Download table 1 as CSV' }));
      await waitFor(() => expect(saved).toHaveLength(1));
      await expect(saved[0]?.name).toBe('Statement - table 1.csv');
    } finally {
      body.removeEventListener('click', catchDownload, true);
    }
  },
};

/** A long table draws its first rows and says how many there are. */
export const LongTable: Story = {
  args: {
    tables: [{ ...UNTITLED, rows: Array.from({ length: LONG_ROW_COUNT }, (_, index) => [`R${index}`]) }],
  },
  play: async ({ canvas }) => {
    const { maxRows } = TABLE_PREVIEW_DEFAULTS;
    await expect(canvas.getByText(new RegExp(`First ${maxRows} of ${LONG_ROW_COUNT} rows`))).toBeInTheDocument();
    // The header is a row too.
    await expect(canvas.getAllByRole('row')).toHaveLength(maxRows + 1);
  },
};

/** The server would not read them: its reason is said, rather than an empty card. */
export const Refused: Story = {
  args: { tables: [], error: new Error('This document’s text is too large to read tables from.') },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('alert')).toHaveTextContent('too large to read tables from');
  },
};

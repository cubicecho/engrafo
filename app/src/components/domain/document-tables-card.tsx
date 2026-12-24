import { CardLayout } from '@/components/card-layout';
import { Section } from '@/components/section';
import { Alert } from '@/components/ui/alert';
import { CopyButton } from '@/components/ui/copy-button';
import { DownloadButton } from '@/components/ui/download-button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { TABLE_PREVIEW_DEFAULTS } from '@/defaults';
import { describeError } from '@/lib/error-message';
import { formatCount, joinStats } from '@/lib/format';

/** A table as the server read it from the document's text. */
export interface TextTable {
  /** The nearest heading above it in the document. */
  heading: string | null;
  header: readonly string[];
  rows: readonly (readonly string[])[];
  /** The whole table as CSV, safe to open in a spreadsheet. */
  csv: string;
}

interface DocumentTablesCardProps {
  /** Names the files the tables are saved as. */
  documentTitle: string;
  /** The document's tables, in reading order. */
  tables: readonly TextTable[];
  /** Whether they are still being read. */
  loading?: boolean;
  /** Why they could not be read. */
  error?: Error | undefined;
}

/** One table under the heading it has in the document, with its copy and download. */
function TextTableSection({
  table,
  number,
  documentTitle,
}: {
  table: TextTable;
  /** Its place in the document, from 1, which tells apart two tables under one heading. */
  number: number;
  documentTitle: string;
}) {
  const { maxRows } = TABLE_PREVIEW_DEFAULTS;
  const name = `Table ${number}`;
  const isCut = table.rows.length > maxRows;
  const rowCount = formatCount(table.rows.length, 'row');
  return (
    <Section
      level={3}
      title={table.heading ?? name}
      description={joinStats(
        table.heading !== null && name,
        isCut ? `First ${maxRows} of ${rowCount}. Copy or download for all of them.` : rowCount,
      )}
      actionSlot={
        <>
          <CopyButton value={table.csv} label={`Copy table ${number} as CSV`} />
          <DownloadButton
            source={table.csv}
            filename={`${documentTitle} - table ${number}.csv`}
            mimeType="text/csv"
            label={`Download table ${number} as CSV`}
          />
        </>
      }
      contentSlot={
        <Table aria-label={name} maxHeight="md">
          <TableHeader className="bg-secondary">
            <TableRow>
              {table.header.map((column, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: a column has no id, and two may share a name.
                <TableHead key={index}>
                  {column === '' ? <span className="sr-only">Column {index + 1}</span> : column}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {table.rows.slice(0, maxRows).map((row, rowIndex) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a row has no id, and the list never reorders.
              <TableRow key={rowIndex}>
                {row.map((cell, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: a cell is its column's place.
                  <TableCell key={index} className="whitespace-pre-line">
                    {cell}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      }
    />
  );
}

/** The tables in a document's text, each to read, copy or save as CSV. */
export function DocumentTablesCard({ documentTitle, tables, loading = false, error }: DocumentTablesCardProps) {
  return (
    <CardLayout
      level={2}
      title="Tables"
      description="Read from the text. Check them before you rely on them."
      loading={loading}
      contentSlot={
        error ? (
          <Alert variant="destructive" title="Could not read the tables" description={describeError(error)} />
        ) : (
          <div className="flex flex-col gap-8">
            {tables.map((table, index) => (
              <TextTableSection
                // biome-ignore lint/suspicious/noArrayIndexKey: a table is known by its place in the document.
                key={index}
                table={table}
                number={index + 1}
                documentTitle={documentTitle}
              />
            ))}
          </div>
        )
      }
    />
  );
}

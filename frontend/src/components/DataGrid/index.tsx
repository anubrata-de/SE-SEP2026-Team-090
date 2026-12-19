import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  CellStyleModule,
  ClientSideRowModelApiModule,
  ClientSideRowModelModule,
  ColumnApiModule,
  ColumnAutoSizeModule,
  EventApiModule,
  ModuleRegistry,
  NumberFilterModule,
  PaginationModule,
  QuickFilterModule,
  RowApiModule,
  RowAutoHeightModule,
  RowStyleModule,
  TextFilterModule,
  ValidationModule,
  themeQuartz,
  type ColDef,
  type Column,
  type GetRowIdParams,
  type GridApi,
  type GridReadyEvent,
  type RowClassParams,
} from 'ag-grid-community';
import { AgGridReact } from 'ag-grid-react';
import { ChevronDown, ChevronUp, Columns3, RotateCcw, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { cn } from '@/utils/cn';
import { readGridLayout, writeGridLayout } from '@/components/DataGrid/layout';

// Only the features the grids use, which keeps AG Grid's download smaller. ValidationModule explains a misused option
// or a missing module, so it's registered in development only.
ModuleRegistry.registerModules([
  ClientSideRowModelModule,
  ClientSideRowModelApiModule,
  RowApiModule,
  TextFilterModule,
  NumberFilterModule,
  QuickFilterModule,
  PaginationModule,
  RowAutoHeightModule,
  RowStyleModule,
  CellStyleModule,
  ColumnApiModule,
  ColumnAutoSizeModule,
  EventApiModule,
  ...(import.meta.env.DEV ? [ValidationModule] : []),
]);

/** AG Grid's Quartz theme in the app's colours, type and radii, so the grid looks like the rest of the admin pages. */
export const gridTheme = themeQuartz.withParams({
  fontFamily: 'inherit',
  fontSize: 15,
  headerFontSize: 13,
  headerFontWeight: 600,
  backgroundColor: 'hsl(var(--card))',
  foregroundColor: 'hsl(var(--foreground))',
  headerTextColor: 'hsl(var(--muted-foreground))',
  headerBackgroundColor: 'hsl(var(--muted) / 0.55)',
  chromeBackgroundColor: 'hsl(var(--card))',
  oddRowBackgroundColor: 'hsl(var(--background))',
  accentColor: 'hsl(var(--primary))',
  borderColor: 'hsl(var(--border))',
  selectedRowBackgroundColor: 'hsl(var(--primary-soft))',
  inputBackgroundColor: 'hsl(var(--background))',
  borderRadius: 12,
  wrapperBorderRadius: 16,
  spacing: 8,
  // Room above and below each row and between columns, so rows with a badge or two lines don't crowd.
  rowVerticalPaddingScale: 1.6,
  cellHorizontalPadding: 20,
  headerHeight: 48,
  rowBorder: { style: 'solid', width: 1, color: 'hsl(var(--border) / 0.6)' },
  headerColumnBorder: false,
  columnBorder: false,
  browserColorScheme: 'light',
});

export interface DataGridProps<T> {
  rows: T[];
  columns: ColDef<T>[];
  /** Names the grid, its search box and its column chooser. */
  label: string;
  /** Plural, for counts: "students". */
  noun: string;
  getRowId: (row: T) => string;
  rowClass?: (row: T) => string | undefined;
  /** Keeps each admin's column order, widths, visibility and sort in this browser, under this key. */
  storageKey?: string;
  /**
   * The server pages, filters and orders the rows, so the grid only moves, resizes and hides columns. Sorting or
   * filtering one page in the browser would look like the whole list and mislead.
   */
  serverSide?: boolean;
  /** Rows per page. Every row on one page if left out. */
  pageSize?: number;
  /** Says how many rows match. Off when the page says it itself. */
  showCount?: boolean;
  /** More controls next to the search box. */
  toolbar?: ReactNode;
  /** Passed to every cell renderer as `context`, for actions that live on the page. */
  context?: unknown;
  className?: string;
}

/**
 * A data grid on AG Grid Community: sorting, a filter in each header, quick search, dragging columns to reorder
 * and resize them, and a chooser to show or hide them. Column choices are kept per grid in this browser.
 */
export function DataGrid<T>({
  rows,
  columns,
  label,
  noun,
  getRowId,
  rowClass,
  storageKey,
  serverSide = false,
  pageSize,
  showCount = true,
  toolbar,
  context,
  className,
}: DataGridProps<T>) {
  const api = useRef<GridApi<T> | null>(null);
  const resetting = useRef(false);
  const [search, setSearch] = useState('');
  const [shown, setShown] = useState(rows.length);
  const [filtering, setFiltering] = useState(false);
  const [gridColumns, setGridColumns] = useState<Column[]>([]);
  // The chooser renders with the grid's API, so it's kept in state too; callbacks read the ref.
  const [gridApi, setGridApi] = useState<GridApi<T> | null>(null);

  const defaultColDef = useMemo<ColDef<T>>(
    () => ({
      sortable: !serverSide,
      // Filters open from the funnel in each header rather than a row of boxes under it, which crowded every grid.
      filter: !serverSide,
      resizable: true,
      wrapText: true,
      autoHeight: true,
      wrapHeaderText: true,
      autoHeaderHeight: true,
      flex: 1,
      minWidth: 130,
      suppressHeaderMenuButton: true,
      filterParams: { buttons: ['reset'], maxNumConditions: 1 },
    }),
    [serverSide],
  );

  const refresh = useCallback(() => {
    const grid = api.current;
    if (!grid || grid.isDestroyed()) return;
    setShown(grid.getDisplayedRowCount());
    setFiltering(grid.isAnyFilterPresent());
    setGridColumns([...(grid.getAllGridColumns() ?? [])]);
  }, []);

  const save = useCallback(() => {
    if (api.current && !api.current.isDestroyed() && !resetting.current) writeGridLayout(storageKey, api.current.getColumnState());
    refresh();
  }, [storageKey, refresh]);

  const onGridReady = (event: GridReadyEvent<T>) => {
    api.current = event.api;
    setGridApi(event.api);
    const saved = readGridLayout(storageKey);
    if (saved) event.api.applyColumnState({ state: saved, applyOrder: true });
    refresh();
  };

  const many = pageSize !== undefined && rows.length > pageSize;
  const sizes = pageSize === undefined ? [] : [...new Set([pageSize, 25, 50, 100])].sort((a, b) => a - b);

  return (
    <div className={cn('flex flex-col gap-3', className)}>
      <div className="flex flex-wrap items-center gap-3">
        {!serverSide && (
          <div className="relative min-w-[200px] max-w-sm flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Search ${noun}`}
              aria-label={`Search ${label}`}
              className="h-10 pl-10"
            />
          </div>
        )}
        {toolbar}
        <div className="ml-auto flex items-center gap-2">
          {(filtering || search) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setSearch('');
                api.current?.setFilterModel(null);
              }}
            >
              <X /> Clear filters
            </Button>
          )}
          <ColumnChooser
            label={label}
            columns={gridColumns}
            api={gridApi}
            onReset={() => {
              // The reset moves and shows columns, and the grid reports that a moment later, which would save them again.
              resetting.current = true;
              api.current?.resetColumnState();
              writeGridLayout(storageKey, null);
              window.setTimeout(() => {
                resetting.current = false;
                refresh();
              });
            }}
          />
        </div>
      </div>

      <div role="region" aria-label={label} className="data-grid">
        <AgGridReact<T>
          theme={gridTheme}
          rowData={rows}
          columnDefs={columns}
          defaultColDef={defaultColDef}
          context={context}
          getRowId={(params: GetRowIdParams<T>) => getRowId(params.data)}
          getRowClass={rowClass ? (params: RowClassParams<T>) => (params.data ? rowClass(params.data) : undefined) : undefined}
          quickFilterText={serverSide ? undefined : search}
          domLayout="autoHeight"
          pagination={many}
          paginationPageSize={pageSize}
          paginationPageSizeSelector={many ? sizes : false}
          // At most a page of rows (100), so every row is in the page: find-in-page and screen readers see them all.
          suppressColumnVirtualisation
          suppressRowVirtualisation
          ensureDomOrder
          enableCellTextSelection
          suppressDragLeaveHidesColumns
          animateRows={false}
          overlayNoRowsTemplate={`<span>No ${noun} match.</span>`}
          onGridReady={onGridReady}
          onFilterChanged={refresh}
          onRowDataUpdated={refresh}
          onColumnMoved={(e) => e.finished && save()}
          onColumnResized={(e) => e.finished && e.source === 'uiColumnResized' && save()}
          onColumnVisible={save}
          onSortChanged={save}
        />
      </div>

      {!serverSide && showCount && (!many || shown < rows.length) && (
        <span className="text-sm text-muted-foreground" aria-live="polite">
          {shown < rows.length ? `Showing ${shown} of ${rows.length} ${noun}` : `${rows.length} ${noun}`}
        </span>
      )}
    </div>
  );
}

function columnName(column: Column): string {
  return column.getColDef().headerName ?? column.getColId();
}

/** Show or hide columns and move them, without dragging. A column with lockVisible always stays, such as the name. */
function ColumnChooser({ label, columns, api, onReset }: { label: string; columns: Column[]; api: GridApi | null; onReset: () => void }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Columns3 /> Columns
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Columns</DialogTitle>
          <DialogDescription>
            Choose which columns {label.toLowerCase()} shows, and in what order. You can also drag a column&apos;s header to move it, or its edge to
            resize it. Kept in this browser.
          </DialogDescription>
        </DialogHeader>
        <ul className="flex flex-col gap-1" aria-label="Columns">
          {columns.map((column, index) => {
            const name = columnName(column);
            const id = `column-${column.getColId()}`;
            const locked = Boolean(column.getColDef().lockVisible);
            return (
              <li key={column.getColId()} className="flex items-center gap-3 rounded-xl px-2 py-1.5">
                <Checkbox id={id} checked={column.isVisible()} disabled={locked} onCheckedChange={(checked) => api?.setColumnsVisible([column], checked === true)} />
                <label htmlFor={id} className={cn('flex-1 text-[15px]', locked && 'text-muted-foreground')}>
                  {name}
                </label>
                <Button variant="ghost" size="icon" className="size-8" aria-label={`Move ${name} up`} disabled={index === 0} onClick={() => api?.moveColumns([column], index - 1)}>
                  <ChevronUp />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-8"
                  aria-label={`Move ${name} down`}
                  disabled={index === columns.length - 1}
                  onClick={() => api?.moveColumns([column], index + 1)}
                >
                  <ChevronDown />
                </Button>
              </li>
            );
          })}
        </ul>
        <Button variant="outline" size="sm" className="w-fit" onClick={onReset}>
          <RotateCcw /> Reset columns
        </Button>
      </DialogContent>
    </Dialog>
  );
}

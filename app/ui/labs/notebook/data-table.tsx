"use client";

// A lab's data table (docs/labs/lab-framework.md §12): a row per quantity,
// a column per trial. Typed cells are buttons the student selects before
// typing the value (on the in-room screen, or in the notebook panel);
// computed cells (a titre, 1/V) only show their value. The lab says what
// each cell holds; this draws it the same way in either host.

export type DataRow<R extends string> = {
  id: R;
  /** The row's heading, with its unit: "Initial burette reading (mL)". */
  label: string;
  /** Worked out from other cells, so it can't be selected. */
  computed?: boolean;
};

export type DataCell<R extends string> = { row: R; column: number };

export type DataTableProps<R extends string> = {
  /** The heading over the row labels: "Trial". */
  corner: string;
  columns: readonly string[];
  rows: readonly DataRow<R>[];
  /** A cell's value as written (null when empty). */
  value: (cell: DataCell<R>) => string | null;
  selected: DataCell<R> | null;
  onSelect: (cell: DataCell<R>) => void;
  /** How a screen reader names a cell: "Rough initial reading". */
  cellLabel: (cell: DataCell<R>) => string;
  testId: (cell: DataCell<R>) => string;
};

export function DataTable<R extends string>({ corner, columns, rows, value, selected, onSelect, cellLabel, testId }: DataTableProps<R>) {
  return (
    <table className="w-full table-fixed border-collapse text-[15px]">
      <thead>
        <tr>
          <th className="w-[38%] border border-slate-300 bg-slate-100 px-2 py-1.5 text-left font-semibold">{corner}</th>
          {columns.map((c) => (
            <th key={c} className="border border-slate-300 bg-amber-50 px-2 py-1.5 text-center font-semibold">
              {c}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.id}>
            <th scope="row" className="border border-slate-300 bg-slate-50 px-2 py-2 text-left font-medium">
              {row.label}
            </th>
            {columns.map((_, column) => {
              const cell = { row: row.id, column };
              const v = value(cell);
              if (row.computed) {
                return (
                  <td key={column} className="border border-slate-300 px-2 py-2 text-center font-mono font-semibold text-brand-700" data-testid={testId(cell)}>
                    {v ?? ""}
                  </td>
                );
              }
              const isSelected = selected?.column === column && selected.row === row.id;
              return (
                <td key={column} className="border border-slate-300 p-0">
                  <button
                    type="button"
                    onClick={() => onSelect(cell)}
                    aria-pressed={isSelected}
                    aria-label={`${cellLabel(cell)}${v === null ? ", empty" : `, ${v}`}`}
                    className={`block h-10 w-full font-mono ${isSelected ? "bg-brand-100 ring-2 ring-brand-500 ring-inset" : "hover:bg-slate-50"}`}
                    data-testid={testId(cell)}
                  >
                    {v === null ? isSelected ? <span className="text-brand-500">●</span> : "" : v}
                  </button>
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

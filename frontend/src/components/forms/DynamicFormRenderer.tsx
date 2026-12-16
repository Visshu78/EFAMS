import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { FormSchemaDocument, FormSectionConfig } from '../../types/models';

const RATING_LABELS: Record<number, string> = {
  1: 'Lowest',
  2: 'Low',
  3: 'Moderate',
  4: 'High',
  5: 'Highest',
};

interface DynamicFormRendererProps {
  schema: FormSchemaDocument;
  value: Record<string, any>;
  onChange?: (updatedSections: Record<string, any>) => void;
  readOnly?: boolean;
  activeSectionFilter?: string | null;
}

export const DynamicFormRenderer: React.FC<DynamicFormRendererProps> = ({
  schema,
  value,
  onChange,
  readOnly = false,
  activeSectionFilter = null,
}) => {
  const sectionsData = value || {};

  const updateFieldGroupValue = (secId: string, fieldId: string, newVal: any) => {
    if (readOnly || !onChange) return;
    const prevSec = sectionsData[secId] || {};
    onChange({
      ...sectionsData,
      [secId]: {
        ...prevSec,
        [fieldId]: newVal,
      },
    });
  };

  const updateLongTextValue = (secId: string, text: string) => {
    if (readOnly || !onChange) return;
    onChange({
      ...sectionsData,
      [secId]: { text },
    });
  };

  const updateTableCell = (secId: string, rowId: string, colId: string, cellVal: any) => {
    if (readOnly || !onChange) return;
    const prevSec = sectionsData[secId] || {};
    const prevCells = prevSec.cells || {};
    const prevRow = prevCells[rowId] || {};
    onChange({
      ...sectionsData,
      [secId]: {
        ...prevSec,
        cells: {
          ...prevCells,
          [rowId]: {
            ...prevRow,
            [colId]: cellVal,
          },
        },
      },
    });
  };

  const addOpenTableRow = (secId: string) => {
    if (readOnly || !onChange) return;
    const prevSec = sectionsData[secId] || {};
    const prevCells = prevSec.cells || {};
    const keys = Object.keys(prevCells);
    const nextCells =
      keys.length === 0
        ? { open_row_1: {}, open_row_2: {} }
        : { ...prevCells, [`open_row_${Date.now().toString().slice(-5)}`]: {} };
    onChange({
      ...sectionsData,
      [secId]: {
        ...prevSec,
        cells: nextCells,
      },
    });
  };

  const removeOpenTableRow = (secId: string, rowId: string) => {
    if (readOnly || !onChange) return;
    const prevSec = sectionsData[secId] || {};
    const prevCells = { ...(prevSec.cells || {}) };
    delete prevCells[rowId];
    onChange({
      ...sectionsData,
      [secId]: {
        ...prevSec,
        cells: prevCells,
      },
    });
  };

  const updateRating = (secId: string, paramId: string, ratingVal: number) => {
    if (readOnly || !onChange) return;
    const prevSec = sectionsData[secId] || {};
    const prevRatings = prevSec.ratings || {};
    onChange({
      ...sectionsData,
      [secId]: {
        ...prevSec,
        ratings: {
          ...prevRatings,
          [paramId]: ratingVal,
        },
      },
    });
  };

  const renderSectionBody = (sec: FormSectionConfig) => {
    const secState = sectionsData[sec.id] || {};

    if (sec.kind === 'FIELD_GROUP') {
      return (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {sec.fields.map((fld) => {
            const val = secState[fld.id] ?? '';
            const isReq = sec.required && fld.required;

            return (
              <div
                key={fld.id}
                className={fld.field_type === 'long_text' ? 'md:col-span-2' : ''}
              >
                <label className="block text-sm font-semibold text-ink mb-1">
                  {fld.label}
                  {isReq && <span className="text-crimson ml-1">*</span>}
                </label>
                {fld.help_text && !readOnly && (
                  <p className="text-xs text-muted mb-1.5">{fld.help_text}</p>
                )}

                {readOnly ? (
                  <div className="px-3 py-2 rounded bg-subtle border border-khakiborder text-sm text-ink min-h-[38px]">
                    {val !== '' && val !== null && val !== undefined ? String(val) : '—'}
                  </div>
                ) : fld.field_type === 'long_text' ? (
                  <textarea
                    rows={3}
                    value={val}
                    placeholder={fld.placeholder || ''}
                    onChange={(e) => updateFieldGroupValue(sec.id, fld.id, e.target.value)}
                    className="input-field"
                  />
                ) : fld.field_type === 'number' ? (
                  <input
                    type="number"
                    value={val}
                    placeholder={fld.placeholder || ''}
                    onChange={(e) => updateFieldGroupValue(sec.id, fld.id, e.target.value)}
                    className="input-field"
                  />
                ) : fld.field_type === 'date' ? (
                  <input
                    type="date"
                    value={val}
                    onChange={(e) => updateFieldGroupValue(sec.id, fld.id, e.target.value)}
                    className="input-field"
                  />
                ) : fld.field_type === 'month_year' ? (
                  <input
                    type="month"
                    value={val}
                    onChange={(e) => updateFieldGroupValue(sec.id, fld.id, e.target.value)}
                    className="input-field"
                  />
                ) : fld.field_type === 'dropdown' ? (
                  <select
                    value={val}
                    onChange={(e) => updateFieldGroupValue(sec.id, fld.id, e.target.value)}
                    className="input-field"
                  >
                    <option value="">{fld.placeholder || 'Select an option...'}</option>
                    {(fld.options || []).map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                ) : fld.field_type === 'radio' || fld.field_type === 'binary' ? (
                  <div className="flex flex-wrap gap-3 pt-1">
                    {(fld.options || []).map((opt) => (
                      <label
                        key={opt}
                        className={`inline-flex items-center gap-2 px-3 py-1.5 rounded border text-sm cursor-pointer ${
                          val === opt
                            ? 'bg-sage-bg border-olive text-sage-text font-semibold'
                            : 'bg-surface border-khakiborder text-ink'
                        }`}
                      >
                        <input
                          type="radio"
                          name={`${sec.id}_${fld.id}`}
                          value={opt}
                          checked={val === opt}
                          onChange={() => updateFieldGroupValue(sec.id, fld.id, opt)}
                          className="accent-olive"
                        />
                        {opt}
                      </label>
                    ))}
                  </div>
                ) : (
                  <input
                    type="text"
                    value={val}
                    placeholder={fld.placeholder || ''}
                    onChange={(e) => updateFieldGroupValue(sec.id, fld.id, e.target.value)}
                    className="input-field"
                  />
                )}
              </div>
            );
          })}
        </div>
      );
    }

    if (sec.kind === 'LONG_TEXT') {
      const txt = typeof secState === 'string' ? secState : secState.text || '';
      return (
        <div>
          {readOnly ? (
            <div className="p-3.5 rounded bg-subtle border border-khakiborder text-sm text-ink whitespace-pre-wrap min-h-[72px]">
              {txt || '—'}
            </div>
          ) : (
            <textarea
              rows={4}
              maxLength={sec.max_length || 4000}
              value={txt}
              placeholder={sec.placeholder || `Enter ${sec.title.toLowerCase()}...`}
              onChange={(e) => updateLongTextValue(sec.id, e.target.value)}
              className="input-field"
            />
          )}
        </div>
      );
    }

    if (sec.kind === 'DYNAMIC_TABLE') {
      const cells = secState.cells || {};
      const isOpenTable = !sec.rows || sec.rows.length === 0;
      const firstColHeader = (sec.row_header_label || '').trim();
      const openColumns: FormSectionConfig['columns'] = isOpenTable
        ? [
            ...(firstColHeader
              ? [
                  {
                    id: '__row_label__',
                    header: firstColHeader,
                    input_type: 'short_text' as const,
                    required: false,
                    placeholder: '',
                    options: [],
                  },
                ]
              : []),
            ...sec.columns,
          ]
        : sec.columns;
      const openRowIds = isOpenTable
        ? Object.keys(cells).length > 0
          ? Object.keys(cells)
          : readOnly
            ? []
            : ['open_row_1']
        : [];

      const renderCellInput = (rowId: string, col: FormSectionConfig['columns'][number], cVal: any) => {
        if (readOnly) {
          return (
            <div className="text-sm text-ink px-2 py-1 whitespace-pre-wrap">
              {cVal !== '' && cVal !== null && cVal !== undefined ? String(cVal) : '—'}
            </div>
          );
        }
        if (col.input_type === 'long_text') {
          return (
            <textarea
              rows={2}
              value={cVal}
              placeholder={col.placeholder || ''}
              onChange={(e) => updateTableCell(sec.id, rowId, col.id, e.target.value)}
              className="input-field py-1.5 text-xs"
            />
          );
        }
        if (col.input_type === 'number') {
          return (
            <input
              type="number"
              value={cVal}
              placeholder={col.placeholder || ''}
              onChange={(e) => updateTableCell(sec.id, rowId, col.id, e.target.value)}
              className="input-field py-1.5 text-xs"
            />
          );
        }
        if (col.input_type === 'dropdown') {
          return (
            <select
              value={cVal}
              onChange={(e) => updateTableCell(sec.id, rowId, col.id, e.target.value)}
              className="input-field py-1.5 text-xs"
            >
              <option value="">{col.placeholder || 'Select...'}</option>
              {(col.options || []).map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          );
        }
        return (
          <input
            type="text"
            value={cVal}
            placeholder={col.placeholder || ''}
            onChange={(e) => updateTableCell(sec.id, rowId, col.id, e.target.value)}
            className="input-field py-1.5 text-xs"
          />
        );
      };

      return (
        <div className="space-y-2">
          <div className="overflow-x-auto border border-khakiborder rounded-md">
            <table className="w-full text-left border-collapse min-w-[640px]">
              <thead>
                <tr className="bg-chrome border-b border-khakiborder">
                  {!isOpenTable && (
                    <th className="py-2.5 px-3 text-xs font-bold uppercase tracking-wider text-ink border-r border-khakiborder w-56">
                      {sec.row_header_label || 'Parameter'}
                    </th>
                  )}
                  {(isOpenTable ? openColumns : sec.columns).map((col) => (
                    <th
                      key={col.id}
                      className="py-2.5 px-3 text-xs font-bold uppercase tracking-wider text-ink border-r last:border-r-0 border-khakiborder"
                    >
                      {col.header}
                      {sec.required && col.required && !isOpenTable && (
                        <span className="text-crimson ml-1">*</span>
                      )}
                    </th>
                  ))}
                  {isOpenTable && !readOnly && (
                    <th className="py-2.5 px-2 text-xs font-bold uppercase tracking-wider text-ink w-12 text-center" />
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-khakiborder bg-surface">
                {isOpenTable ? (
                  openRowIds.length === 0 ? (
                    <tr>
                      <td
                        colSpan={Math.max(1, openColumns.length)}
                        className="py-4 px-3 text-xs text-muted text-center"
                      >
                        No entries recorded.
                      </td>
                    </tr>
                  ) : (
                    openRowIds.map((rId) => {
                      const rowCells = cells[rId] || {};
                      return (
                        <tr key={rId} className="hover:bg-subtle/40">
                          {openColumns.map((col) => (
                            <td
                              key={col.id}
                              className="p-2 border-r last:border-r-0 border-khakiborder align-top"
                            >
                              {renderCellInput(rId, col, rowCells[col.id] ?? '')}
                            </td>
                          ))}
                          {!readOnly && (
                            <td className="p-2 text-center align-top">
                              <button
                                type="button"
                                disabled={openRowIds.length <= 1}
                                onClick={() => removeOpenTableRow(sec.id, rId)}
                                className="p-1.5 text-crimson hover:bg-crimson/10 rounded disabled:opacity-30"
                                title="Remove row"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )
                ) : (
                  sec.rows.map((row) => {
                    const rowCells = cells[row.id] || {};
                    return (
                      <tr key={row.id} className="hover:bg-subtle/40">
                        <td className="py-2.5 px-3 text-sm font-semibold text-ink bg-subtle/50 border-r border-khakiborder align-top">
                          {row.label}
                          {sec.required && row.required && (
                            <span className="text-crimson ml-1">*</span>
                          )}
                        </td>
                        {sec.columns.map((col) => (
                          <td
                            key={col.id}
                            className="p-2 border-r last:border-r-0 border-khakiborder align-top"
                          >
                            {renderCellInput(row.id, col, rowCells[col.id] ?? '')}
                          </td>
                        ))}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          {isOpenTable && !readOnly && (
            <button
              type="button"
              onClick={() => addOpenTableRow(sec.id)}
              className="btn-secondary py-1.5 px-3 text-xs"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Row
            </button>
          )}
        </div>
      );
    }

    if (sec.kind === 'RATING_MATRIX') {
      const ratings = secState.ratings || {};
      return (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-3 text-xs text-muted bg-subtle px-3 py-2 rounded border border-khakiborder">
            <span className="font-semibold text-ink">Rating Scale:</span>
            <span>1 – Lowest</span>
            <span>•</span>
            <span>2 – Low</span>
            <span>•</span>
            <span>3 – Moderate</span>
            <span>•</span>
            <span>4 – High</span>
            <span>•</span>
            <span>5 – Highest</span>
          </div>

          <div className="divide-y divide-khakiborder border border-khakiborder rounded-md bg-surface">
            {sec.parameters.map((param) => {
              const currentRating = Number(ratings[param.id] || 0);
              const isReq = sec.required && param.required;
              return (
                <div
                  key={param.id}
                  className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div>
                    <p className="text-sm font-semibold text-ink">
                      {param.label}
                      {isReq && <span className="text-crimson ml-1">*</span>}
                    </p>
                    {param.description && (
                      <p className="text-xs text-muted mt-0.5">{param.description}</p>
                    )}
                  </div>

                  {readOnly ? (
                    <div className="inline-flex items-center gap-2 px-3 py-1 rounded bg-sage-bg border border-olive/30 text-sage-text text-sm font-bold">
                      {currentRating >= 1 && currentRating <= 5
                        ? `${currentRating} / 5 (${RATING_LABELS[currentRating]})`
                        : 'Not Rated'}
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      {[1, 2, 3, 4, 5].map((num) => {
                        const selected = currentRating === num;
                        return (
                          <button
                            key={num}
                            type="button"
                            onClick={() => updateRating(sec.id, param.id, num)}
                            title={`${num} - ${RATING_LABELS[num]}`}
                            className={`w-10 h-9 rounded text-sm font-bold border transition-colors ${
                              selected
                                ? 'bg-olive text-white border-olive shadow-sm'
                                : 'bg-subtle text-ink border-khakiborder hover:border-olive'
                            }`}
                          >
                            {num}
                          </button>
                        );
                      })}
                      <span className="ml-2 text-xs text-muted w-20 hidden md:inline-block">
                        {currentRating ? RATING_LABELS[currentRating] : 'Select 1–5'}
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      );
    }

    return null;
  };

  const visibleSections = (schema.sections || []).filter(
    (s) => !activeSectionFilter || s.id === activeSectionFilter
  );

  return (
    <div className="space-y-6">
      {visibleSections.map((sec, idx) => (
        <section key={sec.id} className="card-surface overflow-hidden">
          <div className="px-5 py-3.5 bg-chrome/75 border-b border-khakiborder flex items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center justify-center px-2 py-0.5 rounded text-xs font-bold bg-olive text-white">
                  Section {sec.section_number || idx + 1}
                </span>
                <h3 className="text-base font-bold text-ink">
                  {sec.title}
                  {sec.required && sec.kind === 'LONG_TEXT' && (
                    <span className="text-crimson ml-1">*</span>
                  )}
                </h3>
              </div>
              {sec.description && <p className="text-xs text-muted mt-1">{sec.description}</p>}
            </div>
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted shrink-0">
              {sec.required ? 'Mandatory' : 'Optional'}
            </span>
          </div>
          <div className="p-5">{renderSectionBody(sec)}</div>
        </section>
      ))}
    </div>
  );
};

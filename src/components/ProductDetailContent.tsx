import { FileText } from 'lucide-react';
import {
  groupProductAttributes,
  parseProductAttributeTable,
  splitProductAliases,
  type ProductDocumentLink,
} from '@/lib/product-detail-content';
import { uiSurfaces } from '@/lib/ui-surfaces';
import type { ProductAttributeItem } from '@/types/Product';

const headingClass = `text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] [overflow-wrap:anywhere] ${uiSurfaces.titleText}`;
const valueClass = `whitespace-pre-line text-sm leading-6 tabular-nums [overflow-wrap:anywhere] ${uiSurfaces.text}`;

export function ProductAliases({ aliases }: { aliases?: string | null }) {
  const names = splitProductAliases(aliases);
  if (!names.length) return null;

  return (
    <dl className={`mt-1 flex gap-x-2 text-sm leading-6 tabular-nums ${uiSurfaces.textSecondary}`}>
      <dt className="shrink-0">别名</dt>
      <dd className="min-w-0 [overflow-wrap:anywhere]">{names.join('、')}</dd>
    </dl>
  );
}

function TechnicalValue({ value, unit, label }: { value: string; unit?: string | null; label: string }) {
  const table = parseProductAttributeTable(value);
  if (!table) {
    return <p className={valueClass}>{unit ? `${value} ${unit}` : value}</p>;
  }

  return (
    <div className="min-w-0 space-y-1">
      {unit && <p className={`text-xs [overflow-wrap:anywhere] ${uiSurfaces.textSecondary}`}>单位 {unit}</p>}
      <div className={`hidden max-w-full overflow-x-auto rounded-lg border md:block ${uiSurfaces.border}`}>
        <table aria-label={label} className={`w-full text-left text-[length:var(--type-card-body)] tabular-nums ${uiSurfaces.text}`}>
          <thead className={uiSurfaces.bgLayout}>
            <tr>
              {table.columns.map((column) => (
                <th key={column.key} scope="col" className="px-3 py-2 font-medium [overflow-wrap:anywhere]">{column.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row, index) => (
              <tr key={index} className={`border-t ${uiSurfaces.border}`}>
                {table.columns.map((column, columnIndex) => (
                  <td key={column.key} className="px-3 py-2 align-top whitespace-pre-line [overflow-wrap:anywhere]">{row[columnIndex]}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="space-y-2 md:hidden">
        {table.rows.map((row, index) => (
          <dl key={index} className={`space-y-2 rounded-lg border p-3 text-[length:var(--type-card-body)] tabular-nums ${uiSurfaces.bgContainer} ${uiSurfaces.border}`}>
            {table.columns.map((column, columnIndex) => (
              <div key={column.key}>
                <dt className={`text-[length:var(--type-card-meta)] [overflow-wrap:anywhere] ${uiSurfaces.textSecondary}`}>{column.label}</dt>
                <dd className={`whitespace-pre-line leading-6 [overflow-wrap:anywhere] ${uiSurfaces.text}`}>{row[columnIndex]}</dd>
              </div>
            ))}
          </dl>
        ))}
      </div>
    </div>
  );
}

export function ProductTechnicalAttributes({ attributes }: { attributes?: readonly ProductAttributeItem[] }) {
  const groups = groupProductAttributes(attributes);
  if (!groups.length) return null;

  return (
    <div className={`mt-5 min-w-0 space-y-5 border-t pt-5 ${uiSurfaces.border}`}>
      {groups.map((group) => (
        <section key={group.name} className="space-y-3">
          <h3 className={headingClass}>{group.name}</h3>
          {group.fields.map((field) => {
            const values = field.values.map(({ id, value, unit }) => (
              <TechnicalValue key={id} value={value} unit={unit} label={field.label || group.name} />
            ));
            if (!field.label || field.label === group.name) {
              return <div key={field.label} className="space-y-2">{values}</div>;
            }

            return (
              <dl key={field.label}>
                <dt className={`text-xs font-medium [overflow-wrap:anywhere] ${uiSurfaces.textSecondary}`}>{field.label}</dt>
                <dd className="mt-1 space-y-2">{values}</dd>
              </dl>
            );
          })}
        </section>
      ))}
    </div>
  );
}

export function ProductDocumentLinks({ links }: { links: readonly ProductDocumentLink[] }) {
  return links.map(({ id, href, label }) => (
    <a
      key={id}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={`inline-flex min-h-11 min-w-0 max-w-full items-center gap-1.5 rounded-lg border px-3 py-2 text-xs tabular-nums ${uiSurfaces.border} ${uiSurfaces.bgContainer} ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
    >
      <FileText aria-hidden="true" className="size-3.5 shrink-0" />
      <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
    </a>
  ));
}

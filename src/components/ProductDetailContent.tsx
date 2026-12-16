'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Copy, FileText } from 'lucide-react';
import {
  formatProductAttributeValue,
  groupProductAttributes,
  isFullSpanAttributeField,
  partitionAttributeFields,
  parseProductAttributeTable,
  splitProductAliases,
  type ProductAttributeGroup,
  type ProductDocumentLink,
} from '@/lib/product-detail-content';
import { uiSurfaces } from '@/lib/ui-surfaces';
import type { ProductAttributeItem } from '@/types/Product';

const headingClass = `text-[length:var(--type-card-title)] font-medium leading-[var(--type-leading-card-title)] tracking-[var(--type-tracking-card-title)] [overflow-wrap:anywhere] ${uiSurfaces.titleText}`;
const valueClass = `whitespace-pre-line text-sm leading-6 tabular-nums [overflow-wrap:anywhere] ${uiSurfaces.text}`;

function getTableCellClass(columnKey: string): string {
  switch (columnKey) {
    case 'species':
      return 'px-3 py-2 align-top min-w-[6rem] whitespace-normal break-normal [overflow-wrap:normal]';
    case 'application':
    case 'dilution':
      return 'px-3 py-2 align-top whitespace-nowrap';
    default:
      return 'px-3 py-2 align-top whitespace-pre-line [overflow-wrap:break-word]';
  }
}

export function ProductAliases({ aliases }: { aliases?: string | null }) {
  const names = splitProductAliases(aliases);
  const [expanded, setExpanded] = useState(false);
  const [isTruncated, setIsTruncated] = useState(false);
  const textRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    const el = textRef.current;
    if (!el || expanded) return;

    const measure = () => {
      setIsTruncated(el.scrollHeight > el.clientHeight + 1);
    };
    measure();

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [aliases, expanded]);

  if (!names.length) return null;

  const showToggle = isTruncated || expanded;

  return (
    <dl className={`mt-1 flex items-start gap-x-2 text-sm leading-6 tabular-nums ${uiSurfaces.textSecondary}`}>
      <dt className="shrink-0">别名</dt>
      <dd className="flex min-w-0 flex-1 items-start gap-2">
        <span
          ref={textRef}
          className={`min-w-0 flex-1 [overflow-wrap:anywhere] ${expanded ? '' : 'line-clamp-1 md:line-clamp-none'}`}
        >
          {names.join('、')}
        </span>
        {showToggle && (
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-expanded={expanded}
            className={`inline-flex min-h-11 shrink-0 items-center gap-0.5 text-xs font-medium leading-6 md:hidden ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
          >
            {expanded ? (
              <>
                收起
                <ChevronUp aria-hidden="true" className="size-3.5" />
              </>
            ) : (
              <>
                展开
                <ChevronDown aria-hidden="true" className="size-3.5" />
              </>
            )}
          </button>
        )}
      </dd>
    </dl>
  );
}

function TechnicalValue({
  value,
  unit,
  label,
  textClassName = valueClass,
}: {
  value: string;
  unit?: string | null;
  label: string;
  textClassName?: string;
}) {
  const table = parseProductAttributeTable(value);
  if (!table) {
    return <p className={textClassName}>{formatProductAttributeValue(value, unit)}</p>;
  }

  return (
    <div className="min-w-0 space-y-1">
      {unit && <p className={`text-xs [overflow-wrap:anywhere] ${uiSurfaces.textSecondary}`}>单位 {unit}</p>}
      <div className={`hidden max-w-full overflow-x-auto rounded-lg border md:block ${uiSurfaces.border}`}>
        <table aria-label={label} className={`w-full text-left text-[length:var(--type-card-body)] tabular-nums ${uiSurfaces.text}`}>
          <thead className={uiSurfaces.bgLayout}>
            <tr>
              {table.columns.map((column) => (
                <th key={column.key} scope="col" className="px-3 py-2 font-medium whitespace-nowrap">{column.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row, index) => (
              <tr key={index} className={`border-t ${uiSurfaces.border}`}>
                {table.columns.map((column, columnIndex) => (
                  <td key={column.key} className={getTableCellClass(column.key)}>{row[columnIndex]}</td>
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

export function ProductDocumentLinks({
  links,
  variant = 'inline',
}: {
  links: readonly ProductDocumentLink[];
  variant?: 'inline' | 'sidebar';
}) {
  const layout = variant === 'sidebar'
    ? 'flex w-full border-[var(--brand-color-border-secondary)] bg-[var(--brand-color-bg-subtle)]'
    : `inline-flex ${uiSurfaces.border} ${uiSurfaces.bgContainer}`;
  return links.map(({ id, href, label }) => (
    <a
      key={id}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={`${layout} min-h-11 min-w-0 max-w-full items-center gap-1.5 rounded-lg border px-3 py-2 text-xs tabular-nums ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
    >
      <FileText aria-hidden="true" className="size-3.5 shrink-0" />
      <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
    </a>
  ));
}

export function ProductCatalogNumber({ catalogNumber }: { catalogNumber: string }) {
  const [feedback, setFeedback] = useState<{ message: string }>();

  useEffect(() => {
    if (!feedback) return;
    const timeout = setTimeout(() => setFeedback(undefined), 1500);
    return () => clearTimeout(timeout);
  }, [feedback]);

  const copyCatalogNumber = async () => {
    try {
      await navigator.clipboard.writeText(catalogNumber);
      setFeedback({ message: '已复制 ✓' });
    } catch {
      setFeedback({ message: '复制失败' });
    }
  };

  return (
    <span className="inline-flex min-w-0 flex-wrap items-center gap-x-2">
      <span>货号</span>
      <code className={uiSurfaces.inlineCode}>{catalogNumber}</code>
      <button
        type="button"
        onClick={copyCatalogNumber}
        className={`inline-flex min-h-11 items-center gap-1 rounded px-1 text-xs font-medium md:min-h-7 ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
      >
        <Copy aria-hidden="true" className="size-3 shrink-0" />
        <span aria-live="polite">{feedback?.message ?? '复制货号'}</span>
      </button>
    </span>
  );
}

const sectionClass = `min-w-0 scroll-mt-28 rounded-2xl p-5 ${uiSurfaces.panel}`;
const detailFieldClass = 'min-w-0 rounded-xl border border-[var(--brand-color-border-secondary)] bg-[var(--brand-color-bg-subtle)] px-3 py-2';
const detailValueClass = `whitespace-pre-line text-[13px] leading-6 tabular-nums [overflow-wrap:anywhere] ${uiSurfaces.text}`;
const fieldLabelClass = `text-[11px] font-medium [overflow-wrap:anywhere] ${uiSurfaces.textSecondary}`;

function AttributeValues({
  field,
  groupName,
  textClassName = detailValueClass,
}: {
  field: ProductAttributeGroup['fields'][number];
  groupName: string;
  textClassName?: string;
}) {
  return field.values.map(({ id, value, unit }) => (
    <TechnicalValue key={id} value={value} unit={unit} label={field.label || groupName} textClassName={textClassName} />
  ));
}

export function ProductUsageSection({
  group,
  fallbackGroups = [],
  heading,
  subtitle,
}: {
  group?: ProductAttributeGroup;
  fallbackGroups?: readonly ProductAttributeGroup[];
  heading?: string;
  subtitle?: string | null;
}) {
  if (!group && !fallbackGroups.length) return null;
  const { tableFields, textFields } = partitionAttributeFields(group?.fields ?? []);
  const groups = group ? [{ name: group.name, fields: textFields }] : fallbackGroups;
  const sectionHeading = heading || group?.name || '应用与推荐稀释比例';
  const sectionSubtitle = subtitle === null
    ? undefined
    : subtitle !== undefined
      ? (group ? subtitle : undefined)
      : (group ? '先看适用实验与工作浓度' : undefined);

  return (
    <section id="sec-usage" aria-labelledby="product-usage-heading" className={sectionClass}>
      <h2 id="product-usage-heading" className={headingClass}>{sectionHeading}</h2>
      {sectionSubtitle && <p className={`mt-1 text-xs ${uiSurfaces.textSecondary}`}>{sectionSubtitle}</p>}
      <div className="mt-3 space-y-2">
        {tableFields.map((field) => (
          <div key={field.label} className="space-y-1">
            {tableFields.length > 1 && field.label && <h3 className={fieldLabelClass}>{field.label}</h3>}
            <AttributeValues field={field} groupName={group?.name ?? sectionHeading} />
          </div>
        ))}
        {groups.map(({ name, fields }) => (
          fields.length > 0 && (
            <div key={name || 'usage-group'} className="space-y-2">
              {!group && name && <h3 className={headingClass}>{name}</h3>}
              {fields.map((field) => (
                <div key={field.label || field.values[0]?.id} className={detailFieldClass}>
                  {field.label && <p className={fieldLabelClass}>{field.label}</p>}
                  <div className="space-y-1"><AttributeValues field={field} groupName={name || sectionHeading} /></div>
                </div>
              ))}
            </div>
          )
        ))}
      </div>
    </section>
  );
}

export function ProductSpecsSection({ group, id }: { group: ProductAttributeGroup; id?: string }) {
  const headingId = useId();
  return (
    <section id={id} aria-labelledby={headingId} className={sectionClass}>
      <h2 id={headingId} className={headingClass}>{group.name}</h2>
      <dl className="mt-3 grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-2 tabular-nums">
        {group.fields.map((field) => (
          <div key={field.label} className={`${detailFieldClass} ${isFullSpanAttributeField(field) ? 'sm:col-span-2' : ''}`}>
            <dt className={field.label ? fieldLabelClass : 'sr-only'}>{field.label || group.name}</dt>
            <dd className="space-y-1"><AttributeValues field={field} groupName={group.name} /></dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

const BACKGROUND_LINE_HEIGHT = 24;
const BACKGROUND_COLLAPSE_HEIGHT = 20 * BACKGROUND_LINE_HEIGHT;

export function ProductBackgroundSection({ group }: { group: ProductAttributeGroup }) {
  const contentId = useId();
  const contentRef = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    const content = contentRef.current;
    if (!content) return;

    const measure = () => setHeight(content.scrollHeight);
    measure();

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(content);
    return () => observer.disconnect();
  }, [group]);

  const canCollapse = height > BACKGROUND_COLLAPSE_HEIGHT + 2;
  const collapsed = canCollapse && !expanded;

  return (
    <section id="sec-background" aria-labelledby="product-background-heading" className={sectionClass}>
      <h2 id="product-background-heading" className={headingClass}>{group.name}</h2>
      <div id={contentId} className={`relative mt-3 ${collapsed ? 'max-h-[480px] overflow-hidden' : ''}`}>
        <div ref={contentRef} className={`space-y-3 text-[13px] leading-6 ${uiSurfaces.textSecondary}`}>
          {group.fields.map((field) => (
            <div key={field.label}>
              {field.label && <h3 className={fieldLabelClass}>{field.label}</h3>}
              <AttributeValues field={field} groupName={group.name} textClassName="whitespace-pre-line [overflow-wrap:anywhere]" />
            </div>
          ))}
        </div>
        {collapsed && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-b from-transparent to-[var(--brand-color-bg-container)]"
          />
        )}
      </div>
      {canCollapse && (
        <button
          type="button"
          aria-controls={contentId}
          aria-expanded={expanded}
          onClick={() => setExpanded((previous) => !previous)}
          className={`mt-2 inline-flex min-h-11 items-center gap-1 rounded-lg border border-[var(--brand-color-border-secondary)] bg-[var(--brand-color-bg-subtle)] px-3 text-xs font-medium ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover} ${uiSurfaces.focusRing}`}
        >
          {expanded ? '收起背景说明' : `展开完整背景说明（约 ${Math.ceil(height / BACKGROUND_LINE_HEIGHT)} 行）`}
          {expanded ? <ChevronUp aria-hidden="true" className="size-3.5" /> : <ChevronDown aria-hidden="true" className="size-3.5" />}
        </button>
      )}
    </section>
  );
}

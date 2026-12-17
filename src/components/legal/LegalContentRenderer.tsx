import Link from 'next/link';
import type { LegalDocumentContent, LegalTextRun } from '@/data/legal-content';
import { uiSurfaces } from '@/lib/ui-surfaces';

function renderRuns(runs: LegalTextRun[]) {
  return runs.map((run, idx) => {
    if (typeof run === 'string') {
      return <span key={idx}>{run}</span>;
    }
    const textClass = run.important
      ? 'text-[var(--brand-color-error-text)] font-medium'
      : run.bold
        ? 'font-medium'
        : undefined;

    if (run.href) {
      if (run.external) {
        return (
          <a
            key={idx}
            href={run.href}
            target={run.href.startsWith('http') ? '_blank' : undefined}
            rel={run.href.startsWith('http') ? 'noopener noreferrer' : undefined}
            className={`underline ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover}`}
          >
            {run.text}
          </a>
        );
      }
      return (
        <Link
          key={idx}
          href={run.href}
          className={`underline ${uiSurfaces.textInteractive} ${uiSurfaces.textInteractiveHover}`}
        >
          {run.text}
        </Link>
      );
    }

    if (run.bold) {
      return (
        <strong key={idx} className={textClass}>
          {run.text}
        </strong>
      );
    }

    return (
      <span key={idx} className={textClass}>
        {run.text}
      </span>
    );
  });
}

export default function LegalContentRenderer({
  content,
}: {
  content: LegalDocumentContent;
}) {
  return (
    <div className="space-y-6">
      {content.sections.map((section, sectionIdx) => (
        <section key={section.id ?? sectionIdx} id={section.id}>
          <h2 className={`text-base sm:text-lg font-medium mb-3 ${uiSurfaces.titleText}`}>
            {section.heading}
          </h2>
          <div className="space-y-3">
            {section.blocks.map((block, blockIdx) => {
              if (block.type === 'paragraph') {
                return (
                  <p
                    key={blockIdx}
                    className={`text-sm leading-relaxed ${
                      block.important
                        ? 'text-[var(--brand-color-error-text)] font-medium border-l-2 border-[var(--brand-color-error)] pl-3'
                        : uiSurfaces.textSecondary
                    }`}
                  >
                    {renderRuns(block.runs)}
                  </p>
                );
              }
              if (block.type === 'list') {
                return (
                  <ul key={blockIdx} className={`list-disc pl-5 text-sm space-y-1.5 ${block.spaced ? 'mb-1' : ''}`}>
                    {block.items.map((item, itemIdx) => (
                      <li
                        key={itemIdx}
                        className={
                          item.important
                            ? 'text-[var(--brand-color-error-text)] font-medium leading-relaxed'
                            : `${uiSurfaces.textSecondary} leading-relaxed`
                        }
                      >
                        {renderRuns(item.runs)}
                      </li>
                    ))}
                  </ul>
                );
              }
              if (block.type === 'cards') {
                return (
                  <div key={blockIdx} className="space-y-2">
                    {block.cards.map((card, cardIdx) => (
                      <div
                        key={cardIdx}
                        className="rounded-[var(--brand-border-radius)] border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] p-4"
                      >
                        <p className={`text-sm font-medium mb-1 ${uiSurfaces.titleText}`}>{card.title}</p>
                        <p className={`text-xs leading-relaxed ${uiSurfaces.mutedText}`}>{card.description}</p>
                      </div>
                    ))}
                  </div>
                );
              }
              if (block.type === 'table') {
                return (
                  <div
                    key={blockIdx}
                    className="overflow-x-auto rounded-[var(--brand-border-radius)] border border-[var(--brand-color-border)]"
                  >
                    <table className="w-full border-collapse text-left text-sm">
                      <thead>
                        <tr className="border-b border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)]">
                          {block.headers.map((header, headerIdx) => (
                            <th key={headerIdx} className={`px-3 py-2 font-medium ${uiSurfaces.titleText}`}>
                              {header}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--brand-color-border)]">
                        {block.rows.map((row, rowIdx) => (
                          <tr key={rowIdx}>
                            {row.map((cell, cellIdx) => (
                              <td
                                key={cellIdx}
                                className={`px-3 py-2 align-top leading-relaxed ${uiSurfaces.textSecondary}`}
                              >
                                {cell}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                );
              }
              return (
                <div
                  key={blockIdx}
                  className="rounded-[var(--brand-border-radius)] border border-[var(--brand-color-border)] bg-[var(--brand-color-bg-subtle)] p-4 space-y-2 text-sm"
                >
                  {block.rows.map((row, rowIdx) => (
                    <p key={rowIdx} className={uiSurfaces.textSecondary}>
                      <strong className={`font-medium ${uiSurfaces.titleText}`}>{row.label}</strong>
                      {row.value}
                    </p>
                  ))}
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

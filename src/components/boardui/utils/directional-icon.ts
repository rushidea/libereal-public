/* BoardUI source · MIT · Copyright (c) 2026 Mertcan Dundar Esmergul.
 * Upstream c87984b6bb7cb691a1cd560e9ae2a75a7ffb6c89 / utils/directional-icon.ts
 * Import paths localized; original component behavior and styling retained.
 * Full license: /licenses/BoardUI-MIT.txt. */
import {
  RiArrowLeftLine,
  RiArrowLeftSLine,
  RiArrowRightLine,
  RiArrowRightSLine,
  RiSidebarFoldLine,
  RiSidebarUnfoldLine,
} from "@remixicon/react";

/** Navigation glyphs mirror; logos, media controls and trend arrows do not. */
const directionalIcons: ReadonlySet<unknown> = new Set([
  RiArrowLeftLine, RiArrowLeftSLine, RiArrowRightLine, RiArrowRightSLine,
  RiSidebarFoldLine, RiSidebarUnfoldLine,
]);

export function directionalIconClass(icon: unknown): string | undefined {
  return directionalIcons.has(icon) ? "rtl:rotate-180" : undefined;
}

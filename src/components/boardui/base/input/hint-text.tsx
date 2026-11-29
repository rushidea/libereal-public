/* BoardUI source · MIT · Copyright (c) 2026 Mertcan Dundar Esmergul.
 * Upstream c87984b6bb7cb691a1cd560e9ae2a75a7ffb6c89 / components/base/input/hint-text.tsx
 * Import paths localized; original component behavior and styling retained.
 * Full license: /licenses/BoardUI-MIT.txt. */
"use client";

import type { ReactNode, Ref } from "react";
import type { TextProps as AriaTextProps } from "react-aria-components";
import { Text as AriaText } from "react-aria-components";
import { cx } from "@/components/boardui/utils/cx";

/**
 * Caption text rendered below a field. Wraps `react-aria-components`' Text
 * so the parent `TextField` automatically wires `aria-describedby` (when
 * `slot="description"`) or `aria-errormessage` (when `slot="errorMessage"`).
 *
 * Visuals come from Figma:
 *   - Inter Medium 12/16, letter-spacing 0.15px
 *   - color text/secondary (default) or text/error-primary (invalid)
 *   - 1px top padding to align with the field's bottom edge
 */

export interface HintTextProps extends AriaTextProps {
  children: ReactNode;
  isInvalid?: boolean;
  ref?: Ref<HTMLElement>;
}

/** HintText's classes. Input's `errorMessage` reuses the invalid look. */
export function hintTextClassName(isInvalid: boolean, className?: string) {
  return cx(
    "pt-px text-caption-1-medium text-text-secondary",
    isInvalid && "text-text-error-primary",
    className,
  );
}

export function HintText({
  isInvalid = false,
  className,
  ...props
}: HintTextProps) {
  return (
    <AriaText
      slot={isInvalid ? "errorMessage" : "description"}
      {...props}
      className={hintTextClassName(isInvalid, className)}
    />
  );
}

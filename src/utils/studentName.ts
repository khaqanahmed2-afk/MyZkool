import type React from "react";

/**
 * Formats a student's full legal name by combining first, middle, and last name parts.
 * Omits empty/whitespace-only parts so no extra spaces are produced.
 */
export function formatStudentFullName(
  firstName?: string | null,
  middleName?: string | null,
  lastName?: string | null,
  fallback = ""
): string {
  const fullName = [firstName, middleName, lastName]
    .map((part) => (part ?? "").trim())
    .filter(Boolean)
    .join(" ");
  return fullName || fallback;
}

/**
 * Capitalizes the first letter of each word in a person's name while preserving
 * all spaces (including trailing/multiple spaces) and existing uppercase characters.
 */
export function capitalizePersonName(value: string): string {
  if (!value) return "";
  return value.replace(/(^|\s)([a-z])/g, (_, sep: string, ch: string) => sep + ch.toUpperCase());
}

/**
 * React input change handler that applies `capitalizePersonName` without
 * interrupting typing or jumping the caret when editing in the middle of a field.
 */
export function handleCapitalizedNameChange(
  e: React.ChangeEvent<HTMLInputElement>,
  applyValue: (formatted: string) => void
): void {
  const input = e.target;
  const selStart = input.selectionStart;
  const selEnd = input.selectionEnd;
  const formatted = capitalizePersonName(input.value);

  applyValue(formatted);

  if (formatted !== input.value && selStart !== null && selEnd !== null) {
    requestAnimationFrame(() => {
      try {
        input.setSelectionRange(selStart, selEnd);
      } catch {
        // Ignore if input is no longer focused/mounted
      }
    });
  }
}

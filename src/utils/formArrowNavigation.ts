/**
 * 2D Spatial & Logical Arrow-Key Form Navigation
 *
 * Enables ArrowUp, ArrowDown, ArrowLeft, and ArrowRight navigation across
 * horizontally and vertically arranged form controls while preserving native
 * text cursor movement, dropdowns, date pickers, and radio groups.
 */

import type React from "react";

export type ArrowDirection = "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight";

export interface FocusableRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

const FOCUSABLE_SELECTOR = [
  'input:not([type="hidden"]):not([disabled])',
  "select:not([disabled])",
  "textarea:not([disabled])",
  'button:not([disabled]):not([data-skip-arrow-nav="true"])',
].join(", ");

const ROW_TOLERANCE_PX = 18;

/**
 * Determines whether an element is currently visible and keyboard-focusable.
 */
function isVisibleFocusable(el: HTMLElement): boolean {
  if (el.tabIndex < 0) return false;
  if (el.getAttribute("aria-hidden") === "true") return false;
  const style = window.getComputedStyle(el);
  if (style.display === "none" || style.visibility === "hidden") return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

/**
 * Checks if the target element should handle the arrow key natively instead of
 * moving focus to another form field.
 */
export function shouldPreserveNativeArrowBehavior(
  target: HTMLElement,
  key: ArrowDirection
): boolean {
  const tag = target.tagName.toLowerCase();

  if (tag === "select") {
    // Preserve native option navigation for Up/Down on dropdowns
    return key === "ArrowUp" || key === "ArrowDown";
  }

  if (tag === "textarea") {
    const ta = target as HTMLTextAreaElement;
    const val = ta.value || "";
    const start = ta.selectionStart ?? 0;
    const end = ta.selectionEnd ?? 0;
    if (start !== end) return true;
    if (key === "ArrowLeft") return start > 0;
    if (key === "ArrowRight") return start < val.length;
    if (key === "ArrowUp") return val.slice(0, start).includes("\n");
    if (key === "ArrowDown") return val.slice(start).includes("\n");
    return false;
  }

  if (tag === "input") {
    const input = target as HTMLInputElement;
    const type = (input.type || "text").toLowerCase();

    // Native date/time/range/radio controls rely on arrow keys for internal segments
    if (
      type === "date" ||
      type === "datetime-local" ||
      type === "month" ||
      type === "week" ||
      type === "time" ||
      type === "range" ||
      type === "radio"
    ) {
      return true;
    }

    if (type === "number") {
      if (key === "ArrowUp" || key === "ArrowDown") return true;
    }

    if (
      type === "text" ||
      type === "email" ||
      type === "tel" ||
      type === "search" ||
      type === "url" ||
      type === "password" ||
      type === "number"
    ) {
      try {
        const val = input.value || "";
        const start = input.selectionStart;
        const end = input.selectionEnd;
        if (start !== null && end !== null) {
          if (start !== end) return true;
          if (key === "ArrowLeft" && start > 0) return true;
          if (key === "ArrowRight" && start < val.length) return true;
        }
      } catch {
        // Some input types do not support selectionStart; ignore safely
      }
    }
  }

  return false;
}

/**
 * Pure spatial index finder so 2D arrow navigation can be unit-tested deterministically.
 */
export function findNextIndexByRects(
  rects: FocusableRect[],
  currentIndex: number,
  direction: ArrowDirection
): number {
  if (currentIndex < 0 || currentIndex >= rects.length || rects.length <= 1) {
    return -1;
  }

  const current = rects[currentIndex];
  const curCenterX = current.left + current.width / 2;
  const curCenterY = current.top + current.height / 2;

  const withCenters = rects.map((r, idx) => ({
    idx,
    cx: r.left + r.width / 2,
    cy: r.top + r.height / 2,
  }));

  if (direction === "ArrowRight") {
    const sameRowRight = withCenters
      .filter(
        (item) =>
          item.idx !== currentIndex &&
          Math.abs(item.cy - curCenterY) <= ROW_TOLERANCE_PX &&
          item.cx > curCenterX + 4
      )
      .sort((a, b) => a.cx - b.cx);

    if (sameRowRight.length > 0) return sameRowRight[0].idx;
    return currentIndex + 1 < rects.length ? currentIndex + 1 : -1;
  }

  if (direction === "ArrowLeft") {
    const sameRowLeft = withCenters
      .filter(
        (item) =>
          item.idx !== currentIndex &&
          Math.abs(item.cy - curCenterY) <= ROW_TOLERANCE_PX &&
          item.cx < curCenterX - 4
      )
      .sort((a, b) => b.cx - a.cx);

    if (sameRowLeft.length > 0) return sameRowLeft[0].idx;
    return currentIndex - 1 >= 0 ? currentIndex - 1 : -1;
  }

  if (direction === "ArrowDown") {
    const below = withCenters.filter(
      (item) => item.idx !== currentIndex && item.cy > curCenterY + ROW_TOLERANCE_PX
    );
    if (below.length === 0) {
      return currentIndex + 1 < rects.length ? currentIndex + 1 : -1;
    }
    const minY = Math.min(...below.map((b) => b.cy));
    const nearestRow = below.filter((b) => Math.abs(b.cy - minY) <= ROW_TOLERANCE_PX);
    nearestRow.sort((a, b) => Math.abs(a.cx - curCenterX) - Math.abs(b.cx - curCenterX));
    return nearestRow[0].idx;
  }

  if (direction === "ArrowUp") {
    const above = withCenters.filter(
      (item) => item.idx !== currentIndex && item.cy < curCenterY - ROW_TOLERANCE_PX
    );
    if (above.length === 0) {
      return currentIndex - 1 >= 0 ? currentIndex - 1 : -1;
    }
    const maxY = Math.max(...above.map((a) => a.cy));
    const nearestRow = above.filter((a) => Math.abs(a.cy - maxY) <= ROW_TOLERANCE_PX);
    nearestRow.sort((a, b) => Math.abs(a.cx - curCenterX) - Math.abs(b.cx - curCenterX));
    return nearestRow[0].idx;
  }

  return -1;
}

/**
 * React `onKeyDown` handler for a form container to support 2D arrow-key navigation.
 */
export function handleFormArrowKeyDown(
  e: React.KeyboardEvent<HTMLElement>,
  container: HTMLElement | null
): void {
  if (
    e.defaultPrevented ||
    e.altKey ||
    e.ctrlKey ||
    e.metaKey ||
    !container
  ) {
    return;
  }

  const key = e.key as ArrowDirection;
  if (
    key !== "ArrowUp" &&
    key !== "ArrowDown" &&
    key !== "ArrowLeft" &&
    key !== "ArrowRight"
  ) {
    return;
  }

  const target = e.target as HTMLElement | null;
  if (!target || !container.contains(target)) return;

  if (shouldPreserveNativeArrowBehavior(target, key)) {
    return;
  }

  const candidates = Array.from(
    container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
  ).filter(isVisibleFocusable);

  const currentIndex = candidates.indexOf(target);
  if (currentIndex === -1) return;

  const rects: FocusableRect[] = candidates.map((el) => {
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, width: r.width, height: r.height };
  });

  const nextIndex = findNextIndexByRects(rects, currentIndex, key);
  if (nextIndex === -1 || nextIndex === currentIndex) return;

  e.preventDefault();
  const nextEl = candidates[nextIndex];
  nextEl.focus({ preventScroll: true });
  nextEl.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "nearest" });
}

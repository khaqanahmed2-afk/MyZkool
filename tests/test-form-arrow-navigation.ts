import assert from "node:assert/strict";
import {
  findNextIndexByRects,
  shouldPreserveNativeArrowBehavior,
  type FocusableRect,
} from "../src/utils/formArrowNavigation";

// Simulated 2-row x 3-column grid (e.g. First, Middle, Last Name on Row 1; DOB, Gender, Category on Row 2)
const gridRects: FocusableRect[] = [
  // Row 1 (y = 100)
  { left: 0, top: 100, width: 200, height: 40 },   // 0: First Name
  { left: 220, top: 100, width: 200, height: 40 }, // 1: Middle Name
  { left: 440, top: 100, width: 200, height: 40 }, // 2: Last Name
  // Row 2 (y = 180)
  { left: 0, top: 180, width: 200, height: 40 },   // 3: DOB
  { left: 220, top: 180, width: 200, height: 40 }, // 4: Gender
  { left: 440, top: 180, width: 200, height: 40 }, // 5: Category
];

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

console.log("Running Form Arrow Navigation tests...");

test("ArrowRight moves horizontally across First -> Middle -> Last Name", () => {
  assert.equal(findNextIndexByRects(gridRects, 0, "ArrowRight"), 1);
  assert.equal(findNextIndexByRects(gridRects, 1, "ArrowRight"), 2);
  // Wraps to next row's first element in DOM order at end of row
  assert.equal(findNextIndexByRects(gridRects, 2, "ArrowRight"), 3);
});

test("ArrowLeft moves horizontally across Last -> Middle -> First Name", () => {
  assert.equal(findNextIndexByRects(gridRects, 2, "ArrowLeft"), 1);
  assert.equal(findNextIndexByRects(gridRects, 1, "ArrowLeft"), 0);
  assert.equal(findNextIndexByRects(gridRects, 0, "ArrowLeft"), -1);
});

test("ArrowDown moves vertically to the aligned field below (Middle Name -> Gender)", () => {
  assert.equal(findNextIndexByRects(gridRects, 0, "ArrowDown"), 3);
  assert.equal(findNextIndexByRects(gridRects, 1, "ArrowDown"), 4);
  assert.equal(findNextIndexByRects(gridRects, 2, "ArrowDown"), 5);
});

test("ArrowUp moves vertically to the aligned field above (Gender -> Middle Name)", () => {
  assert.equal(findNextIndexByRects(gridRects, 3, "ArrowUp"), 0);
  assert.equal(findNextIndexByRects(gridRects, 4, "ArrowUp"), 1);
  assert.equal(findNextIndexByRects(gridRects, 5, "ArrowUp"), 2);
});

test("preserves native cursor editing inside text inputs unless at boundary", () => {
  const midCursorInput = {
    tagName: "INPUT",
    type: "text",
    value: "Rakesh",
    selectionStart: 3,
    selectionEnd: 3,
  } as unknown as HTMLElement;
  assert.equal(shouldPreserveNativeArrowBehavior(midCursorInput, "ArrowLeft"), true);
  assert.equal(shouldPreserveNativeArrowBehavior(midCursorInput, "ArrowRight"), true);
  assert.equal(shouldPreserveNativeArrowBehavior(midCursorInput, "ArrowUp"), false);
  assert.equal(shouldPreserveNativeArrowBehavior(midCursorInput, "ArrowDown"), false);

  const startCursorInput = {
    tagName: "INPUT",
    type: "text",
    value: "Rakesh",
    selectionStart: 0,
    selectionEnd: 0,
  } as unknown as HTMLElement;
  assert.equal(shouldPreserveNativeArrowBehavior(startCursorInput, "ArrowLeft"), false);
  assert.equal(shouldPreserveNativeArrowBehavior(startCursorInput, "ArrowRight"), true);

  const endCursorInput = {
    tagName: "INPUT",
    type: "text",
    value: "Rakesh",
    selectionStart: 6,
    selectionEnd: 6,
  } as unknown as HTMLElement;
  assert.equal(shouldPreserveNativeArrowBehavior(endCursorInput, "ArrowRight"), false);
  assert.equal(shouldPreserveNativeArrowBehavior(endCursorInput, "ArrowLeft"), true);
});

test("preserves native Up/Down on select dropdowns and all arrows on date/radio", () => {
  const selectEl = { tagName: "SELECT" } as unknown as HTMLElement;
  assert.equal(shouldPreserveNativeArrowBehavior(selectEl, "ArrowDown"), true);
  assert.equal(shouldPreserveNativeArrowBehavior(selectEl, "ArrowUp"), true);
  assert.equal(shouldPreserveNativeArrowBehavior(selectEl, "ArrowRight"), false);

  const dateEl = { tagName: "INPUT", type: "date" } as unknown as HTMLElement;
  assert.equal(shouldPreserveNativeArrowBehavior(dateEl, "ArrowLeft"), true);
  assert.equal(shouldPreserveNativeArrowBehavior(dateEl, "ArrowDown"), true);

  const radioEl = { tagName: "INPUT", type: "radio" } as unknown as HTMLElement;
  assert.equal(shouldPreserveNativeArrowBehavior(radioEl, "ArrowRight"), true);
});

console.log(`Passed ${passed} Form Arrow Navigation tests.`);

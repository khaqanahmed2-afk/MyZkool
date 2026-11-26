import assert from "node:assert/strict";
import { formatStudentFullName, capitalizePersonName } from "../src/utils/studentName";

assert.equal(formatStudentFullName("Rakesh", "Kumar", "Singh"), "Rakesh Kumar Singh");
assert.equal(formatStudentFullName("Rakesh", "", "Singh"), "Rakesh Singh");
assert.equal(formatStudentFullName("Rakesh", undefined, "Singh"), "Rakesh Singh");
assert.equal(formatStudentFullName("  Rakesh ", " Kumar ", " Singh "), "Rakesh Kumar Singh");
assert.equal(formatStudentFullName("", "", "", "New Student"), "New Student");

assert.equal(capitalizePersonName("rakesh kumar singh"), "Rakesh Kumar Singh");
assert.equal(capitalizePersonName("rakesh "), "Rakesh ");
assert.equal(capitalizePersonName("rakesh  kumar"), "Rakesh  Kumar");
assert.equal(capitalizePersonName("dr. a.k. sharma"), "Dr. A.k. Sharma");
assert.equal(capitalizePersonName(""), "");

console.log("Passed all 10 student full-name & capitalization tests.");

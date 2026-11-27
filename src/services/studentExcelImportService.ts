import ExcelJS from "exceljs";

export interface SchoolClassOption {
  name: string;
  sections?: { name: string }[];
}

interface ColumnSpec {
  header: string;
  required: boolean;
  width: number;
  guide: string;
  isText?: boolean;
}

const TEMPLATE_COLUMNS: ColumnSpec[] = [
  { header: "First Name", required: true, width: 18, guide: "Legal first name (Required)" },
  { header: "Middle Name", required: false, width: 16, guide: "Middle name (Optional)" },
  { header: "Last Name", required: true, width: 18, guide: "Legal last name (Required)" },
  { header: "Date of Birth", required: true, width: 16, guide: "YYYY-MM-DD or DD/MM/YYYY (Required)" },
  { header: "Gender", required: true, width: 14, guide: "Select: male / female / other (Required)" },
  { header: "Class", required: true, width: 16, guide: "Select exact class name from dropdown (Required)" },
  { header: "Section", required: false, width: 16, guide: "Section name e.g. A, B (Optional)" },
  { header: "Roll No", required: false, width: 12, guide: "Roll number in class (Optional)", isText: true },
  { header: "Admission No", required: false, width: 16, guide: "Leave blank to auto-generate (Optional)", isText: true },
  { header: "SR No", required: false, width: 14, guide: "Scholar Register number (Optional)", isText: true },
  { header: "Admission Date", required: false, width: 16, guide: "YYYY-MM-DD. Defaults to today if blank" },
  { header: "Parent Name", required: true, width: 22, guide: "Parent or guardian full name (Required)" },
  { header: "Parent Phone", required: true, width: 16, guide: "10-digit Indian mobile, no spaces (Required)", isText: true },
  { header: "Parent Relation", required: false, width: 16, guide: "Select: father / mother / guardian" },
  { header: "Category", required: false, width: 14, guide: "Select: general / obc / sc / st / ews" },
  { header: "Address Line 1", required: false, width: 26, guide: "Street address (Optional)" },
  { header: "City", required: false, width: 16, guide: "City / Town (Optional)" },
  { header: "State", required: false, width: 18, guide: "State name (Optional)" },
  { header: "Pincode", required: false, width: 12, guide: "6-digit pincode (Optional)", isText: true },
  { header: "Is RTE", required: false, width: 12, guide: "Select: yes / no (Optional)" },
];

const BLANK_ENTRY_ROWS = 1000;

/**
 * Generates a styled 3-sheet Excel (.xlsx) workbook for Student Bulk Import:
 * 1. Instructions (how-to steps, field guide, and sample entries)
 * 2. Student Data (exact 20 columns, 1,000 blank entry rows, dynamic dropdown validations)
 * 3. Lists (dynamic school classes & sections + standard enum options)
 */
export async function generateExcelImportTemplate(
  classes: SchoolClassOption[]
): Promise<{ buffer: ArrayBuffer; filename: string }> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "MyZkool";
  workbook.created = new Date();

  const classNames =
    classes.length > 0
      ? classes.map((c) => c.name)
      : ["Nursery", "LKG", "UKG", "Class 1", "Class 2", "Class 3"];

  const sectionSet = new Set<string>();
  classes.forEach((c) => {
    (c.sections || []).forEach((s) => {
      if (s.name?.trim()) sectionSet.add(s.name.trim());
    });
  });
  const sectionNames = sectionSet.size > 0 ? Array.from(sectionSet) : ["A", "B"];

  // -------------------------------------------------------------------------
  // Sheet 1: Instructions
  // -------------------------------------------------------------------------
  const instructionsSheet = workbook.addWorksheet("Instructions", {
    views: [{ showGridLines: true }],
  });
  instructionsSheet.columns = [
    { width: 24 },
    { width: 22 },
    { width: 72 },
  ];

  const titleRow = instructionsSheet.addRow(["MyZkool – Student Bulk Import Template"]);
  titleRow.font = { size: 15, bold: true, color: { argb: "FF1E3A8A" } };
  const subRow = instructionsSheet.addRow([
    "Fill the 'Student Data' sheet, then upload it to MyZkool (Students → Bulk Import). Version 2.0",
  ]);
  subRow.font = { size: 10, italic: true, color: { argb: "FF475569" } };
  instructionsSheet.addRow([]);

  const howToHeader = instructionsSheet.addRow(["HOW TO USE"]);
  howToHeader.font = { size: 11, bold: true, color: { argb: "FF0F172A" } };

  const steps = [
    ["Step 1", "Go to the 'Student Data' sheet. Enter one student per row, starting from row 2."],
    ["Step 2", "Do NOT rename, delete, or reorder the column headers in row 1."],
    ["Step 3", "Dark-red headers are REQUIRED fields. Navy headers are optional."],
    ["Step 4", "Use the dropdowns for Gender, Class, Section, Parent Relation, Category, and Is RTE."],
    ["Step 5", "Hover over any header in 'Student Data' to see its format guidance."],
    ["Step 6", "Save the file (.xlsx) and upload it. Rows with errors will be reported before import."],
  ];
  steps.forEach(([s, desc]) => {
    const r = instructionsSheet.addRow([s, desc]);
    r.getCell(1).font = { bold: true, color: { argb: "FF1E40AF" } };
  });

  instructionsSheet.addRow([]);
  const guideTitle = instructionsSheet.addRow(["FIELD GUIDE"]);
  guideTitle.font = { size: 11, bold: true, color: { argb: "FF0F172A" } };

  const guideHeader = instructionsSheet.addRow(["Column", "Required?", "Format / Rules"]);
  guideHeader.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E3A8A" } };
  });

  TEMPLATE_COLUMNS.forEach((col) => {
    const r = instructionsSheet.addRow([
      col.header,
      col.required ? "Required" : "Optional",
      col.guide,
    ]);
    r.getCell(1).font = { bold: true };
    r.getCell(2).font = {
      bold: col.required,
      color: { argb: col.required ? "FF991B1B" : "FF475569" },
    };
  });

  instructionsSheet.addRow([]);
  const exampleHeader = instructionsSheet.addRow([
    "EXAMPLE ENTRIES (do not copy into the Student Data sheet unchanged)",
  ]);
  exampleHeader.font = { size: 11, bold: true, color: { argb: "FF0F172A" } };

  const sampleClass1 = classNames[0] || "Class 1";
  const sampleSec1 = classes[0]?.sections?.[0]?.name || sectionNames[0] || "A";
  const sampleClass2 = classNames[1] || sampleClass1;
  const sampleSec2 = classes[1]?.sections?.[0]?.name || sampleSec1;

  instructionsSheet.addRow([
    "Student 1",
    `Aarav Sharma | DOB 2019-05-12 | male | ${sampleClass1}-${sampleSec1} | Roll 1 | Parent: Ramesh Sharma (father) 9876543210 | general | Lucknow, UP 226010 | RTE: no`,
  ]);
  instructionsSheet.addRow([
    "Student 2",
    `Priya Verma | DOB 2020-08-22 | female | ${sampleClass2}-${sampleSec2} | Roll 2 | Parent: Sunita Verma (mother) 9123456789 | obc | Kanpur, UP 208001 | RTE: no`,
  ]);

  // -------------------------------------------------------------------------
  // Sheet 2: Student Data
  // -------------------------------------------------------------------------
  const dataSheet = workbook.addWorksheet("Student Data", {
    views: [{ state: "frozen", ySplit: 1 }],
  });

  dataSheet.columns = TEMPLATE_COLUMNS.map((c) => ({
    header: c.header,
    key: c.header,
    width: c.width,
  }));

  const headerRow = dataSheet.getRow(1);
  headerRow.height = 26;
  TEMPLATE_COLUMNS.forEach((col, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: col.required ? "FF991B1B" : "FF1E3A8A" },
    };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    cell.note = col.guide;
  });

  // Pre-format 1,000 blank entry rows & apply text formatting where needed
  for (let r = 2; r <= BLANK_ENTRY_ROWS + 1; r++) {
    const row = dataSheet.getRow(r);
    TEMPLATE_COLUMNS.forEach((col, idx) => {
      if (col.isText) {
        row.getCell(idx + 1).numFmt = "@";
      }
    });
  }

  // -------------------------------------------------------------------------
  // Sheet 3: Lists (for dynamic dropdown validations)
  // -------------------------------------------------------------------------
  const listsSheet = workbook.addWorksheet("Lists");
  listsSheet.columns = [
    { width: 20 }, // A: Class
    { width: 14 }, // B: Gender
    { width: 18 }, // C: Parent Relation
    { width: 14 }, // D: Category
    { width: 12 }, // E: Is RTE
    { width: 16 }, // F: Section
    { width: 4 },  // G: spacer
    { width: 20 }, // H: Configured Class
    { width: 32 }, // I: Valid Sections
  ];

  const listsHeader = listsSheet.addRow([
    "Class",
    "Gender",
    "Parent Relation",
    "Category",
    "Is RTE",
    "Section",
    "",
    "Configured Class",
    "Valid Sections",
  ]);
  listsHeader.font = { bold: true };

  const genders = ["male", "female", "other"];
  const relations = ["father", "mother", "guardian"];
  const categories = ["general", "obc", "sc", "st", "ews"];
  const rteOpts = ["yes", "no"];

  const maxListRows = Math.max(
    classNames.length,
    genders.length,
    relations.length,
    categories.length,
    rteOpts.length,
    sectionNames.length,
    classes.length
  );

  for (let i = 0; i < maxListRows; i++) {
    const cls = classes[i];
    const clsSections =
      cls?.sections && cls.sections.length > 0
        ? cls.sections.map((s) => s.name).join(" / ")
        : "";
    listsSheet.addRow([
      classNames[i] || "",
      genders[i] || "",
      relations[i] || "",
      categories[i] || "",
      rteOpts[i] || "",
      sectionNames[i] || "",
      "",
      cls ? cls.name : "",
      clsSections,
    ]);
  }

  // Apply Excel Data Validation dropdowns to Student Data rows 2..1001
  const classEndRow = classNames.length + 1;
  const sectionEndRow = sectionNames.length + 1;

  for (let r = 2; r <= BLANK_ENTRY_ROWS + 1; r++) {
    // Gender (E)
    dataSheet.getCell(`E${r}`).dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: ["Lists!$B$2:$B$4"],
      showErrorMessage: true,
      errorTitle: "Invalid Gender",
      error: "Select male, female, or other.",
    };
    // Class (F)
    dataSheet.getCell(`F${r}`).dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: [`Lists!$A$2:$A$${classEndRow}`],
      showErrorMessage: true,
      errorTitle: "Invalid Class",
      error: "Select a class configured for your school.",
    };
    // Section (G)
    dataSheet.getCell(`G${r}`).dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: [`Lists!$F$2:$F$${sectionEndRow}`],
    };
    // Parent Relation (N)
    dataSheet.getCell(`N${r}`).dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: ["Lists!$C$2:$C$4"],
    };
    // Category (O)
    dataSheet.getCell(`O${r}`).dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: ["Lists!$D$2:$D$6"],
    };
    // Is RTE (T)
    dataSheet.getCell(`T${r}`).dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: ["Lists!$E$2:$E$3"],
    };
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return {
    buffer: buffer as ArrayBuffer,
    filename: "MyZkool_Student_Bulk_Import_Template.xlsx",
  };
}

function cellValueToString(val: ExcelJS.CellValue): string {
  if (val === null || val === undefined) return "";
  if (val instanceof Date) {
    const y = val.getUTCFullYear();
    const m = String(val.getUTCMonth() + 1).padStart(2, "0");
    const d = String(val.getUTCDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  if (typeof val === "number") {
    return Number.isInteger(val) ? String(val) : String(val);
  }
  if (typeof val === "boolean") {
    return val ? "yes" : "no";
  }
  if (typeof val === "object") {
    if ("text" in val && typeof val.text === "string") return val.text.trim();
    if ("richText" in val && Array.isArray(val.richText)) {
      return val.richText.map((rt) => rt.text).join("").trim();
    }
    if ("result" in val && val.result !== undefined) {
      return cellValueToString(val.result as ExcelJS.CellValue);
    }
    if ("hyperlink" in val && "text" in val) {
      return String(val.text || "").trim();
    }
  }
  return String(val).trim();
}

/**
 * Parses an uploaded .xlsx file, reading from the 'Student Data' sheet
 * (or the first sheet if 'Student Data' is not found), and returns a 2D
 * string array where row 0 is the header row and empty trailing rows are stripped.
 */
export async function parseExcelRecords(buffer: ArrayBuffer): Promise<string[][]> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);

  const sheet =
    workbook.getWorksheet("Student Data") ||
    workbook.worksheets.find((ws) => ws.name.toLowerCase().includes("student")) ||
    workbook.worksheets[0];

  if (!sheet) {
    throw new Error("Uploaded Excel workbook does not contain any readable worksheet.");
  }

  const headerRow = sheet.getRow(1);
  const colCount = Math.max(headerRow.cellCount, TEMPLATE_COLUMNS.length);
  const headers: string[] = [];
  for (let c = 1; c <= colCount; c++) {
    headers.push(cellValueToString(headerRow.getCell(c).value));
  }

  // Trim trailing empty header columns
  while (headers.length > 0 && headers[headers.length - 1] === "") {
    headers.pop();
  }

  if (headers.length === 0) {
    throw new Error("The 'Student Data' sheet is missing column headers in row 1.");
  }

  const records: string[][] = [headers];
  const rowCount = sheet.rowCount;

  for (let r = 2; r <= rowCount; r++) {
    const row = sheet.getRow(r);
    const values: string[] = [];
    let hasNonEmpty = false;
    for (let c = 1; c <= headers.length; c++) {
      const str = cellValueToString(row.getCell(c).value);
      if (str !== "") hasNonEmpty = true;
      values.push(str);
    }
    if (hasNonEmpty) {
      records.push(values);
    }
  }

  return records;
}

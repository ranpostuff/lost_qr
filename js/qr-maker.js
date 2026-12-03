/* ASTIG QR Maker. The detection, QR encoding, layout and export code is the original QR_code2.0 script.js. */
const TEMPLATE = `<h1>QR Maker</h1>
<p class="muted">Paste cells from your spreadsheet (name, 12-digit LRN, section). Detection is automatic. Nothing leaves this browser.</p>
<label for="qrSession">Print session</label><select id="qrSession"></select> <button type="button" id="newSession">Add section session</button> <button type="button" id="deleteSession">Delete session</button>
<label for="sectionBox">Section (optional)</label>
<input id="sectionBox" type="text" placeholder="e.g. 10-A" autocomplete="off">
<label for="pasteBox">Paste spreadsheet data</label>
<textarea id="pasteBox" spellcheck="false" placeholder="Paste here (Ctrl+V)"></textarea>
<p id="status" role="status" aria-live="polite"></p>
<section id="results" hidden>
<h2>Detected students</h2>
<p id="studentCount"></p>
<div class="table-wrap"><table><thead><tr><th scope="col">Student name</th><th scope="col">12-digit LRN</th><th scope="col">Status</th></tr></thead><tbody id="studentRows"></tbody></table></div>
</section>
<p class="actions">
<button id="printButton" type="button" disabled>Print / Save vector PDF</button>
<button id="svgButton" type="button" disabled class="secondary">Download vector SVG / ZIP</button>
<button id="exportButton" type="button" disabled class="secondary">Export high-resolution PNG / ZIP</button>
</p>
<p class="muted">35 cards per A4 page (5 x 7). Printing gives the best quality. Use SVG or PNG only if you need them.</p>
<details class="tutorial"><summary>Tutorial</summary>
<video id="tutorialVideo" controls muted playsinline preload="none"><source src="tutorial.mp4" type="video/mp4">Your browser cannot play this tutorial video.</video>
<p class="muted">Paste the columns or cells straight from your spreadsheet.</p></details>`;

export function mountQrMaker(host,uid) {
  host.innerHTML = TEMPLATE;

  // The old page was 1414 x 2000. Every measurement below is exactly 4x,
  // so Canva receives a much larger image without changing the layout.
  const SCALE = 4;
  const PAGE_WIDTH = 1414 * SCALE;
  const PAGE_HEIGHT = 2000 * SCALE;
  const COLUMNS = 5;
  const ROWS = 7;
  const PER_PAGE = COLUMNS * ROWS;
  const CARD_WIDTH = 247 * SCALE;
  const CARD_HEIGHT = 259 * SCALE;
  // Cards touch each other so neighbouring cards share ONE border line
  // (one cut separates two cards). Set the gaps back to 27 * SCALE and
  // 24 * SCALE if you ever want separate boxes with space between them.
  const COLUMN_GAP = 0;
  const ROW_GAP = 0;
  // The whole grid is centred on the page.
  const LEFT_MARGIN = (PAGE_WIDTH - (COLUMNS * CARD_WIDTH + (COLUMNS - 1) * COLUMN_GAP)) / 2;
  const TOP_MARGIN = (PAGE_HEIGHT - (ROWS * CARD_HEIGHT + (ROWS - 1) * ROW_GAP)) / 2;
  // The active QR pattern now fills the card like the reference image.
  // Keep four white modules around the QR for reliable scanning.
  const QR_MODULE_PIXELS = 32;
  const QR_QUIET_ZONE_MODULES = 4;
  const QR_MODULES_WITH_QUIET_ZONE = 21 + QR_QUIET_ZONE_MODULES * 2;
  const QR_SIZE = QR_MODULE_PIXELS * QR_MODULES_WITH_QUIET_ZONE;
  let students = [];
  let lastDetection = { students: [], rejected: [] };

  function clean(value) {
    return String(value == null ? "" : value).replace(/\u00a0/g, " ").trim();
  }

  // Adds the section (e.g. "10-A") to the end of a student's name.
  function getSection() {
    const box = document.getElementById("sectionBox");
    return box ? clean(box.value).toUpperCase() : "";
  }

  function makeLabel(name, section) {
    return section ? `${name} ${section}` : name;
  }

  // Matches things like "7-A", "8-B (1)", "12-Epidote (1)", "7-F ((1)"
  const SECTION_PATTERN = /^\d{1,2}\s*-\s*[A-Za-z0-9]+(\s*\(+\s*\d+\s*\)*)?$/;

  // Cleans typos like "7-F ((1)" -> "7-F (1)" so the tracking number is always "(n)".
  function tidySection(value) {
    return clean(value).replace(/\(+\s*(\d+)\s*\)*/g, "($1)");
  }

  function exactLrn(value) {
    const text = clean(value).replace(/^['\u2019]/, "");
    return /^\d{12}$/.test(text) ? text : null;
  }

  function normalizedHeader(value) {
    return clean(value).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  }

  function findHeaderInformation(rows) {
    const maximum = Math.min(rows.length, 10);
    for (let rowIndex = 0; rowIndex < maximum; rowIndex += 1) {
      const headers = rows[rowIndex].map(normalizedHeader);
      const nameColumn = headers.findIndex((value) =>
        /^(name of (the )?student|student name|name of learner|learner name|pupil name)$/.test(value) ||
        ((/\bstudent\b|\blearner\b|\bpupil\b/).test(value) && /\bname\b/.test(value))
      );
      const lrnColumn = headers.findIndex((value) =>
        /^lrn(?: 12 digits)?$/.test(value) || /learner reference (number|no)/.test(value)
      );
      const firstColumn = headers.findIndex((value) => /^(first name|given name|firstname)$/.test(value));
      const middleColumn = headers.findIndex((value) => /^(middle name|middlename|middle)$/.test(value));
      const lastColumn = headers.findIndex((value) => /^(last name|surname|family name|lastname)$/.test(value));
      const extensionColumn = headers.findIndex((value) => /^(extension|name extension|extension name|suffix)$/.test(value));
      const sectionColumn = headers.findIndex((value) => /^(section|section name|class section)$/.test(value));
      if (nameColumn >= 0 || lrnColumn >= 0) {
        return { rowIndex, headers, nameColumn, lrnColumn, firstColumn, middleColumn, lastColumn, extensionColumn, sectionColumn };
      }
    }
    return { rowIndex: -1, headers: [], nameColumn: -1, lrnColumn: -1,
      firstColumn: -1, middleColumn: -1, lastColumn: -1, extensionColumn: -1, sectionColumn: -1 };
  }

  function plausibleName(value) {
    const text = clean(value);
    if (!text || exactLrn(text) || /@/.test(text) || /^\+?[\d\s().-]{7,}$/.test(text)) return false;
    if (/^(lrn|email|phone|contact|parent|name|student|no\.?|number)$/i.test(text)) return false;
    return /[a-zA-ZÀ-ÿ]/.test(text);
  }

  function parseRows(text) {
    return String(text || "")
      .replace(/\r\n?/g, "\n")
      .split("\n")
      // Preserve blank lines so sourceRow matches the original pasted text.
      .map((line) => line.split("\t").map(clean));
  }

  function invalidLrnReason(value) {
    const text = clean(value).replace(/^['\u2019]/, "");
    if (!text) return "Missing LRN";
    if (/^\d+$/.test(text)) {
      const difference = Math.abs(12 - text.length);
      return `${text.length < 12 ? "Missing" : "Extra"} ${difference} digit${difference === 1 ? "" : "s"}`;
    }
    if (/^[\d.]+e[+-]?\d+$/i.test(text)) {
      return "Scientific notation — paste the full 12-digit LRN";
    }
    return "Contains spaces or non-digit characters";
  }

  function detectStudents(rows) {
    if (!rows.length) return { students: [], rejected: [], ignored: [] };
    const header = findHeaderInformation(rows);
    const start = header.rowIndex >= 0 ? header.rowIndex + 1 : 0;
    const ignoredNameColumns = new Set();
    header.headers.forEach((value, index) => {
      if (/parent|guardian|mother|father|email|phone|contact|address|number/.test(value)) ignoredNameColumns.add(index);
    });

    // Template with separate First / Middle / Last columns instead of one name column.
    const splitNames = header.nameColumn < 0 && header.firstColumn >= 0 && header.lastColumn >= 0;
    const splitName = (row) => [header.firstColumn, header.middleColumn, header.lastColumn, header.extensionColumn]
      .filter((column) => column >= 0)
      .map((column) => clean(row[column]))
      .filter((part) => part && !/^(-+|n\/?a|none|nmn)$/i.test(part))
      .join(" ");

    const found = [];
    const rejected = [];
    const ignored = [];
    for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
      const row = rows[rowIndex];
      if (!row.some((cell) => clean(cell))) continue;
      const nonempty = row.map(clean).filter(Boolean);
      const separator = nonempty.every((cell) => /^(boys?|girls?|males?|females?)(?:\s+(?:students?|learners?))?$/i.test(normalizedHeader(cell)) || /^[-_=–—]+$/.test(cell));
      const repeatedHeader = header.rowIndex >= 0 && row.some((cell, index) =>
        index === header.lrnColumn && /^lrn(?: 12 digits)?$/.test(normalizedHeader(cell)));
      if (rowIndex < start || separator || repeatedHeader) {
        ignored.push({ row: rowIndex + 1, label: nonempty.join(" / "),
          reason: separator ? "Group separator — not a student" : "Heading / instruction row — not a student" });
        continue;
      }
      // Do not mistake optional-field-only rows for a student with an invalid LRN.
      if ((header.nameColumn >= 0 || splitNames) && header.lrnColumn >= 0 &&
          !(splitNames ? splitName(row) : clean(row[header.nameColumn])) && !clean(row[header.lrnColumn])) {
        ignored.push({row: rowIndex + 1, label: "No student name or LRN", reason: "Other-data row — check if this is a separator"});
        continue;
      }
      const reasons = [];
      const exactValues = row.map((cell, column) => ({ value: exactLrn(cell), column })).filter((item) => item.value);
      let selectedLrn = null;
      if (header.lrnColumn >= 0) {
        const value = exactLrn(row[header.lrnColumn]);
        if (value) selectedLrn = { value, column: header.lrnColumn };
        else reasons.push(invalidLrnReason(row[header.lrnColumn]));
      } else if (exactValues.length === 1) {
        selectedLrn = exactValues[0];
      }
      if (!selectedLrn) {
        if (!reasons.length) reasons.push(exactValues.length > 1
          ? `Ambiguous LRN: ${exactValues.length} different columns contain 12-digit values. Add an LRN column heading to identify the correct column.`
          : "No exact 12-digit LRN found. Add an LRN heading and check that student's original number.");
      }

      let name = header.nameColumn >= 0 ? clean(row[header.nameColumn]) : "";
      if (splitNames) name = splitName(row);
      // No header row pasted? Find the section cell by its shape, e.g. "7-A", "8-B (1)", "12-Epidote (1)".
      let sectionIndex = -1;
      if (header.sectionColumn < 0) {
        sectionIndex = row.map((cell) => SECTION_PATTERN.test(clean(cell))).lastIndexOf(true);
      }
      if (header.nameColumn < 0 && !splitNames) {
        const lrnIndex = selectedLrn ? selectedLrn.column : header.lrnColumn;
        const isNameCell = (cell, index) =>
          index !== lrnIndex && index !== sectionIndex && !ignoredNameColumns.has(index) && plausibleName(cell);
        // With a section found: First + Middle + Last. Otherwise keep the old behaviour (first name cell only).
        name = sectionIndex >= 0
          ? row.filter(isNameCell).map(clean).join(" ")
          : row.find(isNameCell) || "";
      }
      if (!plausibleName(name)) reasons.push(name
        ? "Invalid student name"
        : "Missing student name");
      if (reasons.length) {
        const enteredLrn = header.lrnColumn >= 0
          ? clean(row[header.lrnColumn])
          : selectedLrn ? selectedLrn.value : exactValues.length ? exactValues.map((item) => item.value).join(" / ")
          : row.filter((cell, index) => !ignoredNameColumns.has(index) && /^['\u2019]?\d[\d.eE+\s-]*$/.test(clean(cell))).map(clean).join(" / ");
        if (header.lrnColumn < 0 && enteredLrn && !enteredLrn.includes(" / ") && !selectedLrn) reasons[0] = invalidLrnReason(enteredLrn);
        const digits = enteredLrn.replace(/^['\u2019]/, "");
        rejected.push({ row: rowIndex + 1, name, lrn: enteredLrn,
          digitCount: /^\d+$/.test(digits) ? digits.length : "—",
          lrnInvalid: !selectedLrn, reason: reasons.join("; "), reasons });
        continue;
      }
      const lrn = selectedLrn.value;
      const section = tidySection(header.sectionColumn >= 0
        ? clean(row[header.sectionColumn])
        : sectionIndex >= 0 ? clean(row[sectionIndex]) : "");
      found.push({ name, lrn, section, sourceRow: rowIndex + 1, cells: row.slice() });
    }

    // Flag duplicate LRNs. Every student who shares an LRN is held back so the
    // wrong person is never given another student's QR code.
    const studentsByLrn = new Map();
    found.forEach((student) => {
      if (!studentsByLrn.has(student.lrn)) studentsByLrn.set(student.lrn, []);
      studentsByLrn.get(student.lrn).push(student);
    });
    const unique = [];
    found.forEach((student) => {
      const sameLrn = studentsByLrn.get(student.lrn);
      if (sameLrn.length < 2) {
        unique.push(student);
        return;
      }
      const others = sameLrn.filter((other) => other !== student)
        .map((other) => `row ${other.sourceRow} (${other.name})`).join(", ");
      const reason = `Duplicate LRN — also used by ${others}`;
      rejected.push({ row: student.sourceRow, name: student.name, lrn: student.lrn,
        digitCount: 12, lrnInvalid: false, duplicate: true, reason, reasons: [reason] });
    });
    rejected.sort((a, b) => a.row - b.row);
    return { students: unique, rejected, ignored };
  }

  function renderRejectedRows(rejected, ignored = []) {
    let panel = document.getElementById("rejectedResults");
    if (!panel) {
      // Build this panel here so the existing index.html does not need replacing.
      panel = document.createElement("section");
      panel.id = "rejectedResults";
      panel.setAttribute("aria-labelledby", "rejectedHeading");
      panel.style.cssText = "margin:20px 0;padding:16px;border:1px solid #b45309;background:#fff7ed;color:#431407;";
      const heading = document.createElement("h2");
      heading.id = "rejectedHeading";
      heading.textContent = "Students needing attention";
      panel.appendChild(heading);
      const description = document.createElement("p");
      description.textContent = "Correct these students in the pasted data. Do not guess missing digits. Separators and other non-student rows are listed separately below.";
      panel.appendChild(description);
      const count = document.createElement("p");
      count.id = "rejectedCount";
      panel.appendChild(count);
      const wrapper = document.createElement("div");
      wrapper.className = "table-wrap";
      const table = document.createElement("table");
      const head = document.createElement("thead");
      const headerRow = document.createElement("tr");
      ["Student", "LRN Provided", "Digit Count", "Issue"].forEach((label) => {
        const th = document.createElement("th");
        th.scope = "col";
        th.textContent = label;
        headerRow.appendChild(th);
      });
      head.appendChild(headerRow);
      table.appendChild(head);
      const body = document.createElement("tbody");
      body.id = "rejectedRows";
      table.appendChild(body);
      wrapper.appendChild(table);
      panel.appendChild(wrapper);
      const other = document.createElement("section");
      other.id = "ignoredResults";
      const otherHeading = document.createElement("h3");
      otherHeading.textContent = "Other rows (not students)";
      other.appendChild(otherHeading);
      const note = document.createElement("p");
      note.textContent = "Skipped during QR export. Row numbers refer to the pasted text, including blank lines.";
      other.appendChild(note);
      const otherList = document.createElement("ul");
      otherList.id = "ignoredRows";
      other.appendChild(otherList);
      panel.appendChild(other);
      document.getElementById("status").insertAdjacentElement("afterend", panel);
    }
    const body = document.getElementById("rejectedRows");
    body.textContent = "";
    panel.hidden = rejected.length === 0 && ignored.length === 0;
    const lrnProblems = rejected.filter((item) => item.lrnInvalid).length;
    const duplicateCount = rejected.filter((item) => item.duplicate).length;
    const countText = lrnProblems === 1
      ? "Only one student has an LRN that is not exactly 12 digits:"
      : lrnProblems > 1 ? `${lrnProblems} students have LRNs that are not exactly 12 digits:`
      : rejected.length - duplicateCount > 0 ? "The following students need a name correction:" : "";
    const duplicateText = duplicateCount
      ? `${duplicateCount} students share an LRN with another student (duplicate LRN). Check the correct LRN for each:`
      : "";
    document.getElementById("rejectedCount").textContent = duplicateText
      ? [countText.replace(/:$/, "."), duplicateText].filter(Boolean).join(" ")
      : countText || "No student name or LRN issues found.";
    body.parentElement && (body.parentElement.hidden = rejected.length === 0);
    rejected.slice().sort((a,b) => Number(Boolean(b.name)) - Number(Boolean(a.name))).forEach((item) => {
      const tr = document.createElement("tr");
      [item.name || `(Missing student name — row ${item.row})`, item.lrn || "(blank)", String(item.digitCount), item.reason].forEach((value, index) => {
        const td = document.createElement("td");
        td.textContent = value;
        td.style.cssText = "vertical-align:top;white-space:pre-wrap;overflow-wrap:anywhere;";
        if (index === 0) td.style.cssText += "font-weight:700;font-size:1.1em;min-width:180px;";
        if (index === 1) td.style.cssText += "font-family:monospace;min-width:140px;";
        tr.appendChild(td);
      });
      body.appendChild(tr);
    });
    document.getElementById("ignoredResults").hidden = ignored.length === 0;
    const otherList = document.getElementById("ignoredRows");
    otherList.textContent = "";
    ignored.forEach((item) => {
      const li = document.createElement("li");
      li.textContent = `Row ${item.row}: ${item.label} — ${item.reason}`;
      otherList.appendChild(li);
    });
  }

  function renderPreview(result) {
    lastDetection = result;
    // Each student gets a label = name + section (if a section was typed).
    // A filled Section column wins; students with a blank section use the Section box.
    const defaultSection = getSection();
    students = result.students.map((student) => {
      const section = student.section ? student.section.toUpperCase() : defaultSection;
      return { ...student, section, label: makeLabel(student.name, section) };
    });
    const status = document.getElementById("status");
    const results = document.getElementById("results");
    const body = document.getElementById("studentRows");
    const exportButton = document.getElementById("exportButton");
    body.textContent = "";
    renderRejectedRows(result.rejected, result.ignored);

    students.forEach((student) => {
      const tr = document.createElement("tr");
      [student.label, student.lrn, "Ready to export"].forEach((value, index) => {
        const td = document.createElement("td");
        td.textContent = value;
        if (index === 0) td.style.fontWeight = "700";
        tr.appendChild(td);
      });
      body.appendChild(tr);
    });

    document.getElementById("studentCount").textContent =
      `${students.length} student${students.length === 1 ? "" : "s"} will be created.`;
    results.hidden = students.length === 0;
    exportButton.disabled = students.length === 0;
    document.getElementById("printButton").disabled = students.length === 0;
    document.getElementById("svgButton").disabled = students.length === 0;
    status.textContent = `${students.length} valid student${students.length === 1 ? "" : "s"} detected` +
      (result.rejected.length ? `; ${result.rejected.length} row${result.rejected.length === 1 ? "" : "s"} needs a name or LRN correction. See Students needing attention below.` : ".");
  }

  function detectFromPaste() {
    const rows = parseRows(document.getElementById("pasteBox").value);
    renderPreview(detectStudents(rows));
  }

  // Minimal standards-compliant QR encoder for an exact 12-digit numeric LRN.
  // It creates a Version 1-M QR (21 x 21 modules) with Reed-Solomon correction.
  const GF_EXP = new Uint8Array(512);
  const GF_LOG = new Uint8Array(256);
  (function buildGaloisTables() {
    let value = 1;
    for (let i = 0; i < 255; i += 1) {
      GF_EXP[i] = value;
      GF_LOG[value] = i;
      value <<= 1;
      if (value & 0x100) value ^= 0x11d;
    }
    for (let i = 255; i < 512; i += 1) GF_EXP[i] = GF_EXP[i - 255];
  }());

  function gfMultiply(a, b) {
    return a && b ? GF_EXP[GF_LOG[a] + GF_LOG[b]] : 0;
  }

  function generatorPolynomial(degree) {
    let result = [1];
    for (let i = 0; i < degree; i += 1) {
      const next = new Array(result.length + 1).fill(0);
      for (let j = 0; j < result.length; j += 1) {
        next[j] ^= result[j];
        next[j + 1] ^= gfMultiply(result[j], GF_EXP[i]);
      }
      result = next;
    }
    return result;
  }

  function reedSolomon(data, degree) {
    const generator = generatorPolynomial(degree);
    const message = data.concat(new Array(degree).fill(0));
    for (let i = 0; i < data.length; i += 1) {
      const factor = message[i];
      if (!factor) continue;
      for (let j = 0; j < generator.length; j += 1) {
        message[i + j] ^= gfMultiply(generator[j], factor);
      }
    }
    return message.slice(data.length);
  }

  function appendBits(target, value, length) {
    for (let bit = length - 1; bit >= 0; bit -= 1) target.push((value >>> bit) & 1);
  }

  function makeCodewords(lrn) {
    if (!/^\d{12}$/.test(lrn)) throw new Error("Every LRN must contain exactly 12 digits.");
    const bits = [];
    appendBits(bits, 0x1, 4); // numeric mode
    appendBits(bits, lrn.length, 10); // Version 1 numeric length
    for (let i = 0; i < lrn.length; i += 3) {
      const group = lrn.slice(i, i + 3);
      appendBits(bits, Number(group), group.length === 3 ? 10 : group.length === 2 ? 7 : 4);
    }
    const capacity = 16 * 8; // Version 1-M data capacity
    appendBits(bits, 0, Math.min(4, capacity - bits.length));
    while (bits.length % 8) bits.push(0);
    const data = [];
    for (let i = 0; i < bits.length; i += 8) {
      let byte = 0;
      for (let j = 0; j < 8; j += 1) byte = (byte << 1) | bits[i + j];
      data.push(byte);
    }
    for (let pad = 0; data.length < 16; pad += 1) data.push(pad % 2 ? 0x11 : 0xec);
    return data.concat(reedSolomon(data, 10));
  }

  function markFinder(matrix, functional, left, top) {
    const size = matrix.length;
    for (let y = -1; y <= 7; y += 1) {
      for (let x = -1; x <= 7; x += 1) {
        const xx = left + x;
        const yy = top + y;
        if (xx < 0 || yy < 0 || xx >= size || yy >= size) continue;
        const black = x >= 0 && x <= 6 && y >= 0 && y <= 6 &&
          (x === 0 || x === 6 || y === 0 || y === 6 || (x >= 2 && x <= 4 && y >= 2 && y <= 4));
        matrix[yy][xx] = black;
        functional[yy][xx] = true;
      }
    }
  }

  function formatBits(mask) {
    const data = mask; // Error correction M = binary 00
    let remainder = data << 10;
    for (let bit = 14; bit >= 10; bit -= 1) {
      if ((remainder >>> bit) & 1) remainder ^= 0x537 << (bit - 10);
    }
    return ((data << 10) | remainder) ^ 0x5412;
  }

  function setFormat(matrix, functional, mask) {
    const size = matrix.length;
    const value = formatBits(mask);
    const set = (x, y, bit) => {
      matrix[y][x] = ((value >>> bit) & 1) !== 0;
      functional[y][x] = true;
    };
    for (let i = 0; i <= 5; i += 1) set(8, i, i);
    set(8, 7, 6);
    set(8, 8, 7);
    set(7, 8, 8);
    for (let i = 9; i < 15; i += 1) set(14 - i, 8, i);
    for (let i = 0; i < 8; i += 1) set(size - 1 - i, 8, i);
    for (let i = 8; i < 15; i += 1) set(8, size - 15 + i, i);
    matrix[size - 8][8] = true;
    functional[size - 8][8] = true;
  }

  function maskCondition(mask, x, y) {
    switch (mask) {
      case 0: return (x + y) % 2 === 0;
      case 1: return y % 2 === 0;
      case 2: return x % 3 === 0;
      case 3: return (x + y) % 3 === 0;
      case 4: return (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0;
      case 5: return (x * y) % 2 + (x * y) % 3 === 0;
      case 6: return ((x * y) % 2 + (x * y) % 3) % 2 === 0;
      default: return ((x + y) % 2 + (x * y) % 3) % 2 === 0;
    }
  }

  function penalty(matrix) {
    const size = matrix.length;
    let score = 0;
    const linePenalty = (getter) => {
      for (let a = 0; a < size; a += 1) {
        let runColor = getter(a, 0);
        let runLength = 1;
        for (let b = 1; b < size; b += 1) {
          const color = getter(a, b);
          if (color === runColor) runLength += 1;
          else {
            if (runLength >= 5) score += 3 + runLength - 5;
            runColor = color;
            runLength = 1;
          }
        }
        if (runLength >= 5) score += 3 + runLength - 5;
      }
    };
    linePenalty((row, column) => matrix[row][column]);
    linePenalty((column, row) => matrix[row][column]);
    for (let y = 0; y < size - 1; y += 1) {
      for (let x = 0; x < size - 1; x += 1) {
        const color = matrix[y][x];
        if (matrix[y][x + 1] === color && matrix[y + 1][x] === color && matrix[y + 1][x + 1] === color) score += 3;
      }
    }
    const finderPattern = [true, false, true, true, true, false, true];
    const scanPatterns = (getter) => {
      for (let a = 0; a < size; a += 1) {
        for (let b = 0; b <= size - 7; b += 1) {
          if (!finderPattern.every((value, i) => getter(a, b + i) === value)) continue;
          const before = b >= 4 && [1, 2, 3, 4].every((i) => !getter(a, b - i));
          const after = b + 10 < size && [7, 8, 9, 10].every((i) => !getter(a, b + i));
          if (before || after) score += 40;
        }
      }
    };
    scanPatterns((row, column) => matrix[row][column]);
    scanPatterns((column, row) => matrix[row][column]);
    const dark = matrix.flat().filter(Boolean).length;
    score += Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size)) * 10;
    return score;
  }

  function createQrMatrix(lrn) {
    const size = 21;
    const base = Array.from({ length: size }, () => new Array(size).fill(false));
    const functional = Array.from({ length: size }, () => new Array(size).fill(false));
    markFinder(base, functional, 0, 0);
    markFinder(base, functional, size - 7, 0);
    markFinder(base, functional, 0, size - 7);
    for (let i = 8; i < size - 8; i += 1) {
      base[6][i] = i % 2 === 0;
      base[i][6] = i % 2 === 0;
      functional[6][i] = true;
      functional[i][6] = true;
    }
    setFormat(base, functional, 0); // also reserves every format module

    const dataBits = [];
    makeCodewords(lrn).forEach((byte) => appendBits(dataBits, byte, 8));
    let best = null;
    let bestScore = Infinity;
    for (let mask = 0; mask < 8; mask += 1) {
      const matrix = base.map((row) => row.slice());
      let bitIndex = 0;
      let upward = true;
      for (let right = size - 1; right >= 1; right -= 2) {
        if (right === 6) right -= 1;
        for (let vertical = 0; vertical < size; vertical += 1) {
          const y = upward ? size - 1 - vertical : vertical;
          for (let offset = 0; offset < 2; offset += 1) {
            const x = right - offset;
            if (functional[y][x]) continue;
            const bit = bitIndex < dataBits.length ? dataBits[bitIndex] !== 0 : false;
            matrix[y][x] = bit !== maskCondition(mask, x, y);
            bitIndex += 1;
          }
        }
        upward = !upward;
      }
      setFormat(matrix, functional, mask);
      const score = penalty(matrix);
      if (score < bestScore) {
        bestScore = score;
        best = matrix;
      }
    }
    return best;
  }

  function drawQr(context, matrix, left, top) {
    context.fillStyle = "#ffffff";
    context.fillRect(left, top, QR_SIZE, QR_SIZE);
    context.fillStyle = "#000000";
    const quiet = QR_QUIET_ZONE_MODULES;
    for (let y = 0; y < matrix.length; y += 1) {
      for (let x = 0; x < matrix.length; x += 1) {
        if (matrix[y][x]) {
          context.fillRect(
            left + (x + quiet) * QR_MODULE_PIXELS,
            top + (y + quiet) * QR_MODULE_PIXELS,
            QR_MODULE_PIXELS,
            QR_MODULE_PIXELS
          );
        }
      }
    }
  }

  function fitName(context, name, maxWidth) {
    let size = 14 * SCALE;
    const minimum = 9 * SCALE;
    while (size > minimum) {
      context.font = `${size}px Arial, sans-serif`;
      if (context.measureText(name).width <= maxWidth) break;
      size -= 2;
    }
    context.font = `${size}px Arial, sans-serif`;
    return name;
  }

  // Measures "name" in normal weight followed by "SECTION" in bold, and shrinks the font until both fit.
  function fitLabel(context, name, section, maxWidth) {
    let size = 14 * SCALE;
    const minimum = 9 * SCALE;
    const measure = (fontSize) => {
      context.font = `${fontSize}px Arial, sans-serif`;
      const nameWidth = context.measureText(name).width + (section ? context.measureText(" ").width : 0);
      let sectionWidth = 0;
      if (section) {
        context.font = `bold ${fontSize}px Arial, sans-serif`;
        sectionWidth = context.measureText(section).width;
      }
      return { size: fontSize, nameWidth, sectionWidth, total: nameWidth + sectionWidth };
    };
    let result = measure(size);
    while (size > minimum && result.total > maxWidth) {
      size -= 2;
      result = measure(size);
    }
    return result;
  }

  function renderPage(pageStudents) {
    const canvas = document.createElement("canvas");
    canvas.width = PAGE_WIDTH;
    canvas.height = PAGE_HEIGHT;
    const context = canvas.getContext("2d", { alpha: false });
    context.imageSmoothingEnabled = false;
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, PAGE_WIDTH, PAGE_HEIGHT);
    context.textAlign = "center";
    context.textBaseline = "middle";

    pageStudents.forEach((student, index) => {
      const column = index % COLUMNS;
      const row = Math.floor(index / COLUMNS);
      const x = LEFT_MARGIN + column * (CARD_WIDTH + COLUMN_GAP);
      const y = TOP_MARGIN + row * (CARD_HEIGHT + ROW_GAP);
      context.strokeStyle = "#000000";
      context.lineWidth = SCALE;
      context.strokeRect(x, y, CARD_WIDTH, CARD_HEIGHT);

      const qrX = x + Math.floor((CARD_WIDTH - QR_SIZE) / 2);
      const qrY = y + 4 * SCALE;
      drawQr(context, createQrMatrix(student.lrn), qrX, qrY);

      context.fillStyle = "#000000";
      const fitted = fitLabel(context, student.name, student.section, CARD_WIDTH - 10 * SCALE);
      const startX = x + CARD_WIDTH / 2 - fitted.total / 2;
      const textY = y + CARD_HEIGHT - 13 * SCALE;
      context.textAlign = "left";
      context.font = `${fitted.size}px Arial, sans-serif`;
      context.fillText(student.name, startX, textY);
      if (student.section) {
        context.font = `bold ${fitted.size}px Arial, sans-serif`;
        context.fillText(student.section, startX + fitted.nameWidth, textY);
      }
      context.textAlign = "center";
    });
    return canvas;
  }

  function escapeXml(value) {
    return String(value).replace(/[&<>"']/g, character => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&apos;'}[character]));
  }

  // Vector shapes and text are retained through the browser's print/PDF pipeline.
  function renderSvg(pageStudents) {
    const measure = document.createElement('canvas').getContext('2d');
    let content = '<rect width="100%" height="100%" fill="white"/>';
    pageStudents.forEach((student, index) => {
      const x = LEFT_MARGIN + (index % COLUMNS) * (CARD_WIDTH + COLUMN_GAP);
      const y = TOP_MARGIN + Math.floor(index / COLUMNS) * (CARD_HEIGHT + ROW_GAP);
      const left = x + Math.floor((CARD_WIDTH - QR_SIZE) / 2);
      const top = y + 4 * SCALE;
      let path = '';
      createQrMatrix(student.lrn).forEach((row, yy) => row.forEach((dark, xx) => {
        if (dark) {
          const px = left + (xx + QR_QUIET_ZONE_MODULES) * QR_MODULE_PIXELS;
          const py = top + (yy + QR_QUIET_ZONE_MODULES) * QR_MODULE_PIXELS;
          path += `M${px} ${py}h${QR_MODULE_PIXELS}v${QR_MODULE_PIXELS}h-${QR_MODULE_PIXELS}z`;
        }
      }));
      const fitted = fitLabel(measure, student.name, student.section, CARD_WIDTH - 10 * SCALE);
      const size = fitted.size;
      const fit = fitted.total > CARD_WIDTH - 10 * SCALE
        ? ` textLength="${CARD_WIDTH - 10 * SCALE}" lengthAdjust="spacingAndGlyphs"` : '';
      content += `<rect x="${x}" y="${y}" width="${CARD_WIDTH}" height="${CARD_HEIGHT}" fill="none" stroke="black" stroke-width="${SCALE}"/>`;
      content += `<path d="${path}" fill="black"/>`;
      content += `<text x="${x + CARD_WIDTH / 2}" y="${y + CARD_HEIGHT - 13 * SCALE}" text-anchor="middle" dominant-baseline="central" font-family="Arial, sans-serif" font-size="${size}"${fit}>${escapeXml(student.name)}${student.section ? ` <tspan font-weight="bold">${escapeXml(student.section)}</tspan>` : ""}</text>`;
    });
    return `<svg xmlns="http://www.w3.org/2000/svg" width="210mm" height="297mm" viewBox="0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}">${content}</svg>`;
  }

  function vectorPages() {
    detectFromPaste();
    const pages = [];
    for (let i = 0; i < students.length; i += PER_PAGE) pages.push(renderSvg(students.slice(i, i + PER_PAGE)));
    return pages;
  }

  async function exportVectors() {
    detectFromPaste();
    const prefix=filePrefix();
    try {
      const files = vectorPages().map((svg, i) => ({name: `${prefix}-vector-${i + 1}.svg`, blob: new Blob([svg], {type: 'image/svg+xml'})}));
      if (files.length === 1) downloadBlob(files[0].blob, files[0].name);
      else if (files.length) downloadBlob(await makeZip(files), prefix+'-vector-pages.zip');
    } catch (error) { document.getElementById('status').textContent = `Export failed: ${error.message}`; }
  }

  function printVectors() {
    detectFromPaste();
    const pages = vectorPages();
    if (!pages.length) return;
    const preview = window.open('', '_blank');
    if (!preview) {
      document.getElementById('status').textContent = 'Allow the print preview window to open, then press Print again.';
      return;
    }
    preview.document.open();
    preview.document.write(`<!doctype html><html><head><title>${escapeXml(filePrefix())}</title><style>@page{size:A4;margin:0}body{margin:0}svg{display:block;width:210mm;height:297mm}section{break-after:page}section:last-child{break-after:auto}nav{padding:16px;font:16px Arial}@media print{nav{display:none}}</style></head><body><nav><button onclick="window.print()">Print / Save as PDF</button> Choose A4, 100% scale, and turn off headers and footers. This document contains vector QR shapes and text.</nav>${pages.map(svg => '<section>' + svg + '</section>').join('')}</body></html>`);
    preview.document.close();
  }

  function canvasToBlob(canvas) {
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("The browser could not create the PNG.")), "image/png");
    });
  }

  function downloadBlob(blob, filename) {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 2000);
  }

  const CRC_TABLE = (function () {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let value = n;
      for (let k = 0; k < 8; k += 1) value = (value & 1) ? (0xedb88320 ^ (value >>> 1)) : (value >>> 1);
      table[n] = value >>> 0;
    }
    return table;
  }());

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i += 1) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }

  function write16(array, offset, value) {
    array[offset] = value & 0xff;
    array[offset + 1] = (value >>> 8) & 0xff;
  }

  function write32(array, offset, value) {
    array[offset] = value & 0xff;
    array[offset + 1] = (value >>> 8) & 0xff;
    array[offset + 2] = (value >>> 16) & 0xff;
    array[offset + 3] = (value >>> 24) & 0xff;
  }

  async function makeZip(files) {
    const encoder = new TextEncoder();
    const chunks = [];
    const central = [];
    let offset = 0;
    for (const file of files) {
      const name = encoder.encode(file.name);
      const data = new Uint8Array(await file.blob.arrayBuffer());
      const checksum = crc32(data);
      const local = new Uint8Array(30 + name.length);
      write32(local, 0, 0x04034b50);
      write16(local, 4, 20);
      write16(local, 6, 0x0800);
      write16(local, 8, 0); // stored, no compression
      write32(local, 14, checksum);
      write32(local, 18, data.length);
      write32(local, 22, data.length);
      write16(local, 26, name.length);
      local.set(name, 30);
      chunks.push(local, data);

      const entry = new Uint8Array(46 + name.length);
      write32(entry, 0, 0x02014b50);
      write16(entry, 4, 20);
      write16(entry, 6, 20);
      write16(entry, 8, 0x0800);
      write16(entry, 10, 0);
      write32(entry, 16, checksum);
      write32(entry, 20, data.length);
      write32(entry, 24, data.length);
      write16(entry, 28, name.length);
      write32(entry, 42, offset);
      entry.set(name, 46);
      central.push(entry);
      offset += local.length + data.length;
    }
    const centralSize = central.reduce((sum, entry) => sum + entry.length, 0);
    const end = new Uint8Array(22);
    write32(end, 0, 0x06054b50);
    write16(end, 8, files.length);
    write16(end, 10, files.length);
    write32(end, 12, centralSize);
    write32(end, 16, offset);
    return new Blob(chunks.concat(central, [end]), { type: "application/zip" });
  }

  async function exportImages() {
    detectFromPaste();
    if (!students.length) {
      alert("No valid student rows were found. Each row needs one exact 12-digit LRN and a student name.");
      return;
    }
    const button = document.getElementById("exportButton");
    button.disabled = true;
    const status = document.getElementById("status");
    try {
      const snapshot=students.slice(), prefix=filePrefix();
      const pageCount = Math.ceil(snapshot.length / PER_PAGE);
      const files = [];
      for (let page = 0; page < pageCount; page += 1) {
        status.textContent = `Rendering high-resolution page ${page + 1} of ${pageCount}…`;
        await new Promise((resolve) => setTimeout(resolve, 0));
        const canvas = renderPage(snapshot.slice(page * PER_PAGE, (page + 1) * PER_PAGE));
        const blob = await canvasToBlob(canvas);
        files.push({ name: `${prefix}-page-${page + 1}.png`, blob });
      }
      if (files.length === 1) downloadBlob(files[0].blob, files[0].name);
      else downloadBlob(await makeZip(files), prefix+"-pages.zip");
      status.textContent = `${snapshot.length} QR code${snapshot.length === 1 ? "" : "s"} exported at 5656 × 8000 pixels per page.`;
    } catch (error) {
      console.error(error);
      status.textContent = `Export failed: ${error.message}`;
      alert(`Export failed: ${error.message}`);
    } finally {
      button.disabled = students.length === 0;
    }
  }

  const storeKey="astig-qr-sessions:"+uid;
  const picker=host.querySelector("#qrSession"), paste=host.querySelector("#pasteBox"), section=host.querySelector("#sectionBox");
  let sessions=[{name:"Session 1",text:"",section:""}], active=0;
  try{
    const saved=JSON.parse(sessionStorage.getItem(storeKey));
    if(saved?.sessions?.length && saved.sessions.every(s=>["text","section","name"].every(k=>typeof s[k]==="string")) && saved.sessions[saved.active]){
      sessions=saved.sessions;active=saved.active;
    }
  }catch{}
  function persist(){
    sessions[active].text=paste.value;
    sessions[active].section=section.value;
    try{sessionStorage.setItem(storeKey,JSON.stringify({active,sessions}));}
    catch{host.querySelector("#status").textContent="Session is available until you reload this page.";}
  }
  function selectSession(index){
    active=index;
    picker.replaceChildren(...sessions.map((s,i)=>new Option(s.name,String(i))));
    picker.value=String(index);
    paste.value=sessions[index].text;section.value=sessions[index].section;
    detectFromPaste();persist();
  }
  function newSession(name,text="",label=name){
    persist();sessions.push({name,text,section:label});selectSession(sessions.length-1);
  }
  function filePrefix(){return "ASTIG-"+(active+1)+"-"+sessions[active].name.replace(/[^a-z0-9_-]+/gi,"-");}
  function initialize() {
    const pasteBox = document.getElementById("pasteBox");
    const exportButton = document.getElementById("exportButton");
    const status = document.getElementById("status");
    if (!pasteBox || !exportButton || !status) {
      throw new Error("The page files do not match. Replace both index.html and script.js with the same version.");
    }
    let detectionTimer = 0;
    pasteBox.addEventListener("input", () => {
      clearTimeout(detectionTimer);
      detectionTimer = setTimeout(detectFromPaste, 100);
    });
    pasteBox.addEventListener("paste", () => setTimeout(detectFromPaste, 0));
    // Refresh the preview whenever the section changes.
    const sectionBox = document.getElementById("sectionBox");
    if (sectionBox) sectionBox.addEventListener("input", detectFromPaste);
    exportButton.addEventListener("click", exportImages);
    document.getElementById('printButton').addEventListener('click', printVectors);
    document.getElementById('svgButton').addEventListener('click', exportVectors);
    status.textContent = "Paste spreadsheet data above. Detection happens automatically.";

    const video = document.getElementById("tutorialVideo");
    let pausedAtOneMinute = false;
    video.addEventListener("timeupdate", () => {
      if (!pausedAtOneMinute && video.currentTime >= 60) {
        pausedAtOneMinute = true;
        video.pause();
      }
    });
  }

  initialize();
  selectSession(active);
  picker.onchange=()=>{persist();selectSession(Number(picker.value));};
  host.querySelector("#deleteSession").onclick=()=>{
    if(!window.confirm("Delete print session "+sessions[active].name+" and its saved card list?"))return;
    sessions.splice(active,1);
    if(!sessions.length)sessions.push({name:"Session 1",text:"",section:""});
    selectSession(Math.min(active,sessions.length-1));
  };
  host.querySelector("#newSession").onclick=()=>{
    const name=prompt("Section or print session name")?.trim();
    if(name)newSession(name);
  };
  paste.addEventListener("input",persist);section.addEventListener("input",persist);
  return {load(text, section) {
    newSession(section || "Import "+(sessions.length+1),text,section || "");
    return { valid: students.length, bad: lastDetection.rejected.length };
  }};
}

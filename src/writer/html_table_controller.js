(function () {
  "use strict";

  var STYLE_ID = "ggsql-table-controller-style";
  var PAGE_SIZES = [20, 50, 100];
  var READY_ATTR = "data-ggsql-ready";

  function clampPageSize(value) {
    var size = parseInt(value, 10);
    return PAGE_SIZES.indexOf(size) === -1 ? PAGE_SIZES[0] : size;
  }

  function isNullText(text) {
    var value = String(text || "").trim().toLowerCase();
    return (
      value === "" ||
      value === "—" ||
      value === "–" ||
      value === "-" ||
      value === "null" ||
      value === "na" ||
      value === "nan"
    );
  }

  // Parse the display text as a number for sorting. Handles thousands
  // separators, leading currency symbols, percentages and accounting-style
  // negative parentheses. Returns null when the text is not numeric.
  function parseNumber(text) {
    var value = String(text || "").trim();
    if (isNullText(value)) return null;
    var negative = false;
    if (/^\(.*\)$/.test(value)) {
      negative = true;
      value = value.slice(1, -1);
    }
    value = value.replace(/^[$€£¥]\s*/, "").replace(/,/g, "").trim();
    if (value.charAt(value.length - 1) === "%") {
      value = value.slice(0, -1).trim();
    }
    if (value === "" || value === "+" || value === "-") return null;
    var parsed = Number(value);
    if (!isFinite(parsed)) return null;
    return negative ? -parsed : parsed;
  }

  function normalize(text) {
    return String(text || "")
      .replace(/\s+/g, " ")
      .trim()
      .toLocaleLowerCase();
  }

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = [
      ".ggsql_table_controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; margin: 0 0 10px; font-family: system-ui, -apple-system, 'Segoe UI', sans-serif; font-size: 13px; color: #333333; }",
      ".ggsql_table_controls label { display: inline-flex; align-items: center; gap: 6px; }",
      ".ggsql_table_controls input[type='search'] { min-width: 180px; padding: 4px 8px; border: 1px solid #c7c7c7; border-radius: 4px; font: inherit; }",
      ".ggsql_table_controls select, .ggsql_table_controls button { padding: 4px 8px; border: 1px solid #c7c7c7; border-radius: 4px; background: #ffffff; color: #333333; font: inherit; cursor: pointer; }",
      ".ggsql_table_controls button:disabled { opacity: 0.45; cursor: default; }",
      ".ggsql_table_page_info { min-width: 92px; text-align: center; font-variant-numeric: tabular-nums; white-space: nowrap; }",
      "table[data-ggsql-interactive='true'] th[data-ggsql-sort] { cursor: pointer; user-select: none; }",
      "table[data-ggsql-interactive='true'] th[data-ggsql-sort]:focus-visible { outline: 2px solid #0067a5; outline-offset: -2px; }",
      "table[data-ggsql-interactive='true'] th[data-ggsql-sort]::after { content: ' \\2195'; opacity: 0.35; font-size: 0.85em; }",
      "table[data-ggsql-interactive='true'] th[data-ggsql-sort][aria-sort='ascending']::after { content: ' \\25B2'; opacity: 1; }",
      "table[data-ggsql-interactive='true'] th[data-ggsql-sort][aria-sort='descending']::after { content: ' \\25BC'; opacity: 1; }",
      "tr[hidden] { display: none !important; }",
      ".ggsql_table_empty td { text-align: center; padding: 12px 8px; color: #666666; }",
    ].join("\n");
    (document.head || document.documentElement).appendChild(style);
  }

  function initTable(table) {
    if (table.getAttribute(READY_ATTR) === "true") return;
    var headerCells = Array.prototype.slice.call(
      table.querySelectorAll('thead th[scope="col"]'),
    );
    if (headerCells.length === 0) return;
    if (table.tBodies.length !== 1) return;
    var tbody = table.tBodies[0];
    var ncol = headerCells.length;
    for (var h = 0; h < headerCells.length; h += 1) {
      if (headerCells[h].colSpan > 1 || headerCells[h].rowSpan > 1) return;
    }
    var bodyElements = Array.prototype.slice.call(tbody.rows);
    var records = [];
    for (var index = 0; index < bodyElements.length; index += 1) {
      var element = bodyElements[index];
      var cells = Array.prototype.slice.call(element.children);
      if (cells.length !== ncol) return;
      var texts = [];
      for (var c = 0; c < cells.length; c += 1) {
        if (cells[c].colSpan > 1 || cells[c].rowSpan > 1) return;
        texts.push(cells[c].textContent || "");
      }
      records.push({
        element: element,
        texts: texts,
        searchText: normalize(texts.join(" ")),
        originalIndex: index,
      });
    }

    var numericColumns = [];
    for (var col = 0; col < ncol; col += 1) {
      var sawValue = false;
      var allNumeric = true;
      for (var r = 0; r < records.length; r += 1) {
        var value = records[r].texts[col];
        if (isNullText(value)) continue;
        sawValue = true;
        if (parseNumber(value) === null) {
          allNumeric = false;
          break;
        }
      }
      numericColumns.push(sawValue && allNumeric);
    }

    var pageSize = clampPageSize(table.getAttribute("data-ggsql-page-size"));
    var searchText = "";
    var sortColumn = -1;
    var sortDirection = "";
    var currentPage = 1;
    var emptyRow = null;

    var controls = document.createElement("div");
    controls.className = "ggsql_table_controls";
    controls.setAttribute("data-ggsql-controls", "");

    var searchLabel = document.createElement("label");
    searchLabel.appendChild(document.createTextNode("Filter rows"));
    var searchInput = document.createElement("input");
    searchInput.type = "search";
    searchInput.placeholder = "Search all columns…";
    searchInput.setAttribute("aria-label", "Filter table rows");
    searchLabel.appendChild(searchInput);

    var sizeLabel = document.createElement("label");
    sizeLabel.appendChild(document.createTextNode("Rows per page"));
    var sizeSelect = document.createElement("select");
    sizeSelect.setAttribute("aria-label", "Rows per page");
    for (var s = 0; s < PAGE_SIZES.length; s += 1) {
      var option = document.createElement("option");
      option.value = String(PAGE_SIZES[s]);
      option.textContent = String(PAGE_SIZES[s]);
      sizeSelect.appendChild(option);
    }
    sizeSelect.value = String(pageSize);
    sizeLabel.appendChild(sizeSelect);

    var previousButton = document.createElement("button");
    previousButton.type = "button";
    previousButton.textContent = "Previous";
    previousButton.setAttribute("aria-label", "Previous page");
    var nextButton = document.createElement("button");
    nextButton.type = "button";
    nextButton.textContent = "Next";
    nextButton.setAttribute("aria-label", "Next page");
    var pageInfo = document.createElement("span");
    pageInfo.className = "ggsql_table_page_info";
    pageInfo.setAttribute("aria-live", "polite");

    controls.appendChild(searchLabel);
    controls.appendChild(sizeLabel);
    controls.appendChild(previousButton);
    controls.appendChild(pageInfo);
    controls.appendChild(nextButton);
    table.parentNode.insertBefore(controls, table);
    table.setAttribute(READY_ATTR, "true");
    table.setAttribute("data-ggsql-page-size", String(pageSize));

    function updateSortIndicators() {
      for (var i = 0; i < headerCells.length; i += 1) {
        headerCells[i].setAttribute(
          "aria-sort",
          i === sortColumn ? sortDirection : "none",
        );
      }
    }

    function compare(left, right) {
      var leftNull = isNullText(left.texts[sortColumn]);
      var rightNull = isNullText(right.texts[sortColumn]);
      if (leftNull && rightNull) return left.originalIndex - right.originalIndex;
      // Missing values stay at the bottom in both directions.
      if (leftNull) return 1;
      if (rightNull) return -1;
      var result;
      if (numericColumns[sortColumn]) {
        result = parseNumber(left.texts[sortColumn]) - parseNumber(right.texts[sortColumn]);
      } else {
        result = left.texts[sortColumn].localeCompare(right.texts[sortColumn], undefined, {
          numeric: true,
          sensitivity: "base",
        });
      }
      if (result === 0) return left.originalIndex - right.originalIndex;
      return sortDirection === "descending" ? -result : result;
    }

    function render() {
      var normalizedQuery = normalize(searchText);
      var filtered = records.filter(function (record) {
        return !normalizedQuery || record.searchText.indexOf(normalizedQuery) !== -1;
      });
      var ordered = filtered.slice();
      if (sortColumn >= 0) ordered.sort(compare);

      var total = ordered.length;
      var pageCount = Math.max(1, Math.ceil(total / pageSize));
      if (currentPage > pageCount) currentPage = pageCount;
      if (currentPage < 1) currentPage = 1;
      var start = (currentPage - 1) * pageSize;
      var end = Math.min(start + pageSize, total);

      for (var i = 0; i < records.length; i += 1) {
        records[i].element.hidden = true;
      }
      if (emptyRow) {
        emptyRow.remove();
        emptyRow = null;
      }
      var visible = ordered.slice(start, end);
      for (var v = 0; v < visible.length; v += 1) {
        visible[v].element.hidden = false;
        tbody.appendChild(visible[v].element);
      }
      if (total === 0) {
        emptyRow = document.createElement("tr");
        emptyRow.className = "ggsql_table_empty";
        var cell = document.createElement("td");
        cell.colSpan = ncol;
        cell.textContent = "No matching rows";
        emptyRow.appendChild(cell);
        tbody.appendChild(emptyRow);
        pageInfo.textContent = "0 rows";
      } else {
        var label = String(start + 1) + "–" + String(end) + " of " + String(total) + " rows";
        if (total !== records.length) {
          label += " (filtered from " + String(records.length) + ")";
        }
        pageInfo.textContent = label;
      }
      previousButton.disabled = currentPage <= 1;
      nextButton.disabled = currentPage >= pageCount;
    }

    headerCells.forEach(function (header, column) {
      header.setAttribute("data-ggsql-sort", String(column));
      header.setAttribute("tabindex", "0");
      header.setAttribute("aria-sort", "none");
      header.title = "Sort by " + (header.textContent || "").trim();
      function activate() {
        if (sortColumn === column) {
          sortDirection = sortDirection === "ascending" ? "descending" : "ascending";
        } else {
          sortColumn = column;
          sortDirection = "ascending";
        }
        currentPage = 1;
        updateSortIndicators();
        render();
      }
      header.addEventListener("click", activate);
      header.addEventListener("keydown", function (event) {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          activate();
        }
      });
    });

    var searchTimer = null;
    searchInput.addEventListener("input", function () {
      if (searchTimer !== null) window.clearTimeout(searchTimer);
      searchTimer = window.setTimeout(function () {
        searchTimer = null;
        searchText = searchInput.value;
        currentPage = 1;
        render();
      }, 80);
    });
    sizeSelect.addEventListener("change", function () {
      pageSize = clampPageSize(sizeSelect.value);
      currentPage = 1;
      render();
    });
    previousButton.addEventListener("click", function () {
      if (currentPage > 1) {
        currentPage -= 1;
        render();
      }
    });
    nextButton.addEventListener("click", function () {
      if (!nextButton.disabled) {
        currentPage += 1;
        render();
      }
    });

    render();
  }

  function initAll() {
    injectStyles();
    var tables = document.querySelectorAll(
      'table[data-ggsql-interactive="true"]:not([' + READY_ATTR + '="true"])',
    );
    for (var i = 0; i < tables.length; i += 1) initTable(tables[i]);
  }

  initAll();
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initAll);
  }
})();

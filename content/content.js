/**
 * IRCEP WCMS AutoFill — Content Script v2
 * Automates measurement row entry on the WCMS Vendor page.
 *
 * Target page: https://ircep.gov.in/IRWCMS/VendorLoginController#
 *
 * The measurement table has columns:
 *   Particulars | N1 | N2 | N3 | L | B | H
 *
 * This script:
 *  1. Receives row data from the popup
 *  2. Clicks the "Add Row" button for each row
 *  3. Finds the newly added row
 *  4. Fills in the mapped values
 *  5. Optionally sets "To be Paid(%)"
 */

(function () {
  'use strict';

  let stopRequested = false;

  // ====== Utilities ======

  /**
   * Wait for a given number of milliseconds
   */
  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * Send a log message back to the popup
   */
  function sendLog(text, level = 'info') {
    try {
      chrome.runtime.sendMessage({ type: 'log', text, level });
    } catch (e) {
      // Popup may be closed
    }
  }

  /**
   * Notify popup that automation is done
   */
  function sendDone(filled, total) {
    try {
      chrome.runtime.sendMessage({ type: 'automationDone', filled, total });
    } catch (e) {
      // Popup may be closed
    }
  }

  /**
   * Notify popup of an error
   */
  function sendError(error) {
    try {
      chrome.runtime.sendMessage({ type: 'automationError', error });
    } catch (e) {
      // Popup may be closed
    }
  }

  // ====== DOM Finders ======

  /**
   * Find the "Add Row" button on the measurement form.
   * Tries several common selectors/text patterns.
   */
  function findAddRowButton() {
    // Strategy 1: Button with text containing "Add Row" (case-insensitive)
    const allButtons = document.querySelectorAll('button, input[type="button"], a.btn, a.button, .btn');
    for (const btn of allButtons) {
      const text = (btn.textContent || btn.value || '').trim().toLowerCase();
      if (text.includes('add row') || text.includes('addrow') || text.includes('add_row')) {
        return btn;
      }
    }

    // Strategy 2: Look for buttons/links with onclick containing addRow
    const allClickable = document.querySelectorAll('[onclick]');
    for (const el of allClickable) {
      const onclick = el.getAttribute('onclick') || '';
      if (onclick.toLowerCase().includes('addrow') || onclick.toLowerCase().includes('add_row')) {
        return el;
      }
    }

    // Strategy 3: Look for an icon button (common pattern: "+" icon)
    const iconBtns = document.querySelectorAll('button i.fa-plus, button i.glyphicon-plus, button .icon-plus');
    for (const icon of iconBtns) {
      const btn = icon.closest('button') || icon.closest('a');
      if (btn) return btn;
    }

    // Strategy 4: Look for any element with id or class containing "addRow"
    const byId = document.querySelector('[id*="addRow"], [id*="add_row"], [id*="AddRow"]');
    if (byId) return byId;

    const byClass = document.querySelector('[class*="addRow"], [class*="add_row"], [class*="AddRow"]');
    if (byClass) return byClass;

    return null;
  }

  /**
   * Find the measurement data table.
   * This is the table containing Particulars, N1, N2, N3, L, B, H columns.
   */
  function findMeasurementTable() {
    const tables = document.querySelectorAll('table');
    for (const table of tables) {
      const headerText = table.textContent || '';
      // Look for the table that has measurement column headers
      if (headerText.includes('Particulars') &&
          (headerText.includes('L') || headerText.includes('Parameters'))) {
        return table;
      }
    }

    // Fallback: look for table with specific header cells
    for (const table of tables) {
      const ths = table.querySelectorAll('th, td.header, td[scope="col"]');
      const headerTexts = Array.from(ths).map((th) => th.textContent.trim().toLowerCase());
      if (headerTexts.some((t) => t === 'particulars' || t.includes('particular'))) {
        return table;
      }
    }

    return null;
  }

  /**
   * Get the last data row in the measurement table.
   */
  function getLastRow(table) {
    if (!table) return null;

    const tbody = table.querySelector('tbody') || table;
    const rows = tbody.querySelectorAll('tr');

    // Return the last row that has input fields (skip header rows)

    sendLog(`len is : ${rows.length}` , 'warn')
    for (let i = rows.length - 1; i >= 0; i--) {
      const inputs = rows[i].querySelectorAll('input, select, textarea');
      if (inputs.length > 0) {
        return rows[i];
      }
    }
    return null;
  }

  /**
   * Count the current number of data rows in the table
   */
  function countDataRows(table) {
    if (!table) return 0;
    const tbody = table.querySelector('tbody') || table;
    const rows = tbody.querySelectorAll('tr');
    let count = 0;
    for (const row of rows) {
      if (row.querySelectorAll('input, select, textarea').length > 0) {
        count++;
      }
    }
    return count;
  }

  // ====== Column Index Mapping ======

  /**
   * Determine which column indices correspond to Particulars, N1, N2, N3, L, B, H
   * by reading the table headers.
   */
  function detectColumnIndices(table) {
  if (!table) return null;

  const indices = {
    particulars: -1,
    n1: -1,
    n2: -1,
    n3: -1,
    l: -1,
    b: -1,
    h: -1,
  };

  // Find first REAL data row
  const rows = table.querySelectorAll('tr');

  let dataRow = null;

  for (const row of rows) {
    const inputs = row.querySelectorAll('input');

    // data row should contain several editable inputs
    if (inputs.length >= 5) {
      dataRow = row;
      break;
    }
  }

  if (!dataRow) return indices;

  const cells = dataRow.querySelectorAll('td');

  cells.forEach((cell, idx) => {
    const input = cell.querySelector('input');

    if (!input) return;

    const placeholder = (
      input.getAttribute('placeholder') || ''
    ).trim().toLowerCase();

    const name = (
      input.getAttribute('name') || ''
    ).trim().toLowerCase();

    // Particulars
    if (
      placeholder.includes('particular') ||
      name === 'disc'
    ) {
      indices.particulars = idx;
    }

    // Numbers
    else if (name === 'num1') {
      indices.n1 = idx;
    }
    else if (name === 'num2') {
      indices.n2 = idx;
    }
    else if (name === 'num3') {
      indices.n3 = idx;
    }

    // Parameters
    else if (
      placeholder === 'l' ||
      name === 'param1'
    ) {
      indices.l = idx;
    }
    else if (
      placeholder === 'b' ||
      name === 'param2'
    ) {
      indices.b = idx;
    }
    else if (
      placeholder === 'h' ||
      name === 'param3'
    ) {
      indices.h = idx;
    }
  });

  return indices;
}

  // ====== Fill a Single Row ======

  /**
   * Fill values into a given table row based on column indices.
   * @param {HTMLTableRowElement} row
   * @param {Object} data - { particulars, n1, n2, n3, l, b, h }
   * @param {Object} colIndices - column index map
   */
  function fillRow(row, data, colIndices) {
    const cells = row.querySelectorAll('td');
    let filledCount = 0;

    const fieldMap = {
      particulars: colIndices.particulars,
      n1: colIndices.n1,
      n2: colIndices.n2,
      n3: colIndices.n3,
      l: colIndices.l,
      b: colIndices.b,
      h: colIndices.h,
    };

     const placeholderMap = {
    particulars: 'Particulars',
    n1: 'N1',
    n2: 'N2',
    n3: 'N3',
    l: 'L',
    b: 'B',
    h: 'H',
  };


    for (const [key, colIdx] of Object.entries(fieldMap)) {
      if (colIdx < 0 || !data[key]) continue;
      if (colIdx >= cells.length) continue;

      const cell = cells[colIdx];
      const placeholder = placeholderMap[key];
      const input = cell.querySelector(
  `input[placeholder="${placeholder}"],
   textarea[placeholder="${placeholder}"]`
);
    sendLog(`Trying to send ${data[key]} for the input ${input}` , "warn");
      // #datatbody > tr:nth-child(5) > td:nth-child(2) > input
// document.querySelector("#datatbody > tr:nth-child(5) > td:nth-child(2) > input")
      if (input) {
        setInputValue(input, data[key]);
        filledCount++;
      }
    }

    return filledCount;
  }

  /**
   * Set an input/select/textarea value and trigger appropriate events
   */
  function setInputValue(el, value) {
    if (el.tagName === 'SELECT') {
      // Try to find the option matching the value
      const opts = Array.from(el.options);
      const match = opts.find(
        (o) => o.value === value || o.textContent.trim().toLowerCase() === value.toLowerCase()
      );
      if (match) {
        el.value = match.value;
      } else {
        el.value = value;
      }
    } else if (el.type === 'checkbox' || el.type === 'radio') {
      el.checked = value === 'true' || value === '1' || value === el.value;
    } else {
      // Use native input setter to work with frameworks
      const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype, 'value'
      )?.set;
      if (nativeInputValueSetter) {
        nativeInputValueSetter.call(el, value);
      } else {
        el.value = value;
      }
    }

    // Dispatch events
    el.dispatchEvent(new Event('focus', { bubbles: true }));
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new Event('blur', { bubbles: true }));

    // Also try dispatching KeyboardEvent for frameworks that listen to it
    el.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));

    highlightElement(el);
  }

  /**
   * Briefly highlight an element to show it was filled
   */
  function highlightElement(el) {
    const prev = {
      border: el.style.border,
      boxShadow: el.style.boxShadow,
      transition: el.style.transition,
    };

    el.style.transition = 'border-color 0.3s, box-shadow 0.3s';
    el.style.border = '2px solid #22c55e';
    el.style.boxShadow = '0 0 6px rgba(34, 197, 94, 0.4)';

    setTimeout(() => {
      el.style.border = prev.border;
      el.style.boxShadow = prev.boxShadow;
      el.style.transition = prev.transition;
    }, 1200);
  }

  // ====== "To be Paid" Field ======

  /**
   * Set the "To be Paid(%)" field
   */
  function setToBePaid(value) {
    // Search by label text
    const labels = document.querySelectorAll('label, td, th, span, div');
    for (const lbl of labels) {
      const text = lbl.textContent.trim().toLowerCase();
      if (text.includes('to be paid') || text.includes('tobepaid')) {
        // Find the input near this label
        let input = null;

        // Check if label has a 'for' attribute
        if (lbl.htmlFor) {
          input = document.getElementById(lbl.htmlFor);
        }

        // Check sibling / next elements
        if (!input) {
          input = lbl.querySelector('input');
        }
        if (!input) {
          const parent = lbl.closest('tr') || lbl.closest('div') || lbl.parentElement;
          if (parent) {
            input = parent.querySelector('input[type="text"], input[type="number"], input:not([type])');
          }
        }

        if (input) {
          setInputValue(input, String(value));
          sendLog(`Set "To be Paid(%)" to ${value}`, 'success');
          return true;
        }
      }
    }

    // Fallback: search by input name/id
    const byName = document.querySelector(
      'input[name*="toBePaid"], input[name*="to_be_paid"], input[name*="tobepaid"], ' +
      'input[id*="toBePaid"], input[id*="to_be_paid"], input[id*="tobepaid"]'
    );
    if (byName) {
      setInputValue(byName, String(value));
      sendLog(`Set "To be Paid(%)" to ${value}`, 'success');
      return true;
    }

    return false;
  }

  // ====== Main Automation Loop ======

  /**
   * Run the full automation: for each CSV row, click "Add Row", then fill.
   */
  async function runAutomation(rows, delay, toBePaid) {
    stopRequested = false;
    let filledRows = 0;
    const total = rows.length;

    sendLog(`Automation started: ${total} rows to fill`, 'info');

    // Find the measurement table
    const table = findMeasurementTable();
    if (!table) {
      sendLog('Could not find the measurement table on this page', 'error');
      sendError('Measurement table not found');
      return;
    }
    sendLog('Measurement table found', 'success');

    // Detect column indices
    const colIndices = detectColumnIndices(table);
    if (!colIndices || colIndices.particulars < 0) {
      sendLog('Could not detect column layout. Check if the table has standard headers.', 'error');
      sendError('Column detection failed');
      return;
    }
    sendLog(`Columns detected — Particulars:${colIndices.particulars} N1:${colIndices.n1} N2:${colIndices.n2} N3:${colIndices.n3} L:${colIndices.l} B:${colIndices.b} H:${colIndices.h}`, 'info');

    // Find Add Row button
    const addRowBtn = findAddRowButton();
    if (!addRowBtn) {
      sendLog('Could not find the "Add Row" button', 'error');
      sendError('"Add Row" button not found');
      return;
    }
    sendLog('"Add Row" button found', 'success');

    // Process each row
    for (let i = 0; i < total; i++) {
      if (stopRequested) {
        sendLog(`Stopped at row ${i + 1}/${total}`, 'warn');
        break;
      }

      const rowData = rows[i];
      sendLog(`Row ${i + 1}/${total}: Adding new row…`, 'info');

      // Remember current row count
      const beforeCount = countDataRows(table);

      // Click "Add Row"
      addRowBtn.click();

      // Wait for the new row to appear
      let newRowFound = false;
      for (let attempt = 0; attempt < 20; attempt++) {
        await sleep(100);
        const afterCount = countDataRows(table);
        if (afterCount > beforeCount) {
          newRowFound = true;
          break;
        }
      }

      if (!newRowFound) {
        sendLog(`Row ${i + 1}: New row did not appear after clicking "Add Row". Trying to fill last row anyway.`, 'warn');
      }

      // Small extra delay for DOM to settle
      await sleep(150);

      // Get the last row and fill it
      const lastRow = getLastRow(table);
      if (!lastRow) {
        sendLog(`Row ${i + 1}: Could not locate the new row`, 'error');
        continue;
      }

      const filled = fillRow(lastRow, rowData, colIndices);
      filledRows++;
      sendLog(`Row ${i + 1}/${total}: Filled ${filled} fields`, filled > 0 ? 'success' : 'warn');

      // Delay between rows
      if (i < total - 1) {
        await sleep(delay);
      }
    }

    // Set "To be Paid(%)" if specified
    if (toBePaid !== undefined && toBePaid !== null) {
      setToBePaid(toBePaid);
    }

    sendLog(`Done: ${filledRows}/${total} rows processed`, 'success');
    sendDone(filledRows, total);
  }

  // ====== Message Listener ======

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    switch (message.action) {
      case 'runAutomation': {
        const { rows, delay, toBePaid } = message;
        // Run asynchronously
        runAutomation(rows, delay || 500, toBePaid)
          .catch((err) => {
            sendLog('Unexpected error: ' + err.message, 'error');
            sendError(err.message);
          });
        sendResponse({ started: true });
        return false;
      }

      case 'stopAutomation': {
        stopRequested = true;
        sendLog('Stop requested by user', 'warn');
        sendResponse({ stopped: true });
        break;
      }

      case 'detectFields': {
        // Legacy handler for compatibility
        const table = findMeasurementTable();
        const rowCount = table ? countDataRows(table) : 0;
        const addBtn = findAddRowButton();
        sendResponse({
          fields: {
            total: rowCount,
            filled: 0,
          },
          tableFound: !!table,
          addRowButtonFound: !!addBtn,
        });
        break;
      }

      default:
        sendResponse({ success: false, message: 'Unknown action' });
    }
  });

  // ====== Init Log ======
  console.log('[IRCEP WCMS AutoFill] Content script loaded on:', window.location.href);
})();

/**
 * IRCEP WCMS AutoFill — Popup Script v2
 * Handles CSV upload, column mapping, and automation dispatch.
 */

// ====== WCMS target field definitions ======
const WCMS_FIELDS = [
  { key: 'particulars', label: 'Particulars' },
  { key: 'n1',          label: 'N1' },
  { key: 'n2',          label: 'N2' },
  { key: 'n3',          label: 'N3' },
  { key: 'l',           label: 'L' },
  { key: 'b',           label: 'B' },
  { key: 'h',           label: 'H' },
];

// ====== DOM refs ======
const $ = (id) => document.getElementById(id);
const el = {
  statusBadge:     $('status-badge'),
  statusText:      $('status-text'),
  connBanner:      $('connection-banner'),
  connText:        $('connection-text'),
  uploadZone:      $('upload-zone'),
  csvInput:        $('csv-file-input'),
  fileInfo:        $('file-info'),
  fileName:        $('file-name'),
  fileMeta:        $('file-meta'),
  btnRemoveFile:   $('btn-remove-file'),
  mappingGrid:     $('mapping-grid'),
  btnSaveMapping:  $('btn-save-mapping'),
  delayInput:      $('delay-input'),
  toBePaidInput:   $('to-be-paid-input'),
  btnRun:          $('btn-run'),
  btnStop:         $('btn-stop'),
  logContainer:    $('log-container'),
};

// ====== State ======
let csvHeaders = [];
let csvRows = [];
let currentTab = null;
let isOnWCMS = false;
let isRunning = false;

// ====== Init ======
document.addEventListener('DOMContentLoaded', async () => {
  await checkCurrentTab();
  await loadSavedMapping();
  attachEvents();
});

// ------ Tab check ------
async function checkCurrentTab() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    currentTab = tab;
    if (tab?.url) {
      isOnWCMS = tab.url.includes('ircep.gov.in');
    }
    updateConnectionUI();
  } catch (e) {
    console.error(e);
    updateConnectionUI();
  }
}

function updateConnectionUI() {
  if (isOnWCMS) {
    el.connBanner.classList.add('connected');
    el.connText.textContent = 'Connected to IRCEP WCMS';
    el.statusText.textContent = 'Active';
    el.statusBadge.classList.remove('inactive');
  } else {
    el.connBanner.classList.remove('connected');
    el.connText.textContent = 'Navigate to IRCEP WCMS Vendor Login page';
    el.statusText.textContent = 'Inactive';
    el.statusBadge.classList.add('inactive');
  }
}

// ====== CSV Handling ======

function attachEvents() {
  // Upload zone click & drag
  el.uploadZone.addEventListener('click', () => el.csvInput.click());
  el.csvInput.addEventListener('change', (e) => handleFile(e.target.files[0]));

  el.uploadZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    el.uploadZone.classList.add('dragover');
  });
  el.uploadZone.addEventListener('dragleave', () => el.uploadZone.classList.remove('dragover'));
  el.uploadZone.addEventListener('drop', (e) => {
    e.preventDefault();
    el.uploadZone.classList.remove('dragover');
    if (e.dataTransfer.files.length) handleFile(e.dataTransfer.files[0]);
  });

  el.btnRemoveFile.addEventListener('click', removeFile);
  el.btnSaveMapping.addEventListener('click', saveMapping);
  el.btnRun.addEventListener('click', runAutomation);
  el.btnStop.addEventListener('click', stopAutomation);
}

function handleFile(file) {
  if (!file) return;
  if (!file.name.endsWith('.csv')) {
    log('Only .csv files are accepted', 'error');
    return;
  }

  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const text = e.target.result;
      parseCSV(text);

      el.uploadZone.classList.add('hidden');
      el.fileInfo.classList.remove('hidden');
      el.fileName.textContent = file.name;
      el.fileMeta.textContent = `${csvRows.length} data rows · ${csvHeaders.length} columns`;

      buildMappingUI();
      el.btnRun.disabled = false;

      log(`Loaded ${file.name}: ${csvRows.length} rows, ${csvHeaders.length} columns`, 'success');
    } catch (err) {
      log('Failed to parse CSV: ' + err.message, 'error');
    }
  };
  reader.readAsText(file);
}

function parseCSV(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) throw new Error('CSV must have a header row and at least 1 data row');

  csvHeaders = parseCSVLine(lines[0]);
  csvRows = [];

  for (let i = 1; i < lines.length; i++) {
    const values = parseCSVLine(lines[i]);
    if (values.length === 0 || values.every((v) => !v.trim())) continue;
    const row = {};
    csvHeaders.forEach((h, idx) => {
      row[h] = values[idx] || '';
    });
    csvRows.push(row);
  }
}

/**
 * Simple CSV line parser handling quoted fields
 */
function parseCSVLine(line) {
  const result = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        result.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
  }
  result.push(current.trim());
  return result;
}

function removeFile() {
  csvHeaders = [];
  csvRows = [];
  el.csvInput.value = '';
  el.uploadZone.classList.remove('hidden');
  el.fileInfo.classList.add('hidden');
  el.mappingGrid.innerHTML = '';
  el.btnRun.disabled = true;
  log('File removed', 'warn');
}

// ====== Column Mapping ======

function buildMappingUI() {
  el.mappingGrid.innerHTML = '';

  WCMS_FIELDS.forEach((field) => {
    const row = document.createElement('div');
    row.className = 'mapping-row';

    const label = document.createElement('span');
    label.className = 'mapping-label';
    label.textContent = field.label;

    const arrow = document.createElement('span');
    arrow.className = 'mapping-arrow';
    arrow.textContent = '←';

    const select = document.createElement('select');
    select.className = 'mapping-select';
    select.id = `map-${field.key}`;

    // Add "skip" option
    const skipOpt = document.createElement('option');
    skipOpt.value = '';
    skipOpt.textContent = '— Skip —';
    select.appendChild(skipOpt);

    csvHeaders.forEach((header) => {
      const opt = document.createElement('option');
      opt.value = header;
      opt.textContent = header;
      // Auto-match by name (case-insensitive)
      if (header.toLowerCase() === field.label.toLowerCase() ||
          header.toLowerCase() === field.key.toLowerCase()) {
        opt.selected = true;
      }
      select.appendChild(opt);
    });

    row.appendChild(label);
    row.appendChild(arrow);
    row.appendChild(select);
    el.mappingGrid.appendChild(row);
  });

  // Try to restore saved mapping
  restoreSavedMapping();
}

function getMapping() {
  const mapping = {};
  WCMS_FIELDS.forEach((field) => {
    const select = $(`map-${field.key}`);
    if (select && select.value) {
      mapping[field.key] = select.value;
    }
  });
  return mapping;
}

async function saveMapping() {
  const mapping = getMapping();
  await chrome.storage.local.set({ wcmsMapping: mapping });
  log('Column mapping saved', 'success');
}

async function loadSavedMapping() {
  // Loaded later after CSV headers are available
}

async function restoreSavedMapping() {
  try {
    const result = await chrome.storage.local.get('wcmsMapping');
    const saved = result.wcmsMapping || {};

    WCMS_FIELDS.forEach((field) => {
      const select = $(`map-${field.key}`);
      if (select && saved[field.key]) {
        const opts = Array.from(select.options);
        const match = opts.find((o) => o.value === saved[field.key]);
        if (match) {
          select.value = saved[field.key];
        }
      }
    });
  } catch (e) {
    // Ignore
  }
}

// ====== Automation ======

async function runAutomation() {
  if (!isOnWCMS) {
    log('Not on IRCEP WCMS page. Navigate there first.', 'error');
    return;
  }

  if (csvRows.length === 0) {
    log('No CSV data loaded', 'error');
    return;
  }

  const mapping = getMapping();
  const mappedKeys = Object.keys(mapping);

  if (mappedKeys.length === 0) {
    log('No columns mapped. Configure mapping first.', 'error');
    return;
  }

  const delay = parseInt(el.delayInput.value) || 500;
  const toBePaid = parseFloat(el.toBePaidInput.value);

  isRunning = true;
  el.btnRun.classList.add('hidden');
  el.btnStop.classList.remove('hidden');
  el.statusBadge.classList.add('running');
  el.statusText.textContent = 'Running';

  log(`Starting automation: ${csvRows.length} rows, ${delay}ms delay`, 'info');

  // Prepare row data with mapping applied
  const rowsToSend = csvRows.map((csvRow) => {
    const mapped = {};
    for (const [wcmsKey, csvHeader] of Object.entries(mapping)) {
      mapped[wcmsKey] = csvRow[csvHeader] || '';
    }
    return mapped;
  });

  try {
    // Send all data to content script
    const response = await chrome.tabs.sendMessage(currentTab.id, {
      action: 'runAutomation',
      rows: rowsToSend,
      delay: delay,
      toBePaid: isNaN(toBePaid) ? 100 : toBePaid,
    });

    if (response?.started) {
      log('Automation dispatched to page. Watch for progress…', 'info');
    } else {
      log('Failed to start: ' + (response?.error || 'unknown error'), 'error');
      resetRunUI();
    }
  } catch (err) {
    log('Communication error: ' + err.message, 'error');
    resetRunUI();
  }
}

function stopAutomation() {
  if (!currentTab?.id) return;
  chrome.tabs.sendMessage(currentTab.id, { action: 'stopAutomation' });
  log('Stop signal sent', 'warn');
  resetRunUI();
}

function resetRunUI() {
  isRunning = false;
  el.btnRun.classList.remove('hidden');
  el.btnStop.classList.add('hidden');
  el.statusBadge.classList.remove('running');
  el.statusText.textContent = isOnWCMS ? 'Active' : 'Inactive';
}

// ====== Logging ======

function log(msg, level = 'info') {
  const entry = document.createElement('div');
  entry.className = `log-entry log-${level}`;
  const time = new Date().toLocaleTimeString('en-IN', { hour12: false });
  entry.textContent = `[${time}] ${msg}`;
  el.logContainer.appendChild(entry);
  el.logContainer.scrollTop = el.logContainer.scrollHeight;
}

// ====== Listen for messages from content script ======
chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === 'log') {
    log(msg.text, msg.level || 'info');
  }
  if (msg.type === 'automationDone') {
    log(`Automation complete: ${msg.filled}/${msg.total} rows filled`, 'success');
    resetRunUI();
  }
  if (msg.type === 'automationError') {
    log('Automation error: ' + msg.error, 'error');
    resetRunUI();
  }
});

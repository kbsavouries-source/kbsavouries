/**
 * Net Profit Calculator & Journal Entry Generator
 * Parses CSV/XLS/XLSX sales reports, computes costs, and generates journal vouchers
 */

(function() {
    'use strict';

    // ==========================================================================
    // State Management
    // ==========================================================================
    const state = {
        rawData: [],
        filteredData: [],
        skuVariants: [],
        dateRange: { min: null, max: null },
        activeSku: '',
        fromDate: '',
        toDate: '',
        costPerGram: 0.25,
        packingCost: 0,
        packingMode: 'per-packet', // 'per-packet' | 'lump-sum'
        isUnitlessSku: false,
        // Sync metadata
        salesRegisterLastSync: null,
        salesRegisterRowCount: 0,
        mergedFiles: []
    };

    // ==========================================================================
    // DOM Element References
    // ==========================================================================
    const elements = {
        // Upload
        dropzone: document.getElementById('dropzone'),
        dropzoneContent: document.getElementById('dropzoneContent'),
        dropzoneLoaded: document.getElementById('dropzoneLoaded'),
        fileInput: document.getElementById('fileInput'),
        browseBtn: document.getElementById('browseBtn'),
        clearFileBtn: document.getElementById('clearFileBtn'),
        loadedFilename: document.getElementById('loadedFilename'),
        fileMeta: document.getElementById('fileMeta'),
        statusSummary: document.getElementById('statusSummary'),
        rowsParsed: document.getElementById('rowsParsed'),
        dateSpan: document.getElementById('dateSpan'),

        // Controls
        controlsSection: document.getElementById('controlsSection'),
        skuFilter: document.getElementById('skuFilter'),
        fromDate: document.getElementById('fromDate'),
        toDate: document.getElementById('toDate'),
        costPerGram: document.getElementById('costPerGram'),
        packingCost: document.getElementById('packingCost'),
        packingHint: document.getElementById('packingHint'),
        perPacketMode: document.getElementById('perPacketMode'),
        lumpSumMode: document.getElementById('lumpSumMode'),
        unitlessBadge: document.getElementById('unitlessBadge'),

        // Summary
        summarySection: document.getElementById('summarySection'),
        summaryRow: document.getElementById('summaryRow'),
        cellFromDate: document.getElementById('cellFromDate'),
        cellToDate: document.getElementById('cellToDate'),
        cellTotalQty: document.getElementById('cellTotalQty'),
        cellCostPerGram: document.getElementById('cellCostPerGram'),
        cellTotalRMCost: document.getElementById('cellTotalRMCost'),
        cellPackingCost: document.getElementById('cellPackingCost'),
        cellTotalCost: document.getElementById('cellTotalCost'),
        cellTotalSale: document.getElementById('cellTotalSale'),
        cellNetProfit: document.getElementById('cellNetProfit'),
        paymentBreakdown: document.getElementById('paymentBreakdown'),
        cashSales: document.getElementById('cashSales'),
        upiSales: document.getElementById('upiSales'),
        totalSalesBreakdown: document.getElementById('totalSalesBreakdown'),

        // Journal
        journalSection: document.getElementById('journalSection'),
        splitPaymentsToggle: document.getElementById('splitPaymentsToggle'),
        // COGS Entry
        cogsDr: document.getElementById('cogsDr'),
        cogsCr: document.getElementById('cogsCr'),
        cogsNarration: document.getElementById('cogsNarration'),
        // Revenue Combined
        revCombinedDr: document.getElementById('revCombinedDr'),
        revCombinedCr: document.getElementById('revCombinedCr'),
        revCombinedNarration: document.getElementById('revCombinedNarration'),
        // Revenue Split
        revCashDr: document.getElementById('revCashDr'),
        revUpiDr: document.getElementById('revUpiDr'),
        revSplitCr: document.getElementById('revSplitCr'),
        revSplitNarration: document.getElementById('revSplitNarration'),
        // Views
        revenueCombinedView: document.getElementById('revenueCombinedView'),
        revenueSplitView: document.getElementById('revenueSplitView'),

        // Copy buttons
        copyButtons: document.querySelectorAll('.btn-copy'),

        // Analysis Section
        analysisSection: document.getElementById('analysisSection'),
        insightsStrip: document.getElementById('insightsStrip'),
        productPerformanceList: document.getElementById('productPerformanceList'),
        keyMetricsGrid: document.getElementById('keyMetricsGrid'),
        recommendationsList: document.getElementById('recommendationsList'),

        // Sync Panel
        syncPanel: document.getElementById('syncPanel'),
        syncStatus: document.getElementById('syncStatus'),
        importSalesRegisterBtn: document.getElementById('importSalesRegisterBtn'),
        mergeXlsBtn: document.getElementById('mergeXlsBtn'),
        mergeFileInput: document.getElementById('mergeFileInput'),
        clearAllDataBtn: document.getElementById('clearAllDataBtn'),
        syncInfo: document.getElementById('syncInfo'),
        srLastSync: document.getElementById('srLastSync'),
        mfCount: document.getElementById('mfCount')
    };

    // ==========================================================================
    // Utility Functions
    // ==========================================================================

    /**
     * Format number as Indian Rupee string
     */
    function formatCurrency(value) {
        const num = Number(value) || 0;
        return '₹' + num.toLocaleString('en-IN', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        });
    }

    /**
     * Format number with commas (Indian numbering)
     */
    function formatNumber(value) {
        const num = Number(value) || 0;
        return num.toLocaleString('en-IN');
    }

    /**
     * Convert YYYY-MM-DD to DD-MM-YYYY
     */
    function toDisplayDate(isoDate) {
        if (!isoDate) return '-';
        const parts = isoDate.split('-');
        if (parts.length === 3) {
            return `${parts[2]}-${parts[1]}-${parts[0]}`;
        }
        // Try parsing if already in different format
        const date = new Date(isoDate);
        if (!isNaN(date.getTime())) {
            const d = String(date.getDate()).padStart(2, '0');
            const m = String(date.getMonth() + 1).padStart(2, '0');
            const y = date.getFullYear();
            return `${d}-${m}-${y}`;
        }
        return isoDate;
    }

    /**
     * Convert DD-MM-YYYY to YYYY-MM-DD for comparison
     */
    function toIsoDate(displayDate) {
        if (!displayDate) return null;
        const parts = displayDate.split('-');
        if (parts.length === 3) {
            return `${parts[2]}-${parts[1]}-${parts[0]}`;
        }
        return displayDate;
    }

    /**
     * Compare two dates in DD-MM-YYYY format
     */
    function compareDates(date1, date2) {
        const d1 = toIsoDate(date1);
        const d2 = toIsoDate(date2);
        if (!d1 || !d2) return 0;
        return d1.localeCompare(d2);
    }

    /**
     * Show toast notification
     */
    function showToast(message, type = 'info') {
        // Create toast element
        const toast = document.createElement('div');
        toast.className = `toast toast-${type}`;
        toast.textContent = message;
        toast.style.cssText = `
            position: fixed;
            bottom: 24px;
            right: 24px;
            padding: 12px 20px;
            border-radius: 8px;
            color: white;
            font-weight: 500;
            z-index: 10000;
            animation: slideIn 0.3s ease;
            background: ${type === 'success' ? '#10b981' : type === 'error' ? '#ef4444' : '#3b82f6'};
        `;
        document.body.appendChild(toast);

        setTimeout(() => {
            toast.style.animation = 'slideOut 0.3s ease';
            setTimeout(() => toast.remove(), 300);
        }, 3000);
    }

    // Add toast animations if not present
    if (!document.getElementById('toast-styles')) {
        const style = document.createElement('style');
        style.id = 'toast-styles';
        style.textContent = `
            @keyframes slideIn { from { transform: translateX(100%); opacity: 0; } to { transform: translateX(0); opacity: 1; } }
            @keyframes slideOut { from { transform: translateX(0); opacity: 1; } to { transform: translateX(100%); opacity: 0; } }
        `;
        document.head.appendChild(style);
    }

    // ==========================================================================
    // CSV/XLSX Parsing with SheetJS
    // ==========================================================================

    /**
     * Parse file using SheetJS
     */
    async function parseFile(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = (e) => {
                try {
                    const data = new Uint8Array(e.target.result);
                    const workbook = XLSX.read(data, { type: 'array' });

                    // Use first sheet
                    const sheetName = workbook.SheetNames[0];
                    const worksheet = workbook.Sheets[sheetName];

                    // Convert to JSON with header row
                    const jsonData = XLSX.utils.sheet_to_json(worksheet, {
                        header: 1, // Get raw arrays
                        defval: '',
                        raw: false
                    });

                    resolve(jsonData);
                } catch (err) {
                    reject(err);
                }
            };
            reader.onerror = () => reject(new Error('Failed to read file'));
            reader.readAsArrayBuffer(file);
        });
    }

    /**
     * Normalize and validate parsed data
     */
    function normalizeData(rawRows) {
        if (!rawRows || rawRows.length < 2) return [];

        // Find header row (first non-empty row)
        let headerRow = null;
        let headerIndex = -1;
        for (let i = 0; i < rawRows.length; i++) {
            const row = rawRows[i];
            if (row && row.some(cell => cell && String(cell).trim())) {
                headerRow = row.map(cell => String(cell).trim());
                headerIndex = i;
                break;
            }
        }

        if (!headerRow) return [];

        // Map column indices
        const colMap = {};
        headerRow.forEach((header, idx) => {
            const normalized = header.toLowerCase().replace(/[^a-z0-9]/g, '');
            colMap[normalized] = idx;
        });

        // Required columns (flexible matching)
        const dateCol = findCol(colMap, ['date']);
        const productCol = findCol(colMap, ['productsku', 'product', 'sku', 'item']);
        const qtyCol = findCol(colMap, ['quantitysold', 'quantity', 'qty', 'unitssold']);
        const lineTotalCol = findCol(colMap, ['linetotal', 'linetotalrs', 'amount', 'total', 'linetotalinr']);
        const paymentCol = findCol(colMap, ['paymentmethod', 'payment', 'mode']);

        if (dateCol === -1 || productCol === -1 || qtyCol === -1 || lineTotalCol === -1) {
            console.warn('Missing required columns:', { dateCol, productCol, qtyCol, lineTotalCol });
            // Try to continue anyway
        }

        const results = [];
        const skuVariantSet = new Set();
        let minDate = null;
        let maxDate = null;

        for (let i = headerIndex + 1; i < rawRows.length; i++) {
            const row = rawRows[i];
            if (!row || !row.some(cell => cell && String(cell).trim())) continue;

            const dateVal = row[dateCol]?.toString().trim();
            const productVal = row[productCol]?.toString().trim();
            const qtyVal = row[qtyCol]?.toString().trim();
            const lineTotalVal = row[lineTotalCol]?.toString().trim();
            const paymentVal = paymentCol !== -1 ? row[paymentCol]?.toString().trim() : '';

            // Skip if missing required fields
            if (!dateVal || !productVal || !qtyVal || !lineTotalVal) continue;

            // Parse date (assume YYYY-MM-DD in CSV)
            const isoDate = parseDate(dateVal);
            if (!isoDate) continue;

            // Extract base product name and weight
            const { baseName, weightGrams, isUnitless } = parseProductSku(productVal);
            if (baseName) skuVariantSet.add(baseName);

            // Parse quantity (strip "Pkts", "Pieces", etc.)
            const numericQty = parseQuantity(qtyVal);

            // Parse line total
            const lineTotal = parseCurrency(lineTotalVal);

            // Track date range
            if (!minDate || isoDate < minDate) minDate = isoDate;
            if (!maxDate || isoDate > maxDate) maxDate = isoDate;

            results.push({
                isoDate,
                displayDate: toDisplayDate(isoDate),
                product: productVal,
                baseName,
                weightGrams,
                isUnitless,
                numericQty,
                lineTotal,
                paymentMethod: paymentVal.toUpperCase(),
                rowGrams: weightGrams ? numericQty * weightGrams : null
            });
        }

        state.skuVariants = Array.from(skuVariantSet).sort();
        state.dateRange = { min: minDate, max: maxDate };

        return results;
    }

    function findCol(colMap, possibleNames) {
        for (const name of possibleNames) {
            if (colMap[name] !== undefined) return colMap[name];
        }
        return -1;
    }

    /**
     * Parse date from various formats to YYYY-MM-DD
     */
    function parseDate(dateStr) {
        const str = dateStr.trim();

        // YYYY-MM-DD
        if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;

        // DD-MM-YYYY or DD/MM/YYYY
        let parts = str.split(/[-/]/);
        if (parts.length === 3) {
            const [d, m, y] = parts;
            if (y.length === 4 && d.length <= 2 && m.length <= 2) {
                return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
            }
            if (d.length === 4 && y.length <= 2) {
                return `${d}-${m.padStart(2, '0')}-${y.padStart(2, '0')}`;
            }
        }

        // Try Date parser
        const date = new Date(str);
        if (!isNaN(date.getTime())) {
            const y = date.getFullYear();
            const m = String(date.getMonth() + 1).padStart(2, '0');
            const d = String(date.getDate()).padStart(2, '0');
            return `${y}-${m}-${d}`;
        }

        return null;
    }

    /**
     * Parse Product/SKU to extract base name and weight
     * Examples:
     * "Poha Crunch - 50g" -> { baseName: "Poha Crunch", weightGrams: 50, isUnitless: false }
     * "Poha Crunch - 1 Kg" -> { baseName: "Poha Crunch", weightGrams: 1000, isUnitless: false }
     * "Rava Ladoo" -> { baseName: "Rava Ladoo", weightGrams: null, isUnitless: true }
     */
    function parseProductSku(productStr) {
        // Split on hyphen to get base name and potential weight
        const parts = productStr.split('-').map(p => p.trim());

        let baseName = parts[0];
        let weightGrams = null;
        let isUnitless = true;

        // Check last part for weight pattern
        if (parts.length > 1) {
            const lastPart = parts[parts.length - 1];
            const weightMatch = lastPart.match(/(\d+(?:\.\d+)?)\s*(kg|g)\b/i);

            if (weightMatch) {
                const value = parseFloat(weightMatch[1]);
                const unit = weightMatch[2].toLowerCase();

                if (unit === 'kg') {
                    weightGrams = value * 1000;
                } else {
                    weightGrams = value;
                }

                isUnitless = false;
                // Base name is everything before the weight part
                baseName = parts.slice(0, -1).join('-').trim();
            }
        }

        return { baseName, weightGrams, isUnitless };
    }

    /**
     * Parse quantity string like "10 Pkts", "6 Pieces" -> 10, 6
     */
    function parseQuantity(qtyStr) {
        const num = parseFloat(qtyStr);
        return isNaN(num) ? 0 : num;
    }

    /**
     * Parse currency string to number
     */
    function parseCurrency(str) {
        const num = parseFloat(str.replace(/[₹,\s]/g, ''));
        return isNaN(num) ? 0 : num;
    }

    // ==========================================================================
    // Filtering & Calculations
    // ==========================================================================

    /**
     * Apply filters and compute aggregates
     */
    function computeAggregates() {
        let data = state.rawData;

        // Filter by SKU
        if (state.activeSku) {
            data = data.filter(row => row.baseName === state.activeSku);
        }

        // Filter by date range
        const fromIso = state.fromDate ? toIsoDate(state.fromDate) : null;
        const toIso = state.toDate ? toIsoDate(state.toDate) : null;

        if (fromIso) {
            data = data.filter(row => row.isoDate >= fromIso);
        }
        if (toIso) {
            data = data.filter(row => row.isoDate <= toIso);
        }

        state.filteredData = data;

        if (data.length === 0) {
            return getEmptyAggregates();
        }

        // Check if active SKU is unitless
        const firstRow = data[0];
        state.isUnitlessSku = firstRow.isUnitless;

        // Aggregations
        const totalPackets = data.reduce((sum, row) => sum + row.numericQty, 0);
        const totalGrams = data.reduce((sum, row) => sum + (row.rowGrams || 0), 0);
        const totalSale = data.reduce((sum, row) => sum + row.lineTotal, 0);

        // Payment breakdown
        const cashSales = data
            .filter(row => row.paymentMethod === 'CASH')
            .reduce((sum, row) => sum + row.lineTotal, 0);
        const upiSales = data
            .filter(row => row.paymentMethod === 'UPI')
            .reduce((sum, row) => sum + row.lineTotal, 0);

        // Costs
        const costPerGram = state.costPerGram;
        const totalRMCost = totalGrams * costPerGram;

        let packingCost = 0;
        if (state.packingMode === 'per-packet') {
            packingCost = totalPackets * state.packingCost;
        } else {
            packingCost = state.packingCost;
        }

        const totalCost = totalRMCost + packingCost;
        const netProfit = totalSale - totalCost;

        // Date range for display
        const dates = data.map(r => r.displayDate).sort((a, b) => compareDates(a, b));
        const fromDate = dates[0] || '-';
        const toDate = dates[dates.length - 1] || '-';

        return {
            fromDate,
            toDate,
            totalPackets,
            totalGrams,
            totalSale,
            cashSales,
            upiSales,
            costPerGram,
            totalRMCost,
            packingCost,
            totalCost,
            netProfit
        };
    }

    function getEmptyAggregates() {
        return {
            fromDate: '-',
            toDate: '-',
            totalPackets: 0,
            totalGrams: 0,
            totalSale: 0,
            cashSales: 0,
            upiSales: 0,
            costPerGram: state.costPerGram,
            totalRMCost: 0,
            packingCost: 0,
            totalCost: 0,
            netProfit: 0
        };
    }

    // ==========================================================================
    // UI Updates
    // ==========================================================================

    function updateUI() {
        const agg = computeAggregates();

        // Update summary table
        elements.cellFromDate.textContent = agg.fromDate;
        elements.cellToDate.textContent = agg.toDate;
        elements.cellTotalQty.textContent = `${formatNumber(agg.totalGrams)} g (${formatNumber(agg.totalPackets)} pkts)`;
        elements.cellCostPerGram.textContent = formatCurrency(agg.costPerGram);
        elements.cellTotalRMCost.textContent = formatCurrency(agg.totalRMCost);
        elements.cellPackingCost.textContent = formatCurrency(agg.packingCost);
        elements.cellTotalCost.textContent = formatCurrency(agg.totalCost);
        elements.cellTotalSale.textContent = formatCurrency(agg.totalSale);

        // Net profit with color coding
        elements.cellNetProfit.textContent = formatCurrency(agg.netProfit);
        elements.cellNetProfit.classList.remove('positive', 'negative');
        if (agg.netProfit > 0) {
            elements.cellNetProfit.classList.add('positive');
        } else if (agg.netProfit < 0) {
            elements.cellNetProfit.classList.add('negative');
        }

        // Payment breakdown
        elements.cashSales.textContent = formatCurrency(agg.cashSales);
        elements.upiSales.textContent = formatCurrency(agg.upiSales);
        elements.totalSalesBreakdown.textContent = formatCurrency(agg.totalSale);

        // Update journal entries
        updateJournalEntries(agg);

        // Show/hide payment breakdown
        const hasPaymentData = agg.cashSales > 0 || agg.upiSales > 0;
        elements.paymentBreakdown.hidden = !hasPaymentData;

        // Update analysis section
        updateAnalysisSection();
    }

    function updateJournalEntries(agg) {
        // Use filter dates from controls for narration (not computed data dates)
        const period = `${state.fromDate} to ${state.toDate}`;

        // Entry 1: COGS
        elements.cogsDr.textContent = formatCurrency(agg.totalCost);
        elements.cogsCr.textContent = formatCurrency(agg.totalCost);
        elements.cogsNarration.textContent = `(Total Cost for the period - ${period})`;

        // Entry 2: Revenue (Combined)
        elements.revCombinedDr.textContent = formatCurrency(agg.totalSale);
        elements.revCombinedCr.textContent = formatCurrency(agg.totalSale);
        elements.revCombinedNarration.textContent = `(Total Revenue for the period - ${period})`;

        // Entry 2: Revenue (Split)
        elements.revCashDr.textContent = formatCurrency(agg.cashSales);
        elements.revUpiDr.textContent = formatCurrency(agg.upiSales);
        elements.revSplitCr.textContent = formatCurrency(agg.totalSale);
        elements.revSplitNarration.textContent = `(Total Revenue for the period - ${period})`;
    }

    function populateSkuFilter() {
        const select = elements.skuFilter;
        const currentValue = select.value;

        select.innerHTML = '<option value="">-- Select SKU --</option>';

        state.skuVariants.forEach(sku => {
            const option = document.createElement('option');
            option.value = sku;
            option.textContent = sku;
            select.appendChild(option);
        });

        // Restore selection if still valid
        if (currentValue && state.skuVariants.includes(currentValue)) {
            select.value = currentValue;
            state.activeSku = currentValue;
        } else if (state.skuVariants.includes('Poha Crunch')) {
            // Default to Poha Crunch if present
            select.value = 'Poha Crunch';
            state.activeSku = 'Poha Crunch';
        } else if (state.skuVariants.length > 0) {
            select.value = state.skuVariants[0];
            state.activeSku = state.skuVariants[0];
        } else {
            state.activeSku = '';
        }
    }

    function updateDateInputs() {
        if (state.dateRange.min && state.dateRange.max) {
            const minDisplay = toDisplayDate(state.dateRange.min);
            const maxDisplay = toDisplayDate(state.dateRange.max);

            elements.fromDate.value = minDisplay;
            elements.toDate.value = maxDisplay;

            // Set min/max attributes for validation
            elements.fromDate.min = minDisplay;
            elements.fromDate.max = maxDisplay;
            elements.toDate.min = minDisplay;
            elements.toDate.max = maxDisplay;

            // Update state if not already set
            if (!state.fromDate) state.fromDate = minDisplay;
            if (!state.toDate) state.toDate = maxDisplay;
        }
    }

    function updatePackingHint() {
        if (state.packingMode === 'per-packet') {
            elements.packingHint.textContent = state.isUnitlessSku ? 'Per piece/packet rate' : 'Per packet rate';
        } else {
            elements.packingHint.textContent = 'Fixed lump sum for period';
        }
    }

    function updateUnitlessBadge() {
        elements.unitlessBadge.hidden = !state.isUnitlessSku;
        if (state.isUnitlessSku) {
            elements.costPerGram.parentElement.hidden = true; // Hide cost per gram for unitless
        } else {
            elements.costPerGram.parentElement.hidden = false;
        }
        updatePackingHint();
    }

    function showLoadedFile(fileName, rowCount) {
        elements.dropzoneContent.hidden = true;
        elements.dropzoneLoaded.hidden = false;
        elements.loadedFilename.textContent = fileName;
        elements.fileMeta.textContent = `${rowCount} rows parsed`;

        elements.statusSummary.hidden = false;
        elements.rowsParsed.textContent = rowCount;
        elements.dateSpan.textContent = state.dateRange.min && state.dateRange.max
            ? `${toDisplayDate(state.dateRange.min)} to ${toDisplayDate(state.dateRange.max)}`
            : '-';

        elements.controlsSection.hidden = false;
        elements.summarySection.hidden = false;
        elements.journalSection.hidden = false;

        populateSkuFilter();
        updateDateInputs();
        updateUnitlessBadge();
        updateUI();
    }

    function clearFile() {
        state.rawData = [];
        state.filteredData = [];
        state.skuVariants = [];
        state.dateRange = { min: null, max: null };
        state.activeSku = '';
        state.fromDate = '';
        state.toDate = '';

        elements.dropzoneContent.hidden = false;
        elements.dropzoneLoaded.hidden = true;
        elements.statusSummary.hidden = true;
        elements.controlsSection.hidden = true;
        elements.summarySection.hidden = true;
        elements.journalSection.hidden = true;
        elements.fileInput.value = '';
    }

    // ==========================================================================
    // LocalStorage Persistence
    // ==========================================================================

    const STORAGE_KEYS = {
        costPerGram: 'netProfit_costPerGram',
        packingCost: 'netProfit_packingCost',
        packingMode: 'netProfit_packingMode'
    };

    function loadFromStorage() {
        const savedCost = localStorage.getItem(STORAGE_KEYS.costPerGram);
        const savedPacking = localStorage.getItem(STORAGE_KEYS.packingCost);
        const savedMode = localStorage.getItem(STORAGE_KEYS.packingMode);

        if (savedCost !== null) {
            state.costPerGram = parseFloat(savedCost);
            elements.costPerGram.value = state.costPerGram;
        }
        if (savedPacking !== null) {
            state.packingCost = parseFloat(savedPacking);
            elements.packingCost.value = state.packingCost;
        }
        if (savedMode) {
            state.packingMode = savedMode;
            setPackingModeUI(savedMode);
        }
    }

    function saveToStorage() {
        localStorage.setItem(STORAGE_KEYS.costPerGram, state.costPerGram.toString());
        localStorage.setItem(STORAGE_KEYS.packingCost, state.packingCost.toString());
        localStorage.setItem(STORAGE_KEYS.packingMode, state.packingMode);
    }

    function setPackingModeUI(mode) {
        state.packingMode = mode;
        elements.perPacketMode.classList.toggle('active', mode === 'per-packet');
        elements.lumpSumMode.classList.toggle('active', mode === 'lump-sum');
        updatePackingHint();
        saveToStorage();
        updateUI();
    }

    // ==========================================================================
    // Clipboard Copy
    // ==========================================================================

    async function copyJournalEntry(entryId) {
        const entry = document.getElementById(entryId);
        if (!entry) return;

        let text = '';

        if (entryId === 'entryCOGS') {
            text = `Entry 1: Cost of Goods Sold (COGS)\n`;
            text += `COGS\t\tDr\t${elements.cogsDr.textContent}\n`;
            text += `\tFinished Inventory\tCr\t${elements.cogsCr.textContent}\n`;
            text += `${elements.cogsNarration.textContent}\n`;
        } else if (entryId === 'entryRevenue') {
            const isSplit = elements.revenueSplitView.classList.contains('visible');
            text = `Entry 2: Sales Revenue\n`;

            if (isSplit) {
                text += `Cash\t\tDr\t${elements.revCashDr.textContent}\n`;
                text += `UPI\t\tDr\t${elements.revUpiDr.textContent}\n`;
                text += `\tRevenue\tCr\t${elements.revSplitCr.textContent}\n`;
            } else {
                text += `Cash / UPI\tDr\t${elements.revCombinedDr.textContent}\n`;
                text += `\tRevenue\tCr\t${elements.revCombinedCr.textContent}\n`;
            }
            text += isSplit ? elements.revSplitNarration.textContent : elements.revCombinedNarration.textContent;
        }

        try {
            await navigator.clipboard.writeText(text);
            showToast('Journal entry copied to clipboard!', 'success');

            // Visual feedback on button
            const btn = entry.querySelector('.btn-copy');
            if (btn) {
                btn.classList.add('copied');
                btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg> Copied!`;
                setTimeout(() => {
                    btn.classList.remove('copied');
                    btn.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg> Copy`;
                }, 2000);
            }
        } catch (err) {
            showToast('Failed to copy. Please try again.', 'error');
        }
    }

    // ==========================================================================
    // Event Handlers
    // ==========================================================================

    function handleFileSelect(file) {
        if (!file) return;

        // Validate file type
        const validTypes = ['.csv', '.xls', '.xlsx'];
        const ext = '.' + file.name.split('.').pop().toLowerCase();
        if (!validTypes.includes(ext)) {
            showToast('Invalid file type. Please upload .csv, .xls, or .xlsx', 'error');
            return;
        }

        elements.dropzone.classList.add('drag-over');

        parseFile(file)
            .then(rawRows => {
                const normalized = normalizeData(rawRows);
                if (normalized.length === 0) {
                    showToast('No valid data found in file. Check column headers.', 'error');
                    return;
                }

                state.rawData = normalized;
                showLoadedFile(file.name, normalized.length);
                showToast(`Loaded ${normalized.length} rows successfully`, 'success');
            })
            .catch(err => {
                console.error('Parse error:', err);
                showToast('Failed to parse file: ' + err.message, 'error');
            })
            .finally(() => {
                elements.dropzone.classList.remove('drag-over');
            });
    }

    function initEventListeners() {
        // Dropzone events
        elements.dropzone.addEventListener('click', (e) => {
            if (e.target === elements.dropzone || e.target.closest('.dropzone-content')) {
                elements.fileInput.click();
            }
        });

        elements.browseBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            elements.fileInput.click();
        });

        elements.fileInput.addEventListener('change', (e) => {
            if (e.target.files[0]) {
                handleFileSelect(e.target.files[0]);
            }
        });

        elements.clearFileBtn.addEventListener('click', () => {
            clearFile();
        });

        // Drag and drop
        ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
            elements.dropzone.addEventListener(eventName, (e) => {
                e.preventDefault();
                e.stopPropagation();
            }, false);
        });

        ['dragenter', 'dragover'].forEach(eventName => {
            elements.dropzone.addEventListener(eventName, () => {
                elements.dropzone.classList.add('drag-over');
            }, false);
        });

        ['dragleave', 'drop'].forEach(eventName => {
            elements.dropzone.addEventListener(eventName, () => {
                elements.dropzone.classList.remove('drag-over');
            }, false);
        });

        elements.dropzone.addEventListener('drop', (e) => {
            const file = e.dataTransfer.files[0];
            if (file) handleFileSelect(file);
        }, false);

        // SKU Filter
        elements.skuFilter.addEventListener('change', (e) => {
            state.activeSku = e.target.value;
            updateDateInputs(); // Reset dates to full range for new SKU
            state.fromDate = elements.fromDate.value;
            state.toDate = elements.toDate.value;
            updateUnitlessBadge();
            updateUI();
        });

        // Date filters
        elements.fromDate.addEventListener('change', (e) => {
            state.fromDate = e.target.value;
            // Ensure from <= to
            if (state.toDate && compareDates(state.fromDate, state.toDate) > 0) {
                state.toDate = state.fromDate;
                elements.toDate.value = state.toDate;
            }
            updateUI();
        });

        elements.toDate.addEventListener('change', (e) => {
            state.toDate = e.target.value;
            // Ensure to >= from
            if (state.fromDate && compareDates(state.toDate, state.fromDate) < 0) {
                state.fromDate = state.toDate;
                elements.fromDate.value = state.fromDate;
            }
            updateUI();
        });

        // Cost per gram
        elements.costPerGram.addEventListener('input', (e) => {
            state.costPerGram = parseFloat(e.target.value) || 0;
            saveToStorage();
            updateUI();
        });

        // Packing cost
        elements.packingCost.addEventListener('input', (e) => {
            state.packingCost = parseFloat(e.target.value) || 0;
            saveToStorage();
            updateUI();
        });

        // Packing mode toggle
        elements.perPacketMode.addEventListener('click', () => setPackingModeUI('per-packet'));
        elements.lumpSumMode.addEventListener('click', () => setPackingModeUI('lump-sum'));

        // Split payments toggle
        elements.splitPaymentsToggle.addEventListener('change', (e) => {
            const isSplit = e.target.checked;
            elements.revenueCombinedView.classList.toggle('hidden', isSplit);
            elements.revenueSplitView.classList.toggle('visible', isSplit);
        });

        // Copy buttons
        elements.copyButtons.forEach(btn => {
            btn.addEventListener('click', () => {
                const target = btn.dataset.target;
                copyJournalEntry(target);
            });
        });

        // Sync Panel: Import from Sales Register
        if (elements.importSalesRegisterBtn) {
            elements.importSalesRegisterBtn.addEventListener('click', importFromSalesRegister);
        }

        // Sync Panel: Merge Additional XLS/CSV
        if (elements.mergeXlsBtn) {
            elements.mergeXlsBtn.addEventListener('click', (e) => {
                // Only trigger file input if not clicking the hidden input itself
                if (e.target !== elements.mergeFileInput) {
                    elements.mergeFileInput.click();
                }
            });
        }

        if (elements.mergeFileInput) {
            elements.mergeFileInput.addEventListener('change', (e) => {
                if (e.target.files[0]) {
                    handleMergeFileSelect(e.target.files[0]);
                }
            });
        }

        // Sync Panel: Clear All Data
        if (elements.clearAllDataBtn) {
            elements.clearAllDataBtn.addEventListener('click', clearAllData);
        }
    }

    // ==========================================================================
    // Initialization
    // ==========================================================================

    function init() {
        loadFromStorage();
        loadSyncMetadata();
        initEventListeners();
        // Set initial packing hint
        updatePackingHint();
        // Update current date display
        updateCurrentDateDisplay();
    }

    function updateCurrentDateDisplay() {
        const dateEl = document.getElementById('current-date');
        if (dateEl) {
            const now = new Date();
            const options = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
            dateEl.textContent = now.toLocaleDateString('en-IN', options);
        }
    }

    // ==========================================================================
    // Export Function
    // ==========================================================================

    function exportData() {
        if (state.rawData.length === 0) {
            showToast('No data to export', 'error');
            return;
        }

        const agg = computeAggregates();
        const exportObj = {
            exportDate: new Date().toISOString(),
            filters: {
                sku: state.activeSku,
                fromDate: state.fromDate,
                toDate: state.toDate,
                costPerGram: state.costPerGram,
                packingCost: state.packingCost,
                packingMode: state.packingMode
            },
            summary: {
                fromDate: agg.fromDate,
                toDate: agg.toDate,
                totalPacketsSold: agg.totalPackets,
                totalGramsSold: agg.totalGrams,
                costPerGram: agg.costPerGram,
                totalRMCost: agg.totalRMCost,
                packingCost: agg.packingCost,
                totalCost: agg.totalCost,
                totalSale: agg.totalSale,
                netProfit: agg.netProfit,
                cashSales: agg.cashSales,
                upiSales: agg.upiSales
            },
            journalEntries: {
                cogs: {
                    debit: { account: 'COGS', amount: agg.totalCost },
                    credit: { account: 'Finished Inventory', amount: agg.totalCost },
                    narration: `(Total Cost for the period - ${agg.fromDate} to ${agg.toDate})`
                },
                revenue: {
                    combined: {
                        debit: { account: 'Cash / UPI', amount: agg.totalSale },
                        credit: { account: 'Revenue', amount: agg.totalSale },
                        narration: `(Total Revenue for the period - ${agg.fromDate} to ${agg.toDate})`
                    },
                    split: {
                        debit: [
                            { account: 'Cash', amount: agg.cashSales },
                            { account: 'UPI', amount: agg.upiSales }
                        ],
                        credit: { account: 'Revenue', amount: agg.totalSale },
                        narration: `(Total Revenue for the period - ${agg.fromDate} to ${agg.toDate})`
                    }
                }
            },
            rawData: state.filteredData.map(row => ({
                date: row.displayDate,
                product: row.product,
                baseName: row.baseName,
                weightGrams: row.weightGrams,
                quantity: row.numericQty,
                lineTotal: row.lineTotal,
                paymentMethod: row.paymentMethod
            }))
        };

        const blob = new Blob([JSON.stringify(exportObj, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `sales-analysis-${state.activeSku || 'all'}-${state.fromDate}-to-${state.toDate}.json`;
        a.click();
        URL.revokeObjectURL(url);

        showToast('Data exported successfully!', 'success');
    }

    // Expose for backup button
    window.salesAnalysisExport = exportData;
    window.exportSalesAnalysisData = exportData;

    // ==========================================================================
    // Sales Analysis & Insights
    // ==========================================================================

    /**
     * Compute product-level performance metrics
     */
    function computeProductPerformance() {
        // Group by baseName across ALL raw data (not filtered) for cross-product comparison
        const grouped = new Map();

        state.rawData.forEach(row => {
            const key = row.baseName;
            if (!grouped.has(key)) {
                grouped.set(key, {
                    baseName: key,
                    isUnitless: row.isUnitless,
                    totalPackets: 0,
                    totalGrams: 0,
                    totalSale: 0,
                    totalCost: 0,
                    cashSales: 0,
                    upiSales: 0,
                    dates: new Set()
                });
            }
            const g = grouped.get(key);
            g.totalPackets += row.numericQty;
            g.totalGrams += row.rowGrams || 0;
            g.totalSale += row.lineTotal;
            if (row.paymentMethod === 'CASH') g.cashSales += row.lineTotal;
            if (row.paymentMethod === 'UPI') g.upiSales += row.lineTotal;
            g.dates.add(row.isoDate);
        });

        // Calculate costs and margins per product
        const results = [];
        grouped.forEach(g => {
            const costPerGram = state.costPerGram;
            const rmCost = g.totalGrams * costPerGram;
            let packingCost = 0;
            if (state.packingMode === 'per-packet') {
                packingCost = g.totalPackets * state.packingCost;
            } else {
                // Distribute lump sum proportionally by sale
                const totalSaleAll = Array.from(grouped.values()).reduce((s, x) => s + x.totalSale, 0);
                packingCost = totalSaleAll > 0 ? (g.totalSale / totalSaleAll) * state.packingCost : 0;
            }
            g.totalCost = rmCost + packingCost;
            g.netProfit = g.totalSale - g.totalCost;
            g.marginPct = g.totalSale > 0 ? (g.netProfit / g.totalSale) * 100 : 0;
            g.dateCount = g.dates.size;
            results.push(g);
        });

        // Sort by net profit descending
        results.sort((a, b) => b.netProfit - a.netProfit);
        return results;
    }

    /**
     * Compute daily trend data
     */
    function computeDailyTrend() {
        const dailyMap = new Map();

        state.filteredData.forEach(row => {
            const date = row.displayDate;
            if (!dailyMap.has(date)) {
                dailyMap.set(date, { date, sale: 0, packets: 0, cost: 0 });
            }
            const d = dailyMap.get(date);
            d.sale += row.lineTotal;
            d.packets += row.numericQty;
            const rowGrams = row.rowGrams || 0;
            d.cost += rowGrams * state.costPerGram + (state.packingMode === 'per-packet' ? row.numericQty * state.packingCost : 0);
        });

        // Sort by date
        const sorted = Array.from(dailyMap.values()).sort((a, b) => compareDates(a.date, b.date));
        return sorted;
    }

    /**
     * Generate key insights pills
     */
    function generateInsights(agg, productPerf, dailyTrend) {
        const insights = [];

        // 1. Net Profit Status
        if (agg.netProfit > 0) {
            insights.push({
                type: 'success',
                icon: 'M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z',
                label: 'Profitable Period',
                value: formatCurrency(agg.netProfit)
            });
        } else if (agg.netProfit < 0) {
            insights.push({
                type: 'danger',
                icon: 'M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z',
                label: 'Loss Making',
                value: formatCurrency(agg.netProfit)
            });
        }

        // 2. Best Product
        if (productPerf.length > 0) {
            const best = productPerf[0];
            insights.push({
                type: 'success',
                icon: 'M13 7h8m0 0v8m0-8l-8 8-4-4-6 6',
                label: 'Top Product',
                value: best.baseName
            });
        }

        // 3. Margin Health
        const overallMargin = agg.totalSale > 0 ? (agg.netProfit / agg.totalSale) * 100 : 0;
        if (overallMargin >= 30) {
            insights.push({
                type: 'success',
                icon: 'M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z',
                label: 'Healthy Margin',
                value: `${overallMargin.toFixed(1)}%`
            });
        } else if (overallMargin >= 15) {
            insights.push({
                type: 'warning',
                icon: 'M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z',
                label: 'Moderate Margin',
                value: `${overallMargin.toFixed(1)}%`
            });
        } else if (overallMargin >= 0) {
            insights.push({
                type: 'warning',
                icon: 'M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z',
                label: 'Thin Margin',
                value: `${overallMargin.toFixed(1)}%`
            });
        } else {
            insights.push({
                type: 'danger',
                icon: 'M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z',
                label: 'Negative Margin',
                value: `${overallMargin.toFixed(1)}%`
            });
        }

        // 4. Payment Mix Insight
        const totalPayment = agg.cashSales + agg.upiSales;
        if (totalPayment > 0) {
            const cashPct = (agg.cashSales / totalPayment) * 100;
            if (cashPct > 70) {
                insights.push({
                    type: 'info',
                    icon: 'M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3-.895 3-2-.895-2-3-2zm0 2c.827 0 1.5.673 1.5 1.5S12.827 13 12 13s-1.5-.673-1.5-1.5S11.173 10 12 10z',
                    label: 'Cash Heavy',
                    value: `${cashPct.toFixed(0)}% Cash`
                });
            } else if (cashPct < 30) {
                insights.push({
                    type: 'info',
                    icon: 'M13 10V3L4 14h7v7l9-11h-7z',
                    label: 'Digital First',
                    value: `${(100 - cashPct).toFixed(0)}% UPI`
                });
            }
        }

        // 5. Trend Direction
        if (dailyTrend.length >= 3) {
            const recent = dailyTrend.slice(-3);
            const older = dailyTrend.slice(0, 3);
            const recentAvg = recent.reduce((s, d) => s + d.sale, 0) / recent.length;
            const olderAvg = older.reduce((s, d) => s + d.sale, 0) / older.length;
            const change = olderAvg > 0 ? ((recentAvg - olderAvg) / olderAvg) * 100 : 0;

            if (change > 15) {
                insights.push({
                    type: 'success',
                    icon: 'M5 10l7-7m0 0l7 7m-7-7v18',
                    label: 'Growing Trend',
                    value: `+${change.toFixed(0)}%`
                });
            } else if (change < -15) {
                insights.push({
                    type: 'danger',
                    icon: 'M19 14l-7 7m0 0l-7-7m7 7V3',
                    label: 'Declining Trend',
                    value: `${change.toFixed(0)}%`
                });
            } else {
                insights.push({
                    type: 'neutral',
                    icon: 'M5 12h14',
                    label: 'Stable Trend',
                    value: `${change > 0 ? '+' : ''}${change.toFixed(0)}%`
                });
            }
        }

        return insights;
    }

    /**
     * Render insights strip
     */
    function renderInsightsStrip(insights) {
        elements.insightsStrip.innerHTML = insights.map((insight, i) => `
            <div class="insight-pill ${insight.type}" style="animation-delay: ${i * 0.05}s;">
                <svg class="insight-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="${insight.icon}" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
                <span class="insight-label">${insight.label}</span>
                <span class="insight-value">${insight.value}</span>
            </div>
        `).join('');
    }

    /**
     * Render product performance list
     */
    function renderProductPerformance(products) {
        const top5 = products.slice(0, 5);
        if (top5.length === 0) {
            elements.productPerformanceList.innerHTML = '<p class="empty-state">No product data available</p>';
            return;
        }

        elements.productPerformanceList.innerHTML = top5.map((p, i) => {
            const rank = i + 1;
            return `
                <div class="performance-item" style="animation-delay: ${i * 0.05}s;">
                    <div class="performance-rank rank-${rank}">${rank}</div>
                    <div class="performance-info">
                        <div class="performance-name">${escapeHtml(p.baseName)}</div>
                        <div class="performance-sub">
                            <span>${formatNumber(p.totalPackets)} pkts</span>
                            <span>${formatNumber(p.totalGrams)}g</span>
                            ${p.isUnitless ? '<span class="unitless-tag">unitless</span>' : ''}
                        </div>
                    </div>
                    <div class="performance-metrics">
                        <div class="perf-margin ${p.netProfit >= 0 ? 'positive' : 'negative'}">
                            ${p.netProfit >= 0 ? '+' : ''}${p.marginPct.toFixed(1)}%
                        </div>
                        <div class="perf-revenue">${formatCurrency(p.totalSale)}</div>
                    </div>
                </div>
            `;
        }).join('');
    }

    /**
     * Render key metrics grid
     */
    function renderKeyMetrics(agg, productPerf, dailyTrend) {
        const overallMargin = agg.totalSale > 0 ? (agg.netProfit / agg.totalSale) * 100 : 0;
        const avgDailySale = dailyTrend.length > 0 ? agg.totalSale / dailyTrend.length : 0;
        const bestProduct = productPerf[0]?.baseName || '-';
        const productCount = productPerf.length;

        const metrics = [
            { label: 'Net Profit', value: formatCurrency(agg.netProfit), delta: `${overallMargin.toFixed(1)}% margin`, deltaType: agg.netProfit >= 0 ? 'positive' : 'negative', color: 'var(--accent-primary)' },
            { label: 'Total Revenue', value: formatCurrency(agg.totalSale), delta: `${formatNumber(dailyTrend.length)} days`, deltaType: 'neutral', color: 'var(--accent-coral)' },
            { label: 'Avg Daily Sale', value: formatCurrency(avgDailySale), delta: productPerf.length > 0 ? `${productPerf[0].marginPct.toFixed(1)}% best margin` : '', deltaType: 'neutral', color: 'var(--accent-amber)' },
            { label: 'Active Products', value: productCount.toString(), delta: bestProduct, deltaType: 'neutral', color: 'var(--color-success)' },
            { label: 'RM Cost / g', value: formatCurrency(state.costPerGram), delta: `RM Cost: ${formatCurrency(agg.totalRMCost)}`, deltaType: 'neutral', color: '#8b5cf6' },
            { label: 'Packing Cost', value: formatCurrency(agg.packingCost), delta: state.packingMode === 'per-packet' ? `@ ${formatCurrency(state.packingCost)}/pkt` : 'Lump sum', deltaType: 'neutral', color: '#ec4899' },
            { label: 'Cash Sales', value: formatCurrency(agg.cashSales), delta: agg.totalSale > 0 ? `${((agg.cashSales/agg.totalSale)*100).toFixed(0)}%` : '0%', deltaType: 'neutral', color: 'var(--accent-primary)' },
            { label: 'UPI Sales', value: formatCurrency(agg.upiSales), delta: agg.totalSale > 0 ? `${((agg.upiSales/agg.totalSale)*100).toFixed(0)}%` : '0%', deltaType: 'neutral', color: 'var(--color-success)' }
        ];

        elements.keyMetricsGrid.innerHTML = metrics.map((m, i) => `
            <div class="metric-tile" style="--tile-color: ${m.color}; animation-delay: ${i * 0.03}s;">
                <div class="metric-label">${m.label}</div>
                <div class="metric-value">${m.value}</div>
                ${m.delta ? `<div class="metric-delta ${m.deltaType}">${m.deltaType !== 'neutral' ? (m.deltaType === 'positive' ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M5 10l7-7m0 0l7 7m-7-7v18" stroke-linecap="round"/></svg>' : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M19 14l-7 7m0 0l-7-7m7 7V3" stroke-linecap="round"/></svg>') : ''}<span>${m.delta}</span></div>` : ''}
            </div>
        `).join('');
    }

    /**
     * Generate actionable recommendations
     */
    function generateRecommendations(agg, productPerf, dailyTrend) {
        const recommendations = [];

        // 1. Margin-based
        const overallMargin = agg.totalSale > 0 ? (agg.netProfit / agg.totalSale) * 100 : 0;
        if (overallMargin < 15) {
            recommendations.push({
                type: 'critical',
                icon: 'M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z',
                title: 'Margin Below 15% — Review Cost Structure',
                desc: `Current margin is ${overallMargin.toFixed(1)}%. Consider negotiating raw material rates, optimizing pack sizes, or reducing packing cost per unit.`,
                action: 'Review RM cost & pack sizes'
            });
        } else if (overallMargin < 25) {
            recommendations.push({
                type: 'warning',
                icon: 'M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z',
                title: 'Moderate Margin — Room to Optimize',
                desc: `Margin at ${overallMargin.toFixed(1)}%. Small cost reductions or price adjustments could significantly improve profitability.`,
                action: 'Analyze cost per SKU'
            });
        }

        // 2. Product concentration
        if (productPerf.length > 0) {
            const topProduct = productPerf[0];
            const topShare = agg.totalSale > 0 ? (topProduct.totalSale / agg.totalSale) * 100 : 0;
            if (topShare > 60) {
                recommendations.push({
                    type: 'warning',
                    icon: 'M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z',
                    title: `High Concentration: ${topProduct.baseName} is ${topShare.toFixed(0)}% of Revenue`,
                    desc: `Over-reliance on one product creates risk. Diversify by promoting other SKUs or launching new variants.`,
                    action: 'Boost secondary SKUs'
                });
            }
        }

        // 3. Loss-making products
        const lossProducts = productPerf.filter(p => p.netProfit < 0);
        if (lossProducts.length > 0) {
            recommendations.push({
                type: 'critical',
                icon: 'M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z',
                title: `${lossProducts.length} Product(s) Running at a Loss`,
                desc: lossProducts.map(p => `${p.baseName}: ${formatCurrency(p.netProfit)} (${p.marginPct.toFixed(1)}%)`).join('; '),
                action: 'Reprice or discontinue'
            });
        }

        // 4. Payment mix
        const totalPayment = agg.cashSales + agg.upiSales;
        if (totalPayment > 0) {
            const cashPct = (agg.cashSales / totalPayment) * 100;
            if (cashPct > 80) {
                recommendations.push({
                    type: 'info',
                    icon: 'M13 10V3L4 14h7v7l9-11h-7z',
                    title: 'High Cash Dependency — Encourage Digital Payments',
                    desc: `${cashPct.toFixed(0)}% cash sales. Offer UPI incentives (small discount, loyalty points) to reduce cash handling risk and improve traceability.`,
                    action: 'Promote UPI adoption'
                });
            } else if (cashPct < 20) {
                recommendations.push({
                    type: 'info',
                    icon: 'M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3-.895 3-2-.895-2-3-2zm0 2c.827 0 1.5.673 1.5 1.5S12.827 13 12 13s-1.5-.673-1.5-1.5S11.173 10 12 10z',
                    title: 'Strong Digital Adoption — Leverage for Analytics',
                    desc: `${(100-cashPct).toFixed(0)}% UPI. Digital trail enables better customer insights, targeted promotions, and easier reconciliation.`,
                    action: 'Build customer profiles'
                });
            }
        }

        // 5. Trend-based
        if (dailyTrend.length >= 5) {
            const recent7 = dailyTrend.slice(-7);
            const prior7 = dailyTrend.slice(-14, -7);
            const recentAvg = recent7.reduce((s, d) => s + d.sale, 0) / recent7.length;
            const priorAvg = prior7.length > 0 ? prior7.reduce((s, d) => s + d.sale, 0) / prior7.length : recentAvg;
            const trendChange = priorAvg > 0 ? ((recentAvg - priorAvg) / priorAvg) * 100 : 0;

            if (trendChange < -20) {
                recommendations.push({
                    type: 'critical',
                    icon: 'M19 14l-7 7m0 0l-7-7m7 7V3',
                    title: 'Sales Declining Sharply — Investigate Immediately',
                    desc: `Last 7 days avg: ${formatCurrency(recentAvg)} vs prior: ${formatCurrency(priorAvg)} (${trendChange.toFixed(1)}%). Check for stockouts, competitor activity, or seasonal dip.`,
                    action: 'Root cause analysis'
                });
            } else if (trendChange > 20) {
                recommendations.push({
                    type: 'success',
                    icon: 'M5 10l7-7m0 0l7 7m-7-7v18',
                    title: 'Strong Growth Momentum — Scale What Works',
                    desc: `Sales up ${trendChange.toFixed(1)}% week-over-week. Identify drivers (promotions, seasonality, new customers) and double down.`,
                    action: 'Replicate success factors'
                });
            }
        }

        // 6. Packing cost optimization
        if (state.packingMode === 'per-packet' && state.packingCost > 0) {
            const packingPerPacket = state.packingCost;
            const avgSalePerPacket = agg.totalPackets > 0 ? agg.totalSale / agg.totalPackets : 0;
            const packingPct = avgSalePerPacket > 0 ? (packingPerPacket / avgSalePerPacket) * 100 : 0;
            if (packingPct > 10) {
                recommendations.push({
                    type: 'warning',
                    icon: 'M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z',
                    title: `Packing Cost High at ${packingPct.toFixed(1)}% of Avg Sale/Packet`,
                    desc: `Packing cost per packet (${formatCurrency(packingPerPacket)}) is ${packingPct.toFixed(1)}% of average revenue per packet. Explore bulk packaging or supplier renegotiation.`,
                    action: 'Optimize packaging'
                });
            }
        }

        return recommendations;
    }

    /**
     * Render recommendations
     */
    function renderRecommendations(recommendations) {
        if (recommendations.length === 0) {
            elements.recommendationsList.innerHTML = `
                <div class="recommendation" style="border-left-color: var(--success); --rec-color: var(--success); --rec-bg: rgba(22, 163, 74, 0.1);">
                    <div class="rec-icon">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
                    </div>
                    <div class="rec-content">
                        <div class="rec-title">All Looks Good!</div>
                        <div class="rec-desc">No critical issues detected. Keep monitoring trends and maintain current performance.</div>
                        <div class="rec-action">Continue current strategy</div>
                    </div>
                </div>
            `;
            return;
        }

        const typeConfig = {
            critical: { color: 'var(--danger)', bg: 'rgba(220, 38, 38, 0.1)', icon: 'M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z' },
            warning: { color: 'var(--color-warning)', bg: 'rgba(245, 158, 11, 0.1)', icon: 'M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z' },
            info: { color: '#3b82f6', bg: 'rgba(59, 130, 246, 0.1)', icon: 'M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z' },
            success: { color: 'var(--success)', bg: 'rgba(22, 163, 74, 0.1)', icon: 'M5 10l7-7m0 0l7 7m-7-7v18' }
        };

        elements.recommendationsList.innerHTML = recommendations.map((rec, i) => {
            const config = typeConfig[rec.type] || typeConfig.warning;
            return `
                <div class="recommendation" style="--rec-color: ${config.color}; --rec-bg: ${config.bg};" style="animation-delay: ${i * 0.05}s;">
                    <div class="rec-icon">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="${rec.icon}" stroke-linecap="round" stroke-linejoin="round"/></svg>
                    </div>
                    <div class="rec-content">
                        <div class="rec-title">${escapeHtml(rec.title)}</div>
                        <div class="rec-desc">${escapeHtml(rec.desc)}</div>
                        <div class="rec-action">${escapeHtml(rec.action)}</div>
                    </div>
                </div>
            `;
        }).join('');
    }

    /**
     * Update entire analysis section
     */
    function updateAnalysisSection() {
        if (state.rawData.length === 0) {
            elements.analysisSection.hidden = true;
            return;
        }

        const agg = computeAggregates();
        const productPerf = computeProductPerformance();
        const dailyTrend = computeDailyTrend();
        const insights = generateInsights(agg, productPerf, dailyTrend);
        const recommendations = generateRecommendations(agg, productPerf, dailyTrend);

        renderInsightsStrip(insights);
        renderProductPerformance(productPerf);
        renderKeyMetrics(agg, productPerf, dailyTrend);
        renderRecommendations(recommendations);

        elements.analysisSection.hidden = false;
    }

    // ==========================================================================
    // Data Source Sync (Sales Register + XLS Merge)
    // ==========================================================================

    const SYNC_STORAGE_KEY = 'netProfit_salesRegisterSync';
    const MERGE_STORAGE_KEY = 'netProfit_mergedFiles';

    /**
     * Load sync metadata from localStorage
     */
    function loadSyncMetadata() {
        const syncData = localStorage.getItem(SYNC_STORAGE_KEY);
        const mergeData = localStorage.getItem(MERGE_STORAGE_KEY);

        if (syncData) {
            try {
                const parsed = JSON.parse(syncData);
                state.salesRegisterLastSync = parsed.lastSync;
                state.salesRegisterRowCount = parsed.rowCount;
                updateSyncStatusUI();
            } catch (e) {
                console.warn('Failed to parse sync metadata:', e);
            }
        }

        if (mergeData) {
            try {
                const parsed = JSON.parse(mergeData);
                state.mergedFiles = parsed.files || [];
                updateSyncStatusUI();
            } catch (e) {
                console.warn('Failed to parse merge metadata:', e);
            }
        }
    }

    /**
     * Save sync metadata to localStorage
     */
    function saveSyncMetadata() {
        if (state.salesRegisterLastSync || state.salesRegisterRowCount) {
            localStorage.setItem(SYNC_STORAGE_KEY, JSON.stringify({
                lastSync: state.salesRegisterLastSync,
                rowCount: state.salesRegisterRowCount
            }));
        }
        if (state.mergedFiles && state.mergedFiles.length > 0) {
            localStorage.setItem(MERGE_STORAGE_KEY, JSON.stringify({
                files: state.mergedFiles
            }));
        }
    }

    /**
     * Update sync status UI
     */
    function updateSyncStatusUI() {
        const hasSR = state.salesRegisterLastSync && state.salesRegisterRowCount > 0;
        const hasMF = state.mergedFiles && state.mergedFiles.length > 0;
        const hasMainData = state.rawData.length > 0;

        // Status badge
        if (hasMainData) {
            elements.syncStatus.textContent = 'Data Loaded';
            elements.syncStatus.className = 'sync-status ready';
        } else if (hasSR || hasMF) {
            elements.syncStatus.textContent = 'Synced';
            elements.syncStatus.className = 'sync-status ready';
        } else {
            elements.syncStatus.textContent = 'No Data';
            elements.syncStatus.className = 'sync-status empty';
        }

        // Detail info
        if (hasSR) {
            elements.srLastSync.textContent = formatSyncTime(state.salesRegisterLastSync);
        } else {
            elements.srLastSync.textContent = 'Never';
        }
        elements.mfCount.textContent = state.mergedFiles ? state.mergedFiles.length : 0;

        elements.syncInfo.hidden = !(hasSR || hasMF);
    }

    function formatSyncTime(isoString) {
        if (!isoString) return 'Never';
        const date = new Date(isoString);
        const now = new Date();
        const diffMs = now - date;
        const diffMins = Math.floor(diffMs / 60000);
        const diffHours = Math.floor(diffMs / 3600000);
        const diffDays = Math.floor(diffMs / 86400000);

        if (diffMins < 1) return 'Just now';
        if (diffMins < 60) return `${diffMins}m ago`;
        if (diffHours < 24) return `${diffHours}h ago`;
        return `${diffDays}d ago`;
    }

    /**
     * Import data from Sales Register localStorage
     * The Sales Register exports CSV with: Invoice No,Date,Customer,Payment Method,Product / SKU,Batch Code,Quantity Sold,Line Total (₹),Invoice Total (₹)
     */
    async function importFromSalesRegister() {
        elements.importSalesRegisterBtn.disabled = true;
        elements.importSalesRegisterBtn.innerHTML = `
            <svg class="spinner" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:18px;height:18px;animation:spin 1s linear infinite">
                <circle cx="12" cy="12" r="10" stroke-opacity="0.25"/>
                <path d="M12 2a10 10 0 0 1 10 10" stroke-opacity="1" stroke-linecap="round"/>
            </svg>
            <span>Importing...</span>
        `;

        try {
            // Try to get data from Sales Register's localStorage (if on same domain)
            // The Sales Register stores data in window.appData.sales but that's in-memory.
            // We'll check for exported CSV in localStorage or sessionStorage
            let salesData = null;

            // Method 1: Check if Sales Register exported data to shared localStorage key
            const sharedExport = localStorage.getItem('kb_savouries_sales_export');
            if (sharedExport) {
                salesData = JSON.parse(sharedExport);
            }

            // Method 2: Check sessionStorage for cross-tab data
            if (!salesData) {
                const sessionExport = sessionStorage.getItem('kb_savouries_sales_export');
                if (sessionExport) {
                    salesData = JSON.parse(sessionExport);
                }
            }

            // Method 3: Parse from localStorage if Sales Register saved raw data
            if (!salesData) {
                // Check for sales register's appData in localStorage
                const srData = localStorage.getItem('salesRegister_data');
                if (srData) {
                    salesData = JSON.parse(srData);
                }
            }

            if (!salesData || !salesData.length) {
                throw new Error('No Sales Register data found. Please export from Sales Register page first, or ensure sales have been recorded.');
            }

            // Convert Sales Register format to Net Profit format
            const normalized = convertSalesRegisterToNetProfit(salesData);

            if (normalized.length === 0) {
                throw new Error('No valid rows after conversion. Check Sales Register data format.');
            }

            // Merge with existing data (replace or append)
            const shouldReplace = !state.rawData.length || confirm('Replace existing data with Sales Register import? Click Cancel to append instead.');

            if (shouldReplace) {
                state.rawData = normalized;
            } else {
                // Append, avoiding duplicates by invoice+product+batch
                const existingKeys = new Set(state.rawData.map(r => `${r.isoDate}|${r.product}|${r.batchCode||''}`));
                const newRows = normalized.filter(r => !existingKeys.has(`${r.isoDate}|${r.product}|${r.batchCode||''}`));
                state.rawData = [...state.rawData, ...newRows];
            }

            // Update metadata
            state.salesRegisterLastSync = new Date().toISOString();
            state.salesRegisterRowCount = normalized.length;
            saveSyncMetadata();

            // Recompute variants and date range
            recomputeMetadata();

            // Show success
            showLoadedFile('Sales Register Import', state.rawData.length);
            showToast(`Imported ${normalized.length} rows from Sales Register`, 'success');
            updateSyncStatusUI();

        } catch (err) {
            console.error('Import error:', err);
            showToast(err.message, 'error');
        } finally {
            elements.importSalesRegisterBtn.disabled = false;
            elements.importSalesRegisterBtn.innerHTML = `
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:18px;height:18px">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                    <polyline points="17 8 12 3 7 8"/>
                    <line x1="12" y1="3" x2="12" y2="15"/>
                </svg>
                <span>Import from Sales Register</span>
            `;
        }
    }

    /**
     * Convert Sales Register data format to Net Profit internal format
     * Sales Register CSV: Invoice No,Date,Customer,Payment Method,Product / SKU,Batch Code,Quantity Sold,Line Total (₹),Invoice Total (₹)
     */
    function convertSalesRegisterToNetProfit(salesData) {
        const results = [];
        const skuVariantSet = new Set();
        let minDate = null;
        let maxDate = null;

        salesData.forEach(sale => {
            // Handle both old format (flat) and new format (with items array)
            const items = sale.items || [{
                product: sale.product,
                batchCode: sale.batchCode,
                qtyDisplay: sale.qtyDisplay,
                gramsSold: sale.gramsSold,
                total: sale.total
            }];

            const isoDate = parseDate(sale.date);
            if (!isoDate) return;

            const paymentMethod = (sale.method || sale.paymentMethod || '').toUpperCase();

            items.forEach(item => {
                const productStr = item.product || sale.product || '';
                if (!productStr) return;

                // Parse product for base name and weight
                const { baseName, weightGrams, isUnitless } = parseProductSku(productStr);
                if (baseName) skuVariantSet.add(baseName);

                // Parse quantity from qtyDisplay (e.g., "10 Pkts")
                const numericQty = parseQuantity(item.qtyDisplay || item.quantity || '1');

                // Use gramsSold if available, otherwise calculate from weight
                let rowGrams = item.gramsSold;
                if (!rowGrams && weightGrams && numericQty) {
                    rowGrams = numericQty * weightGrams;
                }

                const lineTotal = parseCurrency(item.total || sale.total || '0');

                // Track date range
                if (!minDate || isoDate < minDate) minDate = isoDate;
                if (!maxDate || isoDate > maxDate) maxDate = isoDate;

                results.push({
                    isoDate,
                    displayDate: toDisplayDate(isoDate),
                    product: productStr,
                    baseName: baseName || productStr,
                    weightGrams,
                    isUnitless,
                    numericQty: numericQty || 1,
                    lineTotal,
                    paymentMethod: paymentMethod === 'CASH' ? 'CASH' : (paymentMethod === 'UPI' ? 'UPI' : paymentMethod || 'OTHER'),
                    rowGrams: rowGrams || null,
                    batchCode: item.batchCode || sale.batchCode || '',
                    customer: sale.customer || ''
                });
            });
        });

        // Update state with detected variants and date range
        state.skuVariants = Array.from(skuVariantSet).sort();
        state.dateRange = { min: minDate, max: maxDate };

        return results;
    }

    /**
     * Merge additional XLS/CSV file
     */
    async function mergeAdditionalFile() {
        elements.mergeFileInput.click();
    }

    function handleMergeFileSelect(file) {
        if (!file) return;

        const validTypes = ['.csv', '.xls', '.xlsx'];
        const ext = '.' + file.name.split('.').pop().toLowerCase();
        if (!validTypes.includes(ext)) {
            showToast('Invalid file type. Please upload .csv, .xls, or .xlsx', 'error');
            return;
        }

        elements.mergeXlsBtn.disabled = true;
        elements.mergeXlsBtn.innerHTML = `
            <svg class="spinner" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:18px;height:18px;animation:spin 1s linear infinite">
                <circle cx="12" cy="12" r="10" stroke-opacity="0.25"/>
                <path d="M12 2a10 10 0 0 1 10 10" stroke-opacity="1" stroke-linecap="round"/>
            </svg>
            <span>Merging...</span>
        `;

        parseFile(file)
            .then(rawRows => {
                const normalized = normalizeData(rawRows);
                if (normalized.length === 0) {
                    throw new Error('No valid data found in file. Check column headers.');
                }

                // Check for duplicates and merge
                const existingKeys = new Set(state.rawData.map(r => `${r.isoDate}|${r.product}|${r.batchCode||''}|${r.lineTotal}`));
                const newRows = normalized.filter(r => !existingKeys.has(`${r.isoDate}|${r.product}|${r.batchCode||''}|${r.lineTotal}`));

                if (newRows.length === 0) {
                    showToast('All rows in this file already exist (duplicates skipped)', 'info');
                    return;
                }

                state.rawData = [...state.rawData, ...newRows];

                // Track merged file
                if (!state.mergedFiles) state.mergedFiles = [];
                state.mergedFiles.push({
                    fileName: file.name,
                    rowsAdded: newRows.length,
                    mergedAt: new Date().toISOString()
                });
                saveSyncMetadata();

                // Recompute metadata
                recomputeMetadata();

                showLoadedFile(file.name, state.rawData.length);
                showToast(`Merged ${newRows.length} new rows from ${file.name}`, 'success');
                updateSyncStatusUI();
            })
            .catch(err => {
                console.error('Merge error:', err);
                showToast('Failed to merge file: ' + err.message, 'error');
            })
            .finally(() => {
                elements.mergeXlsBtn.disabled = false;
                elements.mergeXlsBtn.innerHTML = `
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="width:18px;height:18px">
                        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
                        <polyline points="14 2 14 8 20 8"/>
                        <line x1="12" y1="18" x2="12" y2="12"/>
                        <line x1="9" y1="15" x2="15" y2="15"/>
                    </svg>
                    <span>Merge Additional XLS/CSV</span>
                `;
                elements.mergeFileInput.value = '';
            });
    }

    /**
     * Clear all data
     */
    function clearAllData() {
        if (!confirm('This will clear ALL loaded data (main file, Sales Register sync, merged files). Continue?')) {
            return;
        }

        state.rawData = [];
        state.filteredData = [];
        state.skuVariants = [];
        state.dateRange = { min: null, max: null };
        state.activeSku = '';
        state.fromDate = '';
        state.toDate = '';
        state.salesRegisterLastSync = null;
        state.salesRegisterRowCount = 0;
        state.mergedFiles = [];

        localStorage.removeItem(SYNC_STORAGE_KEY);
        localStorage.removeItem(MERGE_STORAGE_KEY);

        elements.dropzoneContent.hidden = false;
        elements.dropzoneLoaded.hidden = true;
        elements.statusSummary.hidden = true;
        elements.controlsSection.hidden = true;
        elements.summarySection.hidden = true;
        elements.journalSection.hidden = true;
        elements.analysisSection.hidden = true;
        elements.fileInput.value = '';

        updateSyncStatusUI();
        showToast('All data cleared', 'info');
    }

    /**
     * Recompute metadata from rawData
     */
    function recomputeMetadata() {
        const skuVariantSet = new Set();
        let minDate = null;
        let maxDate = null;

        state.rawData.forEach(row => {
            if (row.baseName) skuVariantSet.add(row.baseName);
            if (!minDate || row.isoDate < minDate) minDate = row.isoDate;
            if (!maxDate || row.isoDate > maxDate) maxDate = row.isoDate;
        });

        state.skuVariants = Array.from(skuVariantSet).sort();
        state.dateRange = { min: minDate, max: maxDate };

        populateSkuFilter();
        updateDateInputs();
        updateUnitlessBadge();
        updateUI();
    }

    // ==========================================================================
    // Utility: Escape HTML
    // ==========================================================================
    function escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    // ==========================================================================
    // Sidebar Toggle (shared with other pages)
    // ==========================================================================
    function toggleSidebar() {
        const sidebar = document.getElementById('sidebar');
        if (sidebar) {
            sidebar.classList.toggle('open');
        }
    }
    window.toggleSidebar = toggleSidebar;

    // Start when DOM is ready
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
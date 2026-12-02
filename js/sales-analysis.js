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
        isUnitlessSku: false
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
        summaryPeriod: document.getElementById('summaryPeriod'),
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

        // Insights & Performance
        insightsSection: document.getElementById('insightsSection'),
        insightsGrid: document.getElementById('insightsGrid'),
        performanceSection: document.getElementById('performanceSection'),
        productPerformanceList: document.getElementById('productPerformanceList')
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
        const toast = document.createElement('div');
        toast.className = `toast toast-${type}`;
        toast.textContent = message;
        document.body.appendChild(toast);

        setTimeout(() => {
            toast.classList.add('removing');
            setTimeout(() => toast.remove(), 300);
        }, 3000);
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
                    const sheetName = workbook.SheetNames[0];
                    const worksheet = workbook.Sheets[sheetName];
                    const jsonData = XLSX.utils.sheet_to_json(worksheet, {
                        header: 1,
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

        const colMap = {};
        headerRow.forEach((header, idx) => {
            const normalized = header.toLowerCase().replace(/[^a-z0-9]/g, '');
            colMap[normalized] = idx;
        });

        const dateCol = findCol(colMap, ['date']);
        const productCol = findCol(colMap, ['productsku', 'product', 'sku', 'item']);
        const qtyCol = findCol(colMap, ['quantitysold', 'quantity', 'qty', 'unitssold']);
        const lineTotalCol = findCol(colMap, ['linetotal', 'linetotalrs', 'amount', 'total', 'linetotalinr']);
        const paymentCol = findCol(colMap, ['paymentmethod', 'payment', 'mode']);

        if (dateCol === -1 || productCol === -1 || qtyCol === -1 || lineTotalCol === -1) {
            console.warn('Missing required columns:', { dateCol, productCol, qtyCol, lineTotalCol });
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

            if (!dateVal || !productVal || !qtyVal || !lineTotalVal) continue;

            const isoDate = parseDate(dateVal);
            if (!isoDate) continue;

            const { baseName, weightGrams, isUnitless } = parseProductSku(productVal);
            if (baseName) skuVariantSet.add(baseName);

            const numericQty = parseQuantity(qtyVal);
            const lineTotal = parseCurrency(lineTotalVal);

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

        if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;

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
     */
    function parseProductSku(productStr) {
        const parts = productStr.split('-').map(p => p.trim());

        let baseName = parts[0];
        let weightGrams = null;
        let isUnitless = true;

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

        if (state.activeSku) {
            data = data.filter(row => row.baseName === state.activeSku);
        }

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

        const firstRow = data[0];
        state.isUnitlessSku = firstRow.isUnitless;

        const totalPackets = data.reduce((sum, row) => sum + row.numericQty, 0);
        const totalGrams = data.reduce((sum, row) => sum + (row.rowGrams || 0), 0);
        const totalSale = data.reduce((sum, row) => sum + row.lineTotal, 0);

        const cashSales = data
            .filter(row => row.paymentMethod === 'CASH')
            .reduce((sum, row) => sum + row.lineTotal, 0);
        const upiSales = data
            .filter(row => row.paymentMethod === 'UPI')
            .reduce((sum, row) => sum + row.lineTotal, 0);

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

        // Summary period
        elements.summaryPeriod.textContent = `${agg.fromDate} to ${agg.toDate}`;

        // Payment breakdown
        elements.cashSales.textContent = formatCurrency(agg.cashSales);
        elements.upiSales.textContent = formatCurrency(agg.upiSales);
        elements.totalSalesBreakdown.textContent = formatCurrency(agg.totalSale);

        // Update journal entries
        updateJournalEntries(agg);

        // Show/hide payment breakdown
        const hasPaymentData = agg.cashSales > 0 || agg.upiSales > 0;
        elements.paymentBreakdown.hidden = !hasPaymentData;

        // Update insights and performance
        updateInsightsSection();
        updatePerformanceSection();
    }

    function updateJournalEntries(agg) {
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

        if (currentValue && state.skuVariants.includes(currentValue)) {
            select.value = currentValue;
            state.activeSku = currentValue;
        } else if (state.skuVariants.includes('Poha Crunch')) {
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

            elements.fromDate.min = minDisplay;
            elements.fromDate.max = maxDisplay;
            elements.toDate.min = minDisplay;
            elements.toDate.max = maxDisplay;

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
            elements.costPerGram.parentElement.hidden = true;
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
        elements.controlsSection.hidden = true;
        elements.summarySection.hidden = true;
        elements.journalSection.hidden = true;
        elements.insightsSection.hidden = true;
        elements.performanceSection.hidden = true;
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
    // Insights & Performance
    // ==========================================================================

    function computeProductPerformance() {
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

        const results = [];
        grouped.forEach(g => {
            const costPerGram = state.costPerGram;
            const rmCost = g.totalGrams * costPerGram;
            let packingCost = 0;
            if (state.packingMode === 'per-packet') {
                packingCost = g.totalPackets * state.packingCost;
            } else {
                const totalSaleAll = Array.from(grouped.values()).reduce((s, x) => s + x.totalSale, 0);
                packingCost = totalSaleAll > 0 ? (g.totalSale / totalSaleAll) * state.packingCost : 0;
            }
            g.totalCost = rmCost + packingCost;
            g.netProfit = g.totalSale - g.totalCost;
            g.marginPct = g.totalSale > 0 ? (g.netProfit / g.totalSale) * 100 : 0;
            g.dateCount = g.dates.size;
            results.push(g);
        });

        results.sort((a, b) => b.netProfit - a.netProfit);
        return results;
    }

    function generateInsights(agg, productPerf) {
        const insights = [];

        // 1. Net Profit Status
        if (agg.netProfit > 0) {
            insights.push({
                type: 'success',
                icon: 'M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z',
                label: 'Net Profit',
                value: formatCurrency(agg.netProfit),
                desc: 'Profitable period'
            });
        } else if (agg.netProfit < 0) {
            insights.push({
                type: 'danger',
                icon: 'M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z',
                label: 'Net Loss',
                value: formatCurrency(agg.netProfit),
                desc: 'Loss making period'
            });
        }

        // 2. Best Product
        if (productPerf.length > 0) {
            const best = productPerf[0];
            insights.push({
                type: 'success',
                icon: 'M13 7h8m0 0v8m0-8l-8 8-4-4-6 6',
                label: 'Top Product',
                value: best.baseName,
                desc: `₹${formatNumber(best.netProfit)} profit`
            });
        }

        // 3. Margin Health
        const overallMargin = agg.totalSale > 0 ? (agg.netProfit / agg.totalSale) * 100 : 0;
        let marginType = 'success';
        let marginDesc = 'Healthy margin';
        if (overallMargin >= 30) {
            marginType = 'success';
            marginDesc = 'Excellent margin';
        } else if (overallMargin >= 15) {
            marginType = 'warning';
            marginDesc = 'Moderate margin';
        } else if (overallMargin >= 0) {
            marginType = 'warning';
            marginDesc = 'Thin margin';
        } else {
            marginType = 'danger';
            marginDesc = 'Negative margin';
        }
        insights.push({
            type: marginType,
            icon: overallMargin >= 0 ? 'M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z' : 'M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z',
            label: 'Profit Margin',
            value: `${overallMargin.toFixed(1)}%`,
            desc: marginDesc
        });

        // 4. Payment Mix Insight
        const totalPayment = agg.cashSales + agg.upiSales;
        if (totalPayment > 0) {
            const cashPct = (agg.cashSales / totalPayment) * 100;
            if (cashPct > 70) {
                insights.push({
                    type: 'info',
                    icon: 'M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3-.895 3-2-.895-2-3-2zm0 2c.827 0 1.5.673 1.5 1.5S12.827 13 12 13s-1.5-.673-1.5-1.5S11.173 10 12 10z',
                    label: 'Payment Mix',
                    value: `${cashPct.toFixed(0)}% Cash`,
                    desc: 'Cash heavy sales'
                });
            } else if (cashPct < 30) {
                insights.push({
                    type: 'info',
                    icon: 'M13 10V3L4 14h7v7l9-11h-7z',
                    label: 'Payment Mix',
                    value: `${(100 - cashPct).toFixed(0)}% UPI`,
                    desc: 'Digital-first sales'
                });
            }
        }

        return insights;
    }

    function updateInsightsSection() {
        if (state.rawData.length === 0) {
            elements.insightsSection.hidden = true;
            return;
        }

        const agg = computeAggregates();
        const productPerf = computeProductPerformance();
        const insights = generateInsights(agg, productPerf);

        if (insights.length === 0) {
            elements.insightsSection.hidden = true;
            return;
        }

        elements.insightsGrid.innerHTML = insights.map((insight, i) => `
            <div class="insight-card ${insight.type}" style="animation-delay: ${i * 0.05}s;">
                <div class="insight-icon">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <path d="${insight.icon}"/>
                    </svg>
                </div>
                <div class="insight-label">${insight.label}</div>
                <div class="insight-value">${insight.value}</div>
                <div class="insight-desc">${insight.desc}</div>
            </div>
        `).join('');

        elements.insightsSection.hidden = false;
    }

    function updatePerformanceSection() {
        if (state.rawData.length === 0) {
            elements.performanceSection.hidden = true;
            return;
        }

        const products = computeProductPerformance();
        const top5 = products.slice(0, 5);

        if (top5.length === 0) {
            elements.performanceSection.hidden = true;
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
                            ${formatCurrency(p.netProfit)}
                        </div>
                        <div class="perf-revenue">${formatCurrency(p.totalSale)} revenue</div>
                    </div>
                </div>
            `;
        }).join('');

        elements.performanceSection.hidden = false;
    }

    function escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }

    // ==========================================================================
    // Event Handlers
    // ==========================================================================

    function handleFileSelect(file) {
        if (!file) return;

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
            updateDateInputs();
            state.fromDate = elements.fromDate.value;
            state.toDate = elements.toDate.value;
            updateUnitlessBadge();
            updateUI();
        });

        // Date filters
        elements.fromDate.addEventListener('change', (e) => {
            state.fromDate = e.target.value;
            if (state.toDate && compareDates(state.fromDate, state.toDate) > 0) {
                state.toDate = state.fromDate;
                elements.toDate.value = state.toDate;
            }
            updateUI();
        });

        elements.toDate.addEventListener('change', (e) => {
            state.toDate = e.target.value;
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
    }

    // ==========================================================================
    // Initialization
    // ==========================================================================

    function init() {
        loadFromStorage();
        initEventListeners();
        updatePackingHint();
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

    // Initialize on DOM ready
    document.addEventListener('DOMContentLoaded', init);
})();
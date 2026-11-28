import { STORE_PRODUCTS } from './products-data.js';
import { auth, db } from './firebase-config.js';
import {
    onAuthStateChanged,
    createUserWithEmailAndPassword,
    signInWithEmailAndPassword,
    signOut,
    updateProfile,
    sendPasswordResetEmail
} from "https://www.gstatic.com/firebasejs/13.0.0/firebase-auth.js";
import {
    doc,
    getDoc,
    setDoc,
    addDoc,
    updateDoc,
    collection,
    getDocs,
    query,
    orderBy,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.0.0/firebase-firestore.js";

const PRODUCTS = STORE_PRODUCTS;
const MIN_ORDER_VALUE = 200;
const DELIVERY_CHARGE = 50;
const UPI_ID = 'kbsavouries@upi';
const WHATSAPP_NUMBER = '919884049021';
const CART_STORAGE_KEY = 'kb_savouries_cart_v2';

const CATEGORY_MAP = {
    'poha-crunch': 'savouries',
    'mini-sunnundalu': 'sweets',
    'mini-rava-ladoo': 'sweets',
    'idly-podi': 'podis',
    'gongura-chutney': 'podis'
};

const state = {
    selectedSizeIndex: {},
    cart: {},
    activeCategory: 'all',
    searchQuery: '',
    checkoutStep: 1,
    currentUser: null,
    userProfile: null,
    userOrders: [],
    currentOrderData: null,
    savedOrderDocId: null,
    savedOrderRef: null,
    isSavingOrder: false
};

PRODUCTS.forEach((p) => {
    state.selectedSizeIndex[p.id] = 0;
});

// ==========================================================================
// Utilities
// ==========================================================================
function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function parseProductName(rawName) {
    const parts = String(rawName || '').split(/<br\s*\/?>/i);
    const title = (parts[0] || '').replace(/<[^>]+>/g, '').trim();
    const subtitle = (parts[1] || '').replace(/<[^>]+>/g, '').trim();
    const plainName = subtitle ? `${title} ${subtitle}` : title;
    return { title, subtitle, plainName };
}

function getVariantKey(productId, sizeIndex) {
    return `${productId}__${sizeIndex}`;
}

function getCartItems() {
    return Object.values(state.cart);
}

function getCartTotals() {
    const items = getCartItems();
    const totalQty = items.reduce((sum, item) => sum + item.qty, 0);
    const subtotal = items.reduce((sum, item) => sum + (item.unitPrice * item.qty), 0);
    const grandTotal = subtotal > 0 ? subtotal + DELIVERY_CHARGE : 0;
    return { items, totalQty, subtotal, grandTotal };
}

function showToast(message, type = 'default') {
    const container = document.getElementById('toast-container');
    if (!container) return;

    const pill = document.createElement('div');
    pill.className = `toast-pill ${type}`;
    pill.textContent = message;
    container.appendChild(pill);

    setTimeout(() => {
        pill.style.opacity = '0';
        pill.style.transform = 'translateY(-6px)';
        pill.style.transition = 'opacity 0.2s ease, transform 0.2s ease';
        setTimeout(() => pill.remove(), 220);
    }, 2600);
}

function showModal(title, message, options = {}) {
    const modal = document.getElementById('custom-modal');
    const titleEl = document.getElementById('modal-title');
    const msgEl = document.getElementById('modal-message');
    const btnPrimary = document.getElementById('modal-btn-primary');
    const btnSecondary = document.getElementById('modal-btn-secondary');
    if (!modal) return;

    titleEl.textContent = title;
    msgEl.textContent = message;
    btnPrimary.textContent = options.primaryText || 'Okay';

    if (options.secondaryText) {
        btnSecondary.textContent = options.secondaryText;
        btnSecondary.style.display = 'inline-block';
        btnSecondary.onclick = () => {
            modal.style.display = 'none';
            if (options.onSecondary) options.onSecondary();
        };
    } else {
        btnSecondary.style.display = 'none';
    }

    btnPrimary.onclick = () => {
        modal.style.display = 'none';
        if (options.onPrimary) options.onPrimary();
    };

    modal.style.display = 'flex';
}

// ==========================================================================
// Cart Persistence & Synchronization
// ==========================================================================
function saveCartToStorage() {
    try {
        localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(state.cart));
    } catch (err) {
        console.warn('Unable to persist cart locally:', err);
    }
}

function loadCartFromStorage() {
    try {
        const raw = localStorage.getItem(CART_STORAGE_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return;

        const hydrated = {};
        Object.values(parsed).forEach((entry) => {
            const prod = PRODUCTS.find((p) => p.id === entry.productId);
            const sizeIdx = Number(entry.sizeIndex);
            if (!prod || Number.isNaN(sizeIdx) || !prod.sizes[sizeIdx]) return;
            const qty = Math.max(0, parseInt(entry.qty, 10) || 0);
            if (qty <= 0) return;

            const sizeObj = prod.sizes[sizeIdx];
            const { plainName } = parseProductName(prod.name);
            const key = getVariantKey(prod.id, sizeIdx);
            hydrated[key] = {
                key,
                productId: prod.id,
                sizeIndex: sizeIdx,
                name: plainName,
                sizeLabel: sizeObj.weight,
                unitPrice: sizeObj.price,
                qty,
                image: prod.image
            };
        });
        state.cart = hydrated;
    } catch (err) {
        console.warn('Could not restore cart from storage:', err);
    }
}

function resetSavedCheckoutOrderFlag() {
    state.savedOrderDocId = null;
    state.savedOrderRef = null;
    const savedBanner = document.getElementById('order-saved-banner');
    if (savedBanner) savedBanner.style.display = 'none';
    const freshBtn = document.getElementById('btn-start-fresh-order');
    if (freshBtn) freshBtn.style.display = 'none';
}

function bumpCartHeader() {
    const btn = document.getElementById('cart-header-btn');
    if (!btn) return;
    btn.classList.remove('bump');
    void btn.offsetWidth;
    btn.classList.add('bump');
}

// ==========================================================================
// Catalog Rendering & Filtering
// ==========================================================================
function renderProductCards() {
    const grid = document.getElementById('product-grid');
    if (!grid) return;

    const queryText = state.searchQuery.toLowerCase().trim();
    const visibleProducts = PRODUCTS.filter((prod) => {
        const category = CATEGORY_MAP[prod.id] || 'savouries';
        const matchesCategory = state.activeCategory === 'all' || category === state.activeCategory;
        const { plainName } = parseProductName(prod.name);
        const matchesQuery = !queryText || plainName.toLowerCase().includes(queryText);
        return matchesCategory && matchesQuery;
    });

    const emptyState = document.getElementById('catalog-empty-state');
    if (emptyState) {
        emptyState.style.display = visibleProducts.length === 0 ? 'block' : 'none';
    }

    grid.innerHTML = visibleProducts.map((prod) => {
        const sizeIdx = state.selectedSizeIndex[prod.id] || 0;
        const selectedSize = prod.sizes[sizeIdx];
        const variantKey = getVariantKey(prod.id, sizeIdx);
        const activeVariantQty = state.cart[variantKey]?.qty || 0;

        // Total qty across all sizes of this product
        const totalProdQty = prod.sizes.reduce((sum, _, idx) => {
            return sum + (state.cart[getVariantKey(prod.id, idx)]?.qty || 0);
        }, 0);

        const { title, subtitle } = parseProductName(prod.name);
        const isPopular = prod.badge.toLowerCase() === 'popular';

        return `
            <article class="product-inline-card ${totalProdQty > 0 ? 'has-in-cart' : ''}" data-product-id="${prod.id}">
                <div>
                    <div class="product-image-container">
                        <img src="${prod.image}" alt="${escapeHtml(title)}" class="product-thumb" onerror="this.style.display='none'">
                        <span class="status-badge ${isPopular ? 'popular' : 'special'}">${escapeHtml(prod.badge)}</span>
                        ${totalProdQty > 0 ? `<span class="in-cart-card-pill">${totalProdQty} in cart</span>` : ''}
                    </div>

                    <div class="product-card-header">
                        <h3>${escapeHtml(title)}</h3>
                        ${subtitle ? `<span class="product-tamil-sub">${escapeHtml(subtitle)}</span>` : ''}
                    </div>

                    <div class="selector-group">
                        <label>Pack Size</label>
                        <div class="size-pills" id="sizes-${prod.id}">
                            ${prod.sizes.map((s, sIdx) => {
                                const q = state.cart[getVariantKey(prod.id, sIdx)]?.qty || 0;
                                return `
                                    <button type="button" class="size-pill ${sIdx === sizeIdx ? 'active' : ''}"
                                            onclick="selectProductSize('${prod.id}', ${sIdx})">
                                        <span>${escapeHtml(s.weight)} • ₹${s.price}</span>
                                        ${q > 0 ? `<span class="size-pill-qty-dot">${q}</span>` : ''}
                                    </button>
                                `;
                            }).join('')}
                        </div>
                    </div>
                </div>

                <div class="product-card-footer">
                    <div class="unit-price-block">
                        <span class="unit-price-label">${escapeHtml(selectedSize.weight)}</span>
                        <span class="unit-price-value">₹${selectedSize.price}</span>
                    </div>

                    ${activeVariantQty > 0 ? `
                        <div class="card-qty-control" aria-label="Quantity in cart">
                            <button type="button" onclick="adjustVariantQty('${variantKey}', -1)" aria-label="Decrease quantity">−</button>
                            <span>${activeVariantQty}</span>
                            <button type="button" onclick="adjustVariantQty('${variantKey}', 1)" aria-label="Increase quantity">+</button>
                        </div>
                    ` : `
                        <button type="button" class="btn-add-cart" onclick="addVariantToCart('${prod.id}')">
                            + Add to Cart
                        </button>
                    `}
                </div>
            </article>
        `;
    }).join('');
}

window.selectProductSize = function (prodId, sIdx) {
    state.selectedSizeIndex[prodId] = sIdx;
    renderProductCards();
};

window.addVariantToCart = function (prodId) {
    const prod = PRODUCTS.find((p) => p.id === prodId);
    if (!prod) return;

    const sizeIdx = state.selectedSizeIndex[prodId] || 0;
    const sizeObj = prod.sizes[sizeIdx];
    if (!sizeObj) return;

    const key = getVariantKey(prod.id, sizeIdx);
    const { plainName } = parseProductName(prod.name);

    if (state.cart[key]) {
        state.cart[key].qty += 1;
    } else {
        state.cart[key] = {
            key,
            productId: prod.id,
            sizeIndex: sizeIdx,
            name: plainName,
            sizeLabel: sizeObj.weight,
            unitPrice: sizeObj.price,
            qty: 1,
            image: prod.image
        };
    }

    resetSavedCheckoutOrderFlag();
    saveCartToStorage();
    renderAllCartUI();
    bumpCartHeader();
    showToast(`Added ${plainName} (${sizeObj.weight})`, 'success');
};

window.adjustVariantQty = function (variantKey, delta) {
    const item = state.cart[variantKey];
    if (!item) return;

    const nextQty = item.qty + delta;
    if (nextQty <= 0) {
        delete state.cart[variantKey];
    } else {
        item.qty = nextQty;
    }

    resetSavedCheckoutOrderFlag();
    saveCartToStorage();
    renderAllCartUI();

    const { subtotal } = getCartTotals();
    if (state.checkoutStep > 1 && subtotal < MIN_ORDER_VALUE) {
        goToCheckoutStep(1);
        if (subtotal > 0) {
            showToast(`Subtotal dropped below ₹${MIN_ORDER_VALUE} minimum order.`);
        }
    } else if (state.checkoutStep === 3) {
        refreshOrderSummaryDisplay();
    }
};

window.removeCartItem = function (variantKey) {
    if (!state.cart[variantKey]) return;
    delete state.cart[variantKey];
    resetSavedCheckoutOrderFlag();
    saveCartToStorage();
    renderAllCartUI();

    const { subtotal } = getCartTotals();
    if (state.checkoutStep > 1 && subtotal < MIN_ORDER_VALUE) {
        goToCheckoutStep(1);
    } else if (state.checkoutStep === 3) {
        refreshOrderSummaryDisplay();
    }
};

window.clearCartConfirm = function () {
    const { totalQty } = getCartTotals();
    if (totalQty === 0) return;

    showModal(
        'Clear Cart?',
        'Are you sure you want to remove all items from your cart?',
        {
            secondaryText: 'Keep Items',
            primaryText: 'Clear Cart',
            onPrimary: () => {
                state.cart = {};
                resetSavedCheckoutOrderFlag();
                saveCartToStorage();
                goToCheckoutStep(1);
                renderAllCartUI();
                showToast('Cart cleared');
            }
        }
    );
};

window.filterStorefrontProducts = function () {
    const input = document.getElementById('storefront-search');
    const clearBtn = document.getElementById('search-clear-btn');
    state.searchQuery = input ? input.value : '';
    if (clearBtn) {
        clearBtn.style.display = state.searchQuery.trim() ? 'flex' : 'none';
    }
    renderProductCards();
};

window.clearStorefrontSearch = function () {
    const input = document.getElementById('storefront-search');
    if (input) input.value = '';
    state.searchQuery = '';
    const clearBtn = document.getElementById('search-clear-btn');
    if (clearBtn) clearBtn.style.display = 'none';
    renderProductCards();
};

window.setProductCategory = function (category, btnEl) {
    state.activeCategory = category || 'all';
    document.querySelectorAll('.category-pill').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.category === state.activeCategory);
    });
    if (btnEl) btnEl.classList.add('active');
    renderProductCards();
};

// ==========================================================================
// Cart UI & Checkout Drawer
// ==========================================================================
function renderAllCartUI() {
    renderProductCards();
    renderHeaderAndFloatingBar();
    renderDrawerCartItems();
}

function renderHeaderAndFloatingBar() {
    const { totalQty, subtotal } = getCartTotals();

    const headerCount = document.getElementById('header-cart-count');
    const headerTotal = document.getElementById('header-cart-total');
    if (headerCount) headerCount.textContent = String(totalQty);
    if (headerTotal) headerTotal.textContent = `₹${subtotal}`;

    const floatingBar = document.getElementById('floating-cart-bar');
    const floatingSummary = document.getElementById('floating-cart-summary');
    const floatingMovStatus = document.getElementById('floating-mov-status');
    const floatingMovProgress = document.getElementById('floating-mov-progress');

    if (floatingBar) {
        if (totalQty > 0) {
            floatingBar.style.display = 'block';
            const itemWord = totalQty === 1 ? 'item' : 'items';
            if (floatingSummary) {
                floatingSummary.textContent = `${totalQty} ${itemWord} • ₹${subtotal}`;
            }

            const pct = Math.min(100, Math.round((subtotal / MIN_ORDER_VALUE) * 100));
            if (floatingMovProgress) {
                floatingMovProgress.style.width = `${pct}%`;
                floatingMovProgress.classList.toggle('met', subtotal >= MIN_ORDER_VALUE);
            }

            if (floatingMovStatus) {
                if (subtotal >= MIN_ORDER_VALUE) {
                    floatingMovStatus.textContent = '✓ Min. order met';
                    floatingMovStatus.classList.add('met');
                } else {
                    floatingMovStatus.textContent = `Add ₹${MIN_ORDER_VALUE - subtotal} more (min ₹${MIN_ORDER_VALUE})`;
                    floatingMovStatus.classList.remove('met');
                }
            }
        } else {
            floatingBar.style.display = 'none';
        }
    }
}

function renderDrawerCartItems() {
    const { items, subtotal, grandTotal } = getCartTotals();
    const emptyEl = document.getElementById('drawer-empty-cart');
    const contentEl = document.getElementById('drawer-cart-content');
    const itemsEl = document.getElementById('drawer-cart-items');
    const subtotalEl = document.getElementById('drawer-subtotal');
    const estTotalEl = document.getElementById('drawer-estimated-total');
    const movBanner = document.getElementById('drawer-mov-banner');
    const movLabel = document.getElementById('drawer-mov-label');
    const movAmount = document.getElementById('drawer-mov-amount');
    const movProgress = document.getElementById('drawer-mov-progress');
    const footerEl = document.getElementById('drawer-footer');
    const stepsBar = document.getElementById('checkout-steps-bar');

    if (items.length === 0) {
        if (emptyEl) emptyEl.style.display = 'block';
        if (contentEl) contentEl.style.display = 'none';
        if (footerEl && state.checkoutStep === 1) footerEl.style.display = 'none';
        if (stepsBar) stepsBar.style.display = 'none';
        return;
    }

    if (emptyEl) emptyEl.style.display = 'none';
    if (contentEl) contentEl.style.display = 'block';
    if (footerEl) footerEl.style.display = 'block';
    if (stepsBar) stepsBar.style.display = 'flex';

    const pct = Math.min(100, Math.round((subtotal / MIN_ORDER_VALUE) * 100));
    const met = subtotal >= MIN_ORDER_VALUE;

    if (movBanner) movBanner.classList.toggle('met', met);
    if (movProgress) {
        movProgress.style.width = `${pct}%`;
        movProgress.classList.toggle('met', met);
    }
    if (movLabel) {
        movLabel.textContent = met
            ? '✓ Minimum order value (₹200) unlocked!'
            : `Add ₹${MIN_ORDER_VALUE - subtotal} more to unlock checkout`;
    }
    if (movAmount) {
        movAmount.textContent = `₹${subtotal} / ₹${MIN_ORDER_VALUE}`;
    }

    if (itemsEl) {
        itemsEl.innerHTML = items.map((item) => `
            <div class="cart-item-row">
                <img src="${item.image}" alt="${escapeHtml(item.name)}" class="cart-item-thumb" onerror="this.style.display='none'">
                <div class="cart-item-info">
                    <div class="cart-item-name">${escapeHtml(item.name)}</div>
                    <div class="cart-item-meta">${escapeHtml(item.sizeLabel)} • ₹${item.unitPrice} each</div>
                </div>
                <div class="cart-item-actions">
                    <div class="cart-item-line-total">₹${item.unitPrice * item.qty}</div>
                    <div class="mini-stepper">
                        <button type="button" onclick="adjustVariantQty('${item.key}', -1)" aria-label="Decrease">−</button>
                        <span>${item.qty}</span>
                        <button type="button" onclick="adjustVariantQty('${item.key}', 1)" aria-label="Increase">+</button>
                    </div>
                    <button type="button" class="remove-item-link" onclick="removeCartItem('${item.key}')">Remove</button>
                </div>
            </div>
        `).join('');
    }

    if (subtotalEl) subtotalEl.textContent = `₹${subtotal}`;
    if (estTotalEl) estTotalEl.textContent = `₹${grandTotal}`;
}

window.openCartDrawer = function (targetStep = null) {
    closeAccountDrawer();
    const backdrop = document.getElementById('cart-drawer-backdrop');
    const drawer = document.getElementById('cart-drawer');
    if (backdrop) backdrop.style.display = 'block';
    if (drawer) {
        drawer.classList.add('open');
        drawer.setAttribute('aria-hidden', 'false');
    }
    document.body.style.overflow = 'hidden';

    if (targetStep) {
        goToCheckoutStep(targetStep);
    } else {
        goToCheckoutStep(state.checkoutStep);
    }
};

window.closeCartDrawer = function () {
    const backdrop = document.getElementById('cart-drawer-backdrop');
    const drawer = document.getElementById('cart-drawer');
    if (backdrop) backdrop.style.display = 'none';
    if (drawer) {
        drawer.classList.remove('open');
        drawer.setAttribute('aria-hidden', 'true');
    }
    document.body.style.overflow = '';
};

window.proceedToDeliveryDetails = function () {
    const { subtotal } = getCartTotals();
    if (subtotal <= 0) {
        showModal('Cart is Empty', 'Please add at least one snack to your cart first.');
        return;
    }
    if (subtotal < MIN_ORDER_VALUE) {
        const deficit = MIN_ORDER_VALUE - subtotal;
        showModal(
            'Minimum Order Value Required',
            `Your cart subtotal is ₹${subtotal}. Please add ₹${deficit} more in item(s) to meet the ₹${MIN_ORDER_VALUE} minimum online order requirement.`
        );
        return;
    }
    goToCheckoutStep(2);
};

window.goToCheckoutStep = function (step) {
    const { totalQty, subtotal } = getCartTotals();

    if (step > 1 && totalQty === 0) {
        step = 1;
    }
    if (step > 1 && subtotal < MIN_ORDER_VALUE) {
        if (state.checkoutStep === 1) {
            showModal(
                'Minimum Order Value Required',
                `Please add ₹${MIN_ORDER_VALUE - subtotal} more to meet the ₹${MIN_ORDER_VALUE} minimum order requirement.`
            );
        }
        step = 1;
    }
    if (step === 3 && !validateDetailsSilently()) {
        step = 2;
    }

    state.checkoutStep = step;

    [1, 2, 3].forEach((n) => {
        const panel = document.getElementById(`checkout-step-${n}`);
        const footer = document.getElementById(`footer-step-${n}`);
        const ind = document.getElementById(`step-ind-${n}`);

        if (panel) panel.style.display = n === step ? 'block' : 'none';
        if (footer) footer.style.display = n === step ? 'flex' : 'none';
        if (ind) {
            ind.classList.toggle('active', n === step);
            ind.classList.toggle('completed', n < step);
        }
    });

    const titleEl = document.getElementById('drawer-title');
    const subEl = document.getElementById('drawer-subtitle');
    if (titleEl && subEl) {
        if (step === 1) {
            titleEl.textContent = 'Your Order Cart';
            subEl.textContent = 'Review items or adjust pack quantities';
        } else if (step === 2) {
            titleEl.textContent = 'Delivery Details';
            subEl.textContent = 'Where should we ship your fresh snacks?';
        } else {
            titleEl.textContent = 'UPI Payment & Confirm';
            subEl.textContent = 'Scan QR or tap UPI redirect to complete payment';
            refreshOrderSummaryDisplay();
        }
    }

    renderDrawerCartItems();
};

function validateDetailsSilently() {
    const name = document.getElementById('cust-name')?.value.trim();
    const phone = document.getElementById('cust-phone')?.value.trim();
    const address = document.getElementById('cust-address')?.value.trim();
    const city = document.getElementById('cust-city')?.value.trim();
    const pincode = document.getElementById('cust-pincode')?.value.trim();
    return Boolean(name && phone && address && city && pincode);
}

window.handleDetailsSubmit = async function (e) {
    if (e) e.preventDefault();

    const name = document.getElementById('cust-name').value.trim();
    const phone = document.getElementById('cust-phone').value.trim();
    const address = document.getElementById('cust-address').value.trim();
    const city = document.getElementById('cust-city').value.trim();
    const pincode = document.getElementById('cust-pincode').value.trim();

    if (!name || !phone || !address || !city || !pincode) {
        showModal('Incomplete Details', 'Please fill in your name, phone, street address, city, and 6-digit pincode.');
        return;
    }

    const saveProfileChk = document.getElementById('save-checkout-profile');
    if (state.currentUser && saveProfileChk && saveProfileChk.checked) {
        await saveCheckoutDetailsToFirestore({
            fullName: name,
            phone,
            address,
            city,
            pincode
        }, false);
    }

    refreshOrderSummaryDisplay();
    goToCheckoutStep(3);
};

function refreshOrderSummaryDisplay() {
    const name = document.getElementById('cust-name').value.trim();
    const phone = document.getElementById('cust-phone').value.trim();
    const street = document.getElementById('cust-address').value.trim();
    const city = document.getElementById('cust-city').value.trim();
    const pincode = document.getElementById('cust-pincode').value.trim();
    const notes = document.getElementById('cust-notes').value.trim();

    const fullAddress = `${street}, ${city} - ${pincode}`;
    const { items, subtotal, grandTotal } = getCartTotals();

    const custInfoEl = document.getElementById('sum-cust-info');
    const custAddrEl = document.getElementById('sum-cust-address');
    const notesWrap = document.getElementById('sum-cust-notes-wrap');
    const notesEl = document.getElementById('sum-cust-notes');
    const itemsListEl = document.getElementById('sum-items-list');
    const subEl = document.getElementById('sum-subtotal');
    const grandEl = document.getElementById('sum-grand-total');
    const upiLink = document.getElementById('upi-pay-link');

    if (custInfoEl) custInfoEl.textContent = `${name} (${phone})`;
    if (custAddrEl) custAddrEl.textContent = fullAddress;

    if (notesWrap && notesEl) {
        if (notes) {
            notesEl.textContent = notes;
            notesWrap.style.display = 'block';
        } else {
            notesWrap.style.display = 'none';
        }
    }

    if (itemsListEl) {
        itemsListEl.innerHTML = items.map((i) =>
            `<div>• ${escapeHtml(i.name)} (${escapeHtml(i.sizeLabel)}) × ${i.qty} — <strong>₹${i.unitPrice * i.qty}</strong></div>`
        ).join('');
    }

    if (subEl) subEl.textContent = `₹${subtotal}`;
    if (grandEl) grandEl.textContent = `₹${grandTotal}`;

    // Keep the exact same UPI redirect scheme & parameters
    if (upiLink) {
        upiLink.href = `upi://pay?pa=${UPI_ID}&pn=KB%20Savouries&am=${grandTotal}&cu=INR`;
    }

    state.currentOrderData = {
        name,
        phone,
        street,
        city,
        pincode,
        address: fullAddress,
        notes,
        items: items.map((i) => ({ ...i })),
        subtotal,
        deliveryCharges: DELIVERY_CHARGE,
        grandTotal
    };
}

// ==========================================================================
// UPI Redirect, Order Saving to Firestore & WhatsApp Confirmation
// ==========================================================================
function generateOrderRef() {
    const now = new Date();
    const yymmdd = `${String(now.getFullYear()).slice(-2)}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
    const rand = Math.floor(1000 + Math.random() * 9000);
    return `KBS-${yymmdd}-${rand}`;
}

async function ensureOrderSavedToFirestore(statusLabel = 'Placed (Pending WhatsApp Receipt)') {
    if (!state.currentUser || !state.currentOrderData) return null;
    if (state.isSavingOrder) return state.savedOrderDocId;

    if (state.savedOrderDocId) {
        try {
            await updateDoc(doc(db, 'users', state.currentUser.uid, 'orders', state.savedOrderDocId), {
                status: statusLabel,
                updatedAt: serverTimestamp()
            });
            await loadUserOrders();
        } catch (err) {
            console.warn('Could not update order status:', err);
        }
        return state.savedOrderDocId;
    }

    state.isSavingOrder = true;
    try {
        const orderRef = generateOrderRef();
        const orderPayload = {
            orderRef,
            userId: state.currentUser.uid,
            userEmail: state.currentUser.email || '',
            customerName: state.currentOrderData.name,
            customerPhone: state.currentOrderData.phone,
            deliveryAddress: state.currentOrderData.address,
            streetAddress: state.currentOrderData.street,
            city: state.currentOrderData.city,
            pincode: state.currentOrderData.pincode,
            notes: state.currentOrderData.notes || '',
            items: state.currentOrderData.items.map((i) => ({
                productId: i.productId,
                name: i.name,
                sizeLabel: i.sizeLabel,
                unitPrice: i.unitPrice,
                qty: i.qty,
                lineTotal: i.unitPrice * i.qty
            })),
            subtotal: state.currentOrderData.subtotal,
            deliveryCharges: state.currentOrderData.deliveryCharges,
            grandTotal: state.currentOrderData.grandTotal,
            paymentMethod: 'UPI',
            status: statusLabel,
            createdAtMs: Date.now(),
            createdAt: serverTimestamp()
        };

        const docRef = await addDoc(collection(db, 'users', state.currentUser.uid, 'orders'), orderPayload);
        state.savedOrderDocId = docRef.id;
        state.savedOrderRef = orderRef;

        const savedBanner = document.getElementById('order-saved-banner');
        const savedRefEl = document.getElementById('saved-order-ref');
        const freshBtn = document.getElementById('btn-start-fresh-order');
        if (savedRefEl) savedRefEl.textContent = `#${orderRef}`;
        if (savedBanner) savedBanner.style.display = 'block';
        if (freshBtn) freshBtn.style.display = 'inline-block';

        await loadUserOrders();
        return docRef.id;
    } catch (err) {
        console.error('Error saving order to Firestore:', err);
        showToast('Could not save order to history (check connection)');
        return null;
    } finally {
        state.isSavingOrder = false;
    }
}

window.handleUpiRedirectClick = function () {
    // Do not prevent default so the upi:// redirect fires immediately
    if (state.currentUser && state.currentOrderData) {
        ensureOrderSavedToFirestore('UPI Payment Initiated');
    }
};

window.copyUpiId = async function () {
    const btn = document.getElementById('copy-upi-btn');
    try {
        await navigator.clipboard.writeText(UPI_ID);
        if (btn) {
            btn.textContent = 'Copied!';
            setTimeout(() => { btn.textContent = 'Copy ID'; }, 1800);
        }
        showToast(`Copied UPI ID: ${UPI_ID}`, 'success');
    } catch {
        showToast(`UPI ID: ${UPI_ID}`);
    }
};

window.confirmAndSendWhatsAppOrder = async function () {
    refreshOrderSummaryDisplay();
    if (!state.currentOrderData) return;

    const btn = document.getElementById('btn-whatsapp-confirm');
    if (btn) {
        btn.disabled = true;
    }

    try {
        if (state.currentUser) {
            await ensureOrderSavedToFirestore('Confirmed via WhatsApp');
        }

        const { name, phone, address, notes, items, subtotal, deliveryCharges, grandTotal } = state.currentOrderData;
        const itemsText = items.map((i) => `• ${i.name} (${i.sizeLabel}) x ${i.qty} = ₹${i.unitPrice * i.qty}`).join('\n');
        const refLine = state.savedOrderRef ? `*Order Ref:* #${state.savedOrderRef}\n` : '';
        const notesLine = notes ? `*Special Notes:* ${notes}\n` : '';

        const msg = `*NEW ORDER - KB SAVOURIES*\n\n` +
            refLine +
            `*Customer Name:* ${name}\n` +
            `*Phone:* ${phone}\n` +
            `*Delivery Address:* ${address}\n` +
            notesLine +
            `\n*Order Details:*\n${itemsText}\n\n` +
            `*Items Subtotal:* ₹${subtotal}\n` +
            `*Delivery Charges:* ₹${deliveryCharges}\n` +
            `*Grand Total:* ₹${grandTotal}\n\n` +
            `_Payment completed via UPI. Receipt screenshot attached._`;

        window.open(`https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(msg)}`, '_blank');

        const freshBtn = document.getElementById('btn-start-fresh-order');
        if (freshBtn) freshBtn.style.display = 'inline-block';
    } finally {
        if (btn) btn.disabled = false;
    }
};

window.startNewOrderAfterCheckout = function () {
    state.cart = {};
    resetSavedCheckoutOrderFlag();
    saveCartToStorage();
    goToCheckoutStep(1);
    renderAllCartUI();
    closeCartDrawer();
    showToast('Ready for a new order!', 'success');
};

// ==========================================================================
// Firebase Authentication & Firestore User Profile / Order History
// ==========================================================================
function mapAuthError(code) {
    switch (code) {
        case 'auth/email-already-in-use':
            return 'An account with this email already exists. Try signing in instead.';
        case 'auth/invalid-email':
            return 'Please enter a valid email address.';
        case 'auth/weak-password':
            return 'Password should be at least 6 characters long.';
        case 'auth/user-not-found':
        case 'auth/wrong-password':
        case 'auth/invalid-credential':
            return 'Incorrect email or password. Please double-check and try again.';
        case 'auth/too-many-requests':
            return 'Too many attempts. Please wait a moment before trying again.';
        case 'auth/operation-not-allowed':
            return 'Email/Password sign-in needs to be enabled in Firebase Console (Authentication → Sign-in method). You can still checkout as a guest!';
        default:
            return 'Unable to complete authentication right now. Please try again.';
    }
}

function setAuthAlert(type, message) {
    const errBox = document.getElementById('auth-error-box');
    const okBox = document.getElementById('auth-success-box');
    if (errBox) errBox.style.display = 'none';
    if (okBox) okBox.style.display = 'none';

    if (!message) return;
    const target = type === 'success' ? okBox : errBox;
    if (target) {
        target.textContent = message;
        target.style.display = 'block';
    }
}

window.openAuthModal = function (mode = 'signin') {
    setAuthAlert(null, '');
    switchAuthMode(mode);
    const overlay = document.getElementById('auth-modal-overlay');
    if (overlay) overlay.style.display = 'flex';
};

window.closeAuthModal = function () {
    const overlay = document.getElementById('auth-modal-overlay');
    if (overlay) overlay.style.display = 'none';
};

window.switchAuthMode = function (mode) {
    const isSignup = mode === 'signup';
    document.getElementById('tab-signin')?.classList.toggle('active', !isSignup);
    document.getElementById('tab-signup')?.classList.toggle('active', isSignup);
    document.getElementById('signin-form').style.display = isSignup ? 'none' : 'flex';
    document.getElementById('signup-form').style.display = isSignup ? 'flex' : 'none';
    document.getElementById('auth-modal-heading').textContent = isSignup ? 'Create Your Account' : 'Welcome Back';
    setAuthAlert(null, '');
};

window.togglePasswordVisibility = function (inputId, btn) {
    const input = document.getElementById(inputId);
    if (!input) return;
    const showing = input.type === 'text';
    input.type = showing ? 'password' : 'text';
    if (btn) btn.textContent = showing ? 'Show' : 'Hide';
};

window.handleSignUpSubmit = async function (e) {
    e.preventDefault();
    setAuthAlert(null, '');

    const fullName = document.getElementById('signup-name').value.trim();
    const phone = document.getElementById('signup-phone').value.trim();
    const email = document.getElementById('signup-email').value.trim();
    const password = document.getElementById('signup-password').value;
    const submitBtn = document.getElementById('btn-signup-submit');

    if (!fullName || !phone || !email || password.length < 6) {
        setAuthAlert('error', 'Please fill all fields and use a password of at least 6 characters.');
        return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Creating Account...';

    try {
        const cred = await createUserWithEmailAndPassword(auth, email, password);
        await updateProfile(cred.user, { displayName: fullName });

        // Create user profile document in Firestore
        const profileData = {
            uid: cred.user.uid,
            fullName,
            phone,
            email,
            address: document.getElementById('cust-address')?.value.trim() || '',
            city: document.getElementById('cust-city')?.value.trim() || '',
            pincode: document.getElementById('cust-pincode')?.value.trim() || '',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
        };
        await setDoc(doc(db, 'users', cred.user.uid), profileData, { merge: true });
        state.userProfile = profileData;

        fillCheckoutFormFromProfile(profileData);
        closeAuthModal();
        showToast(`Welcome to KB Savouries, ${fullName.split(' ')[0]}!`, 'success');
    } catch (err) {
        console.error('Sign up error:', err);
        setAuthAlert('error', mapAuthError(err.code));
    } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Create Account';
    }
};

window.handleSignInSubmit = async function (e) {
    e.preventDefault();
    setAuthAlert(null, '');

    const email = document.getElementById('signin-email').value.trim();
    const password = document.getElementById('signin-password').value;
    const submitBtn = document.getElementById('btn-signin-submit');

    submitBtn.disabled = true;
    submitBtn.textContent = 'Signing In...';

    try {
        const cred = await signInWithEmailAndPassword(auth, email, password);
        closeAuthModal();
        const firstName = (cred.user.displayName || email.split('@')[0]).split(' ')[0];
        showToast(`Signed in as ${firstName}`, 'success');
    } catch (err) {
        console.error('Sign in error:', err);
        setAuthAlert('error', mapAuthError(err.code));
    } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Sign In';
    }
};

window.handlePasswordReset = async function () {
    const email = document.getElementById('signin-email')?.value.trim();
    if (!email) {
        setAuthAlert('error', 'Enter your email address above first, then click Forgot password.');
        return;
    }
    try {
        await sendPasswordResetEmail(auth, email);
        setAuthAlert('success', `Password reset link sent to ${email}. Check your inbox.`);
    } catch (err) {
        setAuthAlert('error', mapAuthError(err.code));
    }
};

window.handleSignOut = async function () {
    try {
        await signOut(auth);
        closeAccountDrawer();
        showToast('Signed out');
    } catch (err) {
        console.error('Sign out error:', err);
    }
};

window.handleHeaderAuthClick = function () {
    if (state.currentUser) {
        openAccountDrawer('orders');
    } else {
        openAuthModal('signin');
    }
};

async function loadUserProfile(user) {
    if (!user) return;
    try {
        const snap = await getDoc(doc(db, 'users', user.uid));
        if (snap.exists()) {
            state.userProfile = snap.data();
        } else {
            state.userProfile = {
                uid: user.uid,
                fullName: user.displayName || '',
                email: user.email || '',
                phone: '',
                address: '',
                city: '',
                pincode: ''
            };
        }
        fillCheckoutFormFromProfile(state.userProfile);
        fillAccountProfileForm(state.userProfile);
        updateAccountUI();
    } catch (err) {
        console.error('Error loading user profile from Firestore:', err);
    }
}

async function saveCheckoutDetailsToFirestore(details, showFeedback = true) {
    if (!state.currentUser) return;
    try {
        const payload = {
            uid: state.currentUser.uid,
            email: state.currentUser.email || '',
            fullName: details.fullName || '',
            phone: details.phone || '',
            address: details.address || '',
            city: details.city || '',
            pincode: details.pincode || '',
            updatedAt: serverTimestamp()
        };
        await setDoc(doc(db, 'users', state.currentUser.uid), payload, { merge: true });
        state.userProfile = { ...(state.userProfile || {}), ...payload };
        fillCheckoutFormFromProfile(state.userProfile);
        fillAccountProfileForm(state.userProfile);
        updateAccountUI();
        if (showFeedback) {
            showToast('Checkout details saved to your account', 'success');
        }
    } catch (err) {
        console.error('Error saving checkout profile:', err);
        if (showFeedback) {
            showToast('Could not save profile right now');
        }
    }
}

window.saveAccountProfile = async function (e) {
    if (e) e.preventDefault();
    if (!state.currentUser) return;

    const btn = document.getElementById('btn-save-profile');
    if (btn) {
        btn.disabled = true;
        btn.textContent = 'Saving...';
    }

    try {
        const fullName = document.getElementById('prof-name').value.trim();
        const phone = document.getElementById('prof-phone').value.trim();
        const address = document.getElementById('prof-address').value.trim();
        const city = document.getElementById('prof-city').value.trim();
        const pincode = document.getElementById('prof-pincode').value.trim();

        if (fullName && state.currentUser.displayName !== fullName) {
            await updateProfile(state.currentUser, { displayName: fullName }).catch(() => {});
        }

        await saveCheckoutDetailsToFirestore({ fullName, phone, address, city, pincode }, true);
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.textContent = 'Save Checkout Details';
        }
    }
};

function fillCheckoutFormFromProfile(profile) {
    if (!profile) return;
    const setIfEmptyOrLoaded = (id, val) => {
        const el = document.getElementById(id);
        if (el && val && !el.value.trim()) {
            el.value = val;
        }
    };
    setIfEmptyOrLoaded('cust-name', profile.fullName);
    setIfEmptyOrLoaded('cust-phone', profile.phone);
    setIfEmptyOrLoaded('cust-address', profile.address);
    setIfEmptyOrLoaded('cust-city', profile.city);
    setIfEmptyOrLoaded('cust-pincode', profile.pincode);
}

function fillAccountProfileForm(profile) {
    if (!profile) return;
    const setVal = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.value = val || '';
    };
    setVal('prof-name', profile.fullName);
    setVal('prof-phone', profile.phone);
    setVal('prof-address', profile.address);
    setVal('prof-city', profile.city);
    setVal('prof-pincode', profile.pincode);
}

window.loadUserOrders = async function () {
    const listEl = document.getElementById('order-history-list');
    if (!state.currentUser) {
        state.userOrders = [];
        updateAccountUI();
        return;
    }

    if (listEl) {
        listEl.innerHTML = `<div class="panel-caption" style="padding: 16px 0;">Loading your order history...</div>`;
    }

    try {
        const ordersRef = collection(db, 'users', state.currentUser.uid, 'orders');
        const q = query(ordersRef, orderBy('createdAtMs', 'desc'));
        const snap = await getDocs(q);

        state.userOrders = snap.docs.map((docSnap) => ({
            id: docSnap.id,
            ...docSnap.data()
        }));

        renderOrderHistoryList();
        updateAccountUI();
    } catch (err) {
        console.error('Error loading order history:', err);
        if (listEl) {
            listEl.innerHTML = `<div class="panel-caption">Unable to load orders right now. Please try refreshing.</div>`;
        }
    }
};

function renderOrderHistoryList() {
    const listEl = document.getElementById('order-history-list');
    if (!listEl) return;

    if (!state.userOrders || state.userOrders.length === 0) {
        listEl.innerHTML = `
            <div class="drawer-empty-state" style="padding: 32px 12px;">
                <div class="empty-bag-icon">📦</div>
                <h3>No orders yet</h3>
                <p>Once you place an order while signed in, it will appear here for quick reordering.</p>
                <button type="button" class="btn-primary" onclick="closeAccountDrawer()">Start Ordering</button>
            </div>
        `;
        return;
    }

    listEl.innerHTML = state.userOrders.map((order, idx) => {
        const dateStr = order.createdAtMs
            ? new Date(order.createdAtMs).toLocaleString('en-IN', {
                day: '2-digit',
                month: 'short',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit'
            })
            : 'Recent Order';

        const itemsHtml = (order.items || []).map((i) =>
            `<div>• ${escapeHtml(i.name)} (${escapeHtml(i.sizeLabel)}) × ${i.qty} — ₹${i.lineTotal || (i.unitPrice * i.qty)}</div>`
        ).join('');

        return `
            <div class="history-order-card">
                <div class="history-card-top">
                    <div>
                        <div class="history-order-ref">#${escapeHtml(order.orderRef || order.id.slice(0, 8))}</div>
                        <div class="history-order-date">${escapeHtml(dateStr)}</div>
                    </div>
                    <span class="history-status-badge">${escapeHtml(order.status || 'Placed')}</span>
                </div>
                <div class="history-items">${itemsHtml}</div>
                <div class="history-address">📍 ${escapeHtml(order.deliveryAddress || '')}</div>
                <div class="history-card-bottom">
                    <span class="history-total">Total: ₹${order.grandTotal || 0}</span>
                    <button type="button" class="btn-outline-sm" onclick="reorderFromHistory(${idx})">↻ Reorder</button>
                </div>
            </div>
        `;
    }).join('');
}

window.reorderFromHistory = function (orderIdx) {
    const order = state.userOrders[orderIdx];
    if (!order || !Array.isArray(order.items)) return;

    let addedCount = 0;
    order.items.forEach((histItem) => {
        const prod = PRODUCTS.find((p) => p.id === histItem.productId);
        if (!prod) return;

        const sizeIdx = prod.sizes.findIndex((s) => s.weight === histItem.sizeLabel);
        const validSizeIdx = sizeIdx >= 0 ? sizeIdx : 0;
        const sizeObj = prod.sizes[validSizeIdx];
        const key = getVariantKey(prod.id, validSizeIdx);
        const { plainName } = parseProductName(prod.name);
        const qty = Math.max(1, parseInt(histItem.qty, 10) || 1);

        if (state.cart[key]) {
            state.cart[key].qty += qty;
        } else {
            state.cart[key] = {
                key,
                productId: prod.id,
                sizeIndex: validSizeIdx,
                name: plainName,
                sizeLabel: sizeObj.weight,
                unitPrice: sizeObj.price,
                qty,
                image: prod.image
            };
        }
        addedCount += qty;
    });

    if (addedCount > 0) {
        resetSavedCheckoutOrderFlag();
        saveCartToStorage();
        renderAllCartUI();
        closeAccountDrawer();
        openCartDrawer(1);
        showToast('Items added to your cart!', 'success');
    } else {
        showToast('Some items in this past order are no longer available.');
    }
};

function updateAccountUI() {
    const user = state.currentUser;
    const authHeaderBtn = document.getElementById('auth-header-btn');
    const authHeaderLabel = document.getElementById('auth-header-label');
    const ordersHeaderBtn = document.getElementById('orders-header-btn');
    const ordersCountBadge = document.getElementById('header-orders-count');

    const checkoutAuthBanner = document.getElementById('checkout-auth-banner');
    const checkoutSignedInBanner = document.getElementById('checkout-signed-in-banner');
    const checkoutUserBadge = document.getElementById('checkout-user-badge');
    const saveProfileLabel = document.getElementById('save-profile-label');

    const acctNameEl = document.getElementById('account-user-name');
    const acctEmailEl = document.getElementById('account-user-email');
    const acctAvatarEl = document.getElementById('account-avatar-initials');

    if (user) {
        const displayName = state.userProfile?.fullName || user.displayName || user.email?.split('@')[0] || 'Account';
        const firstName = displayName.split(' ')[0];
        const initials = displayName
            .split(' ')
            .filter(Boolean)
            .slice(0, 2)
            .map((w) => w[0].toUpperCase())
            .join('') || 'KB';

        if (authHeaderBtn) authHeaderBtn.classList.add('is-signed-in');
        if (authHeaderLabel) authHeaderLabel.textContent = firstName;
        if (ordersHeaderBtn) ordersHeaderBtn.style.display = 'inline-flex';
        if (ordersCountBadge) {
            const count = state.userOrders.length;
            ordersCountBadge.textContent = String(count);
            ordersCountBadge.style.display = count > 0 ? 'inline-flex' : 'none';
        }

        if (checkoutAuthBanner) checkoutAuthBanner.style.display = 'none';
        if (checkoutSignedInBanner) checkoutSignedInBanner.style.display = 'flex';
        if (checkoutUserBadge) checkoutUserBadge.textContent = displayName;
        if (saveProfileLabel) saveProfileLabel.style.display = 'flex';

        if (acctNameEl) acctNameEl.textContent = displayName;
        if (acctEmailEl) acctEmailEl.textContent = user.email || '';
        if (acctAvatarEl) acctAvatarEl.textContent = initials;
    } else {
        if (authHeaderBtn) authHeaderBtn.classList.remove('is-signed-in');
        if (authHeaderLabel) authHeaderLabel.textContent = 'Sign In';
        if (ordersHeaderBtn) ordersHeaderBtn.style.display = 'none';

        if (checkoutAuthBanner) checkoutAuthBanner.style.display = 'flex';
        if (checkoutSignedInBanner) checkoutSignedInBanner.style.display = 'none';
        if (saveProfileLabel) saveProfileLabel.style.display = 'none';
    }
}

window.openAccountDrawer = function (tab = 'orders') {
    if (!state.currentUser) {
        openAuthModal('signin');
        return;
    }
    closeCartDrawer();
    switchAccountTab(tab);

    const backdrop = document.getElementById('account-drawer-backdrop');
    const drawer = document.getElementById('account-drawer');
    if (backdrop) backdrop.style.display = 'block';
    if (drawer) {
        drawer.classList.add('open');
        drawer.setAttribute('aria-hidden', 'false');
    }
    document.body.style.overflow = 'hidden';

    if (tab === 'orders') {
        loadUserOrders();
    }
};

window.closeAccountDrawer = function () {
    const backdrop = document.getElementById('account-drawer-backdrop');
    const drawer = document.getElementById('account-drawer');
    if (backdrop) backdrop.style.display = 'none';
    if (drawer) {
        drawer.classList.remove('open');
        drawer.setAttribute('aria-hidden', 'true');
    }
    document.body.style.overflow = '';
};

window.switchAccountTab = function (tab) {
    const isOrders = tab === 'orders';
    document.getElementById('acct-tab-orders')?.classList.toggle('active', isOrders);
    document.getElementById('acct-tab-profile')?.classList.toggle('active', !isOrders);
    const ordersPanel = document.getElementById('acct-panel-orders');
    const profPanel = document.getElementById('acct-panel-profile');
    if (ordersPanel) ordersPanel.style.display = isOrders ? 'block' : 'none';
    if (profPanel) profPanel.style.display = isOrders ? 'none' : 'block';
};

// ==========================================================================
// Initialization
// ==========================================================================
export function initOrderStorefront() {
    loadCartFromStorage();

    // Optional deep-link support from landing page menu cards (?product=...)
    try {
        const params = new URLSearchParams(window.location.search);
        const linkedProduct = params.get('product');
        if (linkedProduct) {
            const matched = PRODUCTS.find((p) => p.id === linkedProduct);
            if (matched) {
                state.activeCategory = CATEGORY_MAP[matched.id] || 'all';
                document.querySelectorAll('.category-pill').forEach((btn) => {
                    btn.classList.toggle('active', btn.dataset.category === state.activeCategory);
                });
            }
        }
    } catch {}

    renderAllCartUI();
    updateAccountUI();

    onAuthStateChanged(auth, async (user) => {
        state.currentUser = user || null;
        if (user) {
            updateAccountUI();
            await Promise.all([
                loadUserProfile(user),
                loadUserOrders()
            ]);
        } else {
            state.userProfile = null;
            state.userOrders = [];
            updateAccountUI();
            renderOrderHistoryList();
        }
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            closeCartDrawer();
            closeAccountDrawer();
            closeAuthModal();
        }
    });
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initOrderStorefront);
} else {
    initOrderStorefront();
}

import { savePayTokens } from "../pay-later.js?v=20261235";
import { BASE_URL, getActiveSession, setActiveSession } from "../config/api.js?v=20261235";
import { esc } from "../ui.js?v=20261235";
import { loadCatalogProducts, freeShipOf } from "./product.js?v=20261240";
import { mountCheckoutAddress } from "./address.js?v=20261235";
import { getPaymentConfig, payWithMidtransSnap } from "../midtrans.js?v=20261238";

// ─── Alert helper ──────────────────────────────────────────────────────────
function showAlert(message, type) {
  const container = document.getElementById('alert-container') || document.body;
  const div = document.createElement('div');
  div.className = `alert alert-${type}`;
  div.textContent = message;
  container.prepend(div);
  setTimeout(() => div.remove(), 4000);
}

// ─── Cart key per-user (buyer dan seller) ──────────────────────────────────
function getCartKey() {
  const session = getActiveSession();
  if (!session || !session.user || (session.user.role !== 'buyer' && session.user.role !== 'seller')) return null;
  return `vendora_cart_${session.user.id}`;
}

function loadCart() {
  const key = getCartKey();
  if (!key) return [];
  try {
    const items = JSON.parse(localStorage.getItem(key) || '[]');
    // Produk contoh lama (m1, m2, …) sudah diganti produk asli toko Apple
    return Array.isArray(items) ? items.filter(i => i && !/^m\d+$/.test(String(i.id))) : [];
  } catch (e) {
    return [];
  }
}

let cart = loadCart();

function saveCart() {
  const key = getCartKey();
  if (!key) return; // admin tidak bisa save cart
  try {
    localStorage.setItem(key, JSON.stringify(cart));
  } catch (e) {}
}


// ─── Public: init (attaches checkout button) ────────────────────────────────
export function initCart() {
  // Reload cart dari key yang benar sesuai user yang sedang login
  cart = loadCart();
  updateCartUI();

  const checkoutBtn = document.getElementById('checkout-btn');
  if (checkoutBtn) {
    checkoutBtn.addEventListener('click', executeCheckout);
  }
}

// Kunci baris keranjang: ID produk + variasi
export function cartKeyOf(item) {
  if (item.key) return item.key;
  return item.variant ? `${item.id}::${item.variant}` : item.id;
}

// ─── Public: add item ────────────────────────────────────────────────────────
export function addToCart(product, qty = 1) {
  qty = Math.max(1, parseInt(qty, 10) || 1);
  const session = getActiveSession();
  if (!session || !session.user) {
    showAlert('Silakan login terlebih dahulu untuk belanja.', 'error');
    return false;
  }

  // Hanya buyer dan seller yang bisa tambah ke keranjang
  if (session.user.role !== 'buyer' && session.user.role !== 'seller') {
    showAlert('Role Anda tidak memiliki akses untuk berbelanja.', 'error');
    return false;
  }

  // Jika seller, tidak boleh membeli produk dari toko sendiri
  if (session.user.role === 'seller' && session.user.shop_id) {
    if (product.shopId && product.shopId === session.user.shop_id) {
      showAlert('Anda tidak dapat membeli produk dari toko Anda sendiri.', 'error');
      return false;
    }
  }

  // Variasi berbeda (mis. Burgundy 256 GB vs Silver 512 GB) = baris keranjang berbeda
  const key = cartKeyOf(product);
  const existing = cart.find(item => cartKeyOf(item) === key);
  if (existing) {
    existing.quantity += qty;
    existing.selected = true;
  } else {
    cart.push({
      key,
      id:       product.id,
      name:     product.name,
      variant:  product.variant || '',
      options:  product.options || null,
      price:    product.price,
      image:    product.image  || 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=120&q=80',
      shopName: product.shopName || '',
      shopId:   product.shopId   || '',
      quantity: qty,
      selected: true
    });
  }
  saveCart();
  updateCartUI();
  return true;
}

// ─── Public: beli sekarang (checkout hanya barang ini) ──────────────────────
export async function buyNow(product, qty = 1) {
  if (!addToCart(product, qty)) return false;
  // Seperti "Beli Sekarang" di marketplace: hanya barang ini yang dicheckout,
  // barang lain di keranjang tetap tersimpan (tidak terpilih).
  const key = cartKeyOf(product);
  cart.forEach(item => { item.selected = cartKeyOf(item) === key; });
  saveCart();
  updateCartUI();
  await executeCheckout();
  return true;
}

// ─── Public: update UI ──────────────────────────────────────────────────────
export async function updateCartUI() {
  const cartItemsEl   = document.getElementById('cart-items');
  const cartEmptyEl   = document.getElementById('cart-empty-state');
  const cartCountEl   = document.getElementById('cart-count');
  const cartPillEl    = document.getElementById('cart-pill-count');
  const cartSubEl     = document.getElementById('cart-subtotal');
  const cartTotalEl   = document.getElementById('cart-total');
  const checkoutBtn   = document.getElementById('checkout-btn');

  // Calculate totals
  let total      = 0;
  let totalItems = 0;
  cart.forEach(item => {
    if (item.selected === undefined) item.selected = true; // default if old data
    if (item.selected) {
      total      += item.price * item.quantity;
      totalItems += item.quantity;
    }
  });

  // Update badge (nav)
  if (cartCountEl) {
    cartCountEl.textContent = totalItems > 99 ? '99+' : totalItems;
    cartCountEl.classList.toggle('visible', totalItems > 0);
  }
  if (cartPillEl) cartPillEl.textContent = `${totalItems} item`;

  // Update totals
  const fmt = n => `Rp ${n.toLocaleString('id-ID')}`;
  if (cartSubEl)   cartSubEl.textContent  = fmt(total);
  if (cartTotalEl) cartTotalEl.textContent = fmt(total);
  if (checkoutBtn) checkoutBtn.disabled   = totalItems === 0;

  // Render items
  if (!cartItemsEl) return;

  if (cart.length === 0) {
    // Show empty state
    if (cartEmptyEl) cartEmptyEl.style.display = '';
    // Clear any old items (keep empty state node)
    Array.from(cartItemsEl.children).forEach(child => {
      if (child.id !== 'cart-empty-state') child.remove();
    });
    return;
  }

  // Hide empty state
  if (cartEmptyEl) cartEmptyEl.style.display = 'none';

  // Build items HTML
  let html = '';
  cart.forEach(item => {
    const itemTotal = item.price * item.quantity;
    const checkedHtml = item.selected ? 'checked' : '';
    html += `
      <div class="cart-item${item.selected ? '' : ' is-unselected'}" data-cart-id="${esc(cartKeyOf(item))}">
        <input type="checkbox" class="cart-item-checkbox" data-id="${esc(cartKeyOf(item))}" ${checkedHtml} aria-label="Pilih ${esc(item.name)} untuk checkout">
        <img class="cart-item-img" src="${esc(item.image)}" alt="" loading="lazy"
             onerror="this.onerror=null;this.src='https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=120&q=80'">
        <div class="cart-item-info">
          <div class="cart-item-name" title="${esc(item.name)}">${esc(item.name)}</div>
          ${item.variant ? `<div class="cart-item-variant">Variasi: ${esc(item.variant)}</div>` : ''}
          ${item.shopName ? `<div class="cart-item-shop">${esc(item.shopName)}</div>` : ''}
          <div class="cart-item-row">
            <div class="cart-item-qty" role="group" aria-label="Jumlah">
              <button class="qty-btn btn-qty-minus" data-id="${esc(cartKeyOf(item))}" type="button" aria-label="Kurangi">−</button>
              <span class="qty-value">${item.quantity}</span>
              <button class="qty-btn btn-qty-plus"  data-id="${esc(cartKeyOf(item))}" type="button" aria-label="Tambah">+</button>
            </div>
            <div class="cart-item-price"><strong>${fmt(itemTotal)}</strong></div>
          </div>
        </div>
        <button class="cart-item-remove btn-cart-remove" data-id="${esc(cartKeyOf(item))}" type="button" title="Hapus" aria-label="Hapus ${esc(item.name)}">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
            <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/>
            <path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/>
          </svg>
        </button>
      </div>
    `;
  });

  // Replace rendered items (keep cart-empty-state node)
  Array.from(cartItemsEl.children).forEach(child => {
    if (child.id !== 'cart-empty-state') child.remove();
  });
  cartItemsEl.insertAdjacentHTML('afterbegin', html);

  // Checkbox listeners
  cartItemsEl.querySelectorAll('.cart-item-checkbox').forEach(cb => {
    cb.addEventListener('change', (e) => {
      const id = e.target.dataset.id;
      const item = cart.find(i => cartKeyOf(i) === id);
      if (item) {
        item.selected = e.target.checked;
        saveCart();
        updateCartUI();
      }
    });
  });

  // Qty minus buttons
  cartItemsEl.querySelectorAll('.btn-qty-minus').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.id;
      const item = cart.find(i => cartKeyOf(i) === id);
      if (!item) return;
      if (item.quantity > 1) { item.quantity--; } else { cart = cart.filter(i => cartKeyOf(i) !== id); }
      saveCart();
      updateCartUI();
    });
  });

  // Qty plus buttons
  cartItemsEl.querySelectorAll('.btn-qty-plus').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.id;
      const item = cart.find(i => cartKeyOf(i) === id);
      if (item) { item.quantity++; saveCart(); updateCartUI(); }
    });
  });

  // Remove buttons
  cartItemsEl.querySelectorAll('.btn-cart-remove').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.id;
      cart = cart.filter(i => cartKeyOf(i) !== id);
      saveCart();
      updateCartUI();
    });
  });

  // ─── Real-time Stock Validation ──────────────────────────────────────────
  if (cart.length === 0) return;

  try {
    const res = await fetch(`${BASE_URL}/products`);
    const data = await res.json();
    const products = data.data || [];
    const stockMap = {};
    products.forEach(p => stockMap[p.id] = p.stock);

    let hasOutOfStock = false;
    let hasInvalidQuantity = false;

    cart.forEach(item => {
      const itemEl = cartItemsEl.querySelector(`.cart-item[data-cart-id="${CSS.escape(cartKeyOf(item))}"]`);
      if (!itemEl) return;

      const stock = stockMap[item.id];
      // Jika produk tidak ada di database (dihapus) atau stoknya 0
      if (stock === undefined || stock === 0) {
        if (item.selected) hasOutOfStock = true;
        itemEl.style.opacity = '0.6';
        itemEl.style.border = '1.5px solid #F87171';
        
        let badge = itemEl.querySelector('.stock-warning-badge');
        if (!badge) {
          badge = document.createElement('span');
          badge.className = 'stock-warning-badge';
          badge.style = 'background:#EF4444; color:white; font-size:10px; font-weight:700; padding:2px 6px; border-radius:4px; margin-top:4px; display:inline-block;';
          badge.textContent = 'Stok habis';
          itemEl.querySelector('.cart-item-info').appendChild(badge);
        }
      } else if (stock < item.quantity) {
        if (item.selected) hasInvalidQuantity = true;
        itemEl.style.border = '1.5px solid #FBBF24';
        
        let badge = itemEl.querySelector('.stock-warning-badge');
        if (!badge) {
          badge = document.createElement('span');
          badge.className = 'stock-warning-badge';
          badge.style = 'background:#F59E0B; color:white; font-size:10px; font-weight:700; padding:2px 6px; border-radius:4px; margin-top:4px; display:inline-block;';
          itemEl.querySelector('.cart-item-info').appendChild(badge);
        }
        badge.textContent = `Hanya sisa ${stock}!`;
      } else {
        itemEl.style.opacity = '1';
        itemEl.style.border = '';
        const badge = itemEl.querySelector('.stock-warning-badge');
        if (badge) badge.remove();
      }
    });

    if (checkoutBtn) {
      const hasSelected = cart.some(item => item.selected);
      if (!hasSelected) {
        checkoutBtn.disabled = true;
        checkoutBtn.innerHTML = 'Lanjut ke pembayaran <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>';
      } else if (hasOutOfStock) {
        checkoutBtn.disabled = true;
        checkoutBtn.textContent = 'Ada barang habis';
      } else if (hasInvalidQuantity) {
        checkoutBtn.disabled = true;
        checkoutBtn.textContent = 'Stok tidak cukup';
      } else {
        checkoutBtn.disabled = false;
        checkoutBtn.innerHTML = 'Lanjut ke pembayaran <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>';
      }
    }

  } catch (err) {
    console.warn('Real-time stock validation failed:', err);
  }
}

// ─── Checkout ────────────────────────────────────────────────────────────────
export async function executeCheckout() {
  const session = getActiveSession();
  if (!session) {
    showAlert("Silakan login terlebih dahulu untuk melanjutkan checkout.", "error");
    setTimeout(() => { window.location.href = 'login.html'; }, 1800);
    return;
  }

  // Buka Checkout Confirmation Modal (sebelumnya snap-modal)
  const selectedCart = cart.filter(item => item.selected);
  if (selectedCart.length === 0) {
    showAlert("Pilih minimal satu barang untuk di-checkout.", "error");
    return;
  }
  
  const totalAmount = selectedCart.reduce((sum, item) => sum + (item.price * item.quantity), 0);
  const snapModal = document.getElementById('snap-modal');
  const snapAmountDisplay = document.getElementById('snap-amount-display');
  
  if (snapModal && snapAmountDisplay) {
    snapAmountDisplay.textContent = 'Rp ' + totalAmount.toLocaleString('id-ID');
    
    const addressPicker = mountCheckoutAddress(document.getElementById('checkout-address'), {
      user: session.user,
      onChange: (address) => {
        const s = getActiveSession();
        if (s) { s.user = { ...s.user, address }; setActiveSession(s); }
      },
    });

    // Ringkasan barang yang dipilih
    const itemsEl = document.getElementById('checkout-items');
    if (itemsEl) {
      itemsEl.innerHTML = selectedCart.map(item => `
        <li>
          <img src="${esc(item.image)}" alt="" onerror="this.style.visibility='hidden'">
          <div><b>${esc(item.name)}</b>${item.variant ? `<small>Variasi: ${esc(item.variant)}</small>` : ''}<small>${item.quantity} × Rp ${Number(item.price).toLocaleString('id-ID')}</small></div>
          <span>Rp ${(item.price * item.quantity).toLocaleString('id-ID')}</span>
        </li>`).join('');
    }
    const subEl = document.getElementById('checkout-subtotal');
    if (subEl) subEl.textContent = 'Rp ' + totalAmount.toLocaleString('id-ID');

    // Pesanan dipisah per toko, jadi ongkir dihitung per toko
    const courierSelect = document.getElementById('checkout-courier-select');
    const shipCostEl = document.getElementById('checkout-shipping-cost');
    const shipLabelEl = document.getElementById('checkout-shipping-label');
    const shopCount = new Set(selectedCart.map(item => item.shopId || item.shopName || item.id)).size || 1;

    // Voucher toko: satu kode per toko. Potongan di sini hanya pratinjau dari server;
    // saat bayar, server menghitung ulang dari harga di database.
    const shopGroups = [];
    selectedCart.forEach(item => {
      if (!item.shopId) return;
      let g = shopGroups.find(x => x.shopId === item.shopId);
      if (!g) { g = { shopId: item.shopId, shopName: item.shopName || 'Toko', subtotal: 0 }; shopGroups.push(g); }
      g.subtotal += item.price * item.quantity;
    });
    const applied = {}; // shopId → { code, discount }
    const voucherTotal = () => Object.values(applied).reduce((s, v) => s + v.discount, 0);

    const refreshGrandTotal = () => {
      const opt = courierSelect ? courierSelect.options[courierSelect.selectedIndex] : null;
      const perShop = opt ? (parseFloat(opt.dataset.cost || '18000') || 18000) : 18000;
      const shipCost = perShop * shopCount;
      const discount = voucherTotal();
      // Gratis ongkir (ditanggung penjual): sama dengan aturan server — belanja per toko
      // setelah voucher >= minimal, subsidi = min(ongkir toko, batas subsidi)
      const subsidy = shopGroups.reduce((sum, g) => {
        const fs = freeShipOf(g.shopId);
        const goods = g.subtotal - ((applied[g.shopId] && applied[g.shopId].discount) || 0);
        return fs && goods >= (fs.min_order || 0) ? sum + Math.floor(Math.min(perShop, fs.max_subsidy)) : sum;
      }, 0);
      const fsRow = document.getElementById('checkout-freeship-row');
      if (fsRow) {
        fsRow.hidden = !subsidy;
        document.getElementById('checkout-freeship-total').textContent = '−Rp ' + subsidy.toLocaleString('id-ID');
      }
      if (shipCostEl) shipCostEl.textContent = 'Rp ' + shipCost.toLocaleString('id-ID');
      if (shipLabelEl) shipLabelEl.textContent = shopCount > 1 ? `Ongkos kirim (${shopCount} toko)` : 'Ongkos kirim';
      const vRow = document.getElementById('checkout-voucher-row');
      if (vRow) {
        vRow.hidden = !discount;
        document.getElementById('checkout-voucher-total').textContent = '−Rp ' + discount.toLocaleString('id-ID');
      }
      snapAmountDisplay.textContent = 'Rp ' + (totalAmount - discount + shipCost - subsidy).toLocaleString('id-ID');
    };

    const vBox = document.getElementById('checkout-vouchers');
    const renderVouchers = () => {
      if (!vBox) return;
      vBox.innerHTML = shopGroups.map((g, i) => {
        const a = applied[g.shopId];
        const label = shopGroups.length > 1 ? `Voucher ${esc(g.shopName)}` : 'Voucher toko';
        return a ? `
          <div class="cv-row cv-row--applied">
            <span class="cv-label">${label}</span>
            <span class="cv-chip"><b>${esc(a.code)}</b> −Rp ${a.discount.toLocaleString('id-ID')}</span>
            <button type="button" class="cv-remove" data-cv-remove="${esc(g.shopId)}" aria-label="Lepas voucher ${esc(a.code)}">Lepas</button>
          </div>` : `
          <form class="cv-row" data-cv-shop="${esc(g.shopId)}" novalidate>
            <label class="cv-label" for="cv-input-${i}">${label}</label>
            <div class="cv-field">
              <input id="cv-input-${i}" class="auth-input" type="text" autocapitalize="characters" autocomplete="off" maxlength="20" placeholder="Masukkan kode">
              <button type="submit" class="btn-line btn-line--sm">Pakai</button>
            </div>
            <p class="cv-msg" role="status" aria-live="polite"></p>
          </form>`;
      }).join('');
    };
    if (vBox) {
      vBox.onsubmit = async (e) => {
        e.preventDefault();
        const form = e.target.closest('[data-cv-shop]');
        if (!form) return;
        const g = shopGroups.find(x => x.shopId === form.dataset.cvShop);
        const input = form.querySelector('input');
        const msg = form.querySelector('.cv-msg');
        const btn = form.querySelector('button');
        const code = input.value.trim().toUpperCase();
        if (!code) { input.focus(); return; }
        btn.disabled = true;
        msg.textContent = 'Memeriksa…';
        msg.classList.remove('is-error');
        try {
          const res = await fetch(`${BASE_URL}/vouchers/validate`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ code, shop_id: g.shopId, subtotal: g.subtotal }),
          }).then(r => r.json());
          if (res.status !== 200) throw new Error(res.message || 'Voucher tidak bisa dipakai');
          applied[g.shopId] = { code: res.data.code, discount: Number(res.data.discount) || 0 };
          renderVouchers();
          refreshGrandTotal();
        } catch (err) {
          msg.textContent = err.message;
          msg.classList.add('is-error');
          btn.disabled = false;
          input.focus();
        }
      };
      vBox.onclick = (e) => {
        const rm = e.target.closest('[data-cv-remove]');
        if (!rm) return;
        delete applied[rm.dataset.cvRemove];
        renderVouchers();
        refreshGrandTotal();
      };
    }
    renderVouchers();

    if (courierSelect) courierSelect.onchange = refreshGrandTotal;
    refreshGrandTotal();

    // Cek apakah Midtrans aktif di backend; perbarui catatan checkout secara otomatis
    let midtransCfg = { midtrans_enabled: false };
    const noteEl = snapModal.querySelector('.checkout-note');
    const payNowBtn = document.getElementById('pay-now-btn');
    getPaymentConfig().then((cfg) => {
      midtransCfg = cfg || { midtrans_enabled: false };
      if (midtransCfg.midtrans_enabled) {
        if (payNowBtn) payNowBtn.textContent = 'Bayar dengan Midtrans';
        if (noteEl) {
          noteEl.textContent = midtransCfg.is_production
            ? 'Pembayaran diproses aman melalui Midtrans. Dana ditahan di Escrow Vendora dan baru diteruskan ke penjual setelah paket kamu terima.'
            : 'Pembayaran diproses melalui Midtrans Snap (Mode Sandbox). Pilih metode pembayaran di jendela Midtrans; dana ditahan di Escrow Vendora sampai paket kamu terima.';
        }
      }
    });
    
    // Define global snapProcess callback for cart checkout
    window.snapProcess = async (method, { later = false } = {}) => {
      const chosenCourier = courierSelect ? courierSelect.value : 'JNE';
      const shipTo = await addressPicker.resolve();
      if (!shipTo) {
        showAlert('Lengkapi alamat pengiriman dulu.', 'error');
        return;
      }
      const payloadItems = selectedCart.map(item => ({
        product_id: item.id,
        shop_id: item.shopId || '',
        quantity: item.quantity,
        ...(item.options ? { options: item.options } : {}),
      }));

      const useMidtrans = !later && Boolean(midtransCfg && midtransCfg.midtrans_enabled);
      
      try {
        const res  = await fetch(`${BASE_URL}/checkout`, {
          method:  'POST',
          headers: { 'Content-Type': 'application/json' },
          body:    JSON.stringify({
            ...shipTo,
            courier_code: chosenCourier,
            payment_method: useMidtrans ? 'MIDTRANS' : (method || 'QRIS'),
            items: payloadItems,
            ...((later || useMidtrans) ? { wait_payment: true } : {}),
            vouchers: Object.fromEntries(Object.entries(applied).map(([shopId, v]) => [shopId, v.code])),
          })
        });
        const data = await res.json();
        
        if (data.status === 201) {
          const txs = (data.data && data.data.transactions) || (data.data && data.data.id ? [data.data] : []);
          const txIds = txs.map(t => t.id).filter(Boolean);
          const n = (data.data && data.data.count) || txIds.length || 1;

          snapModal.classList.remove('active');
          cart = cart.filter(item => !item.selected);
          saveCart(); updateCartUI(); loadCatalogProducts();
          document.dispatchEvent(new CustomEvent('vendora:close-cart'));

          if (useMidtrans && txIds.length) {
            savePayTokens(txs);
            try {
              const out = await payWithMidtransSnap(txIds);
              if (out.status === 'paid') {
                showAlert(`Pembayaran via Midtrans berhasil! ${n > 1 ? `${n} pesanan (dipisah per toko)` : 'Pesanan'} diteruskan ke penjual; dana ditahan di Escrow Vendora.`, 'success');
              } else if (out.status === 'pending' || out.status === 'closed') {
                showAlert(`${n > 1 ? `${n} pesanan` : 'Pesanan'} dibuat. Selesaikan pembayaran Midtrans dalam 15 menit di halaman Pesanan saya.`, 'success');
              } else {
                showAlert('Pembayaran Midtrans belum selesai. Kamu bisa coba bayar lagi di halaman Pesanan saya.', 'error');
              }
            } catch (mErr) {
              showAlert(mErr.message || 'Gagal membuka Midtrans Snap. Lanjutkan bayar lewat halaman Pesanan saya.', 'error');
            }
          } else if (later) {
            savePayTokens(txs);
            showAlert(`${n > 1 ? `${n} pesanan (dipisah per toko)` : 'Pesanan'} dibuat. Bayar dalam 15 menit lewat halaman Pesanan saya.`, 'success');
          } else {
            const methodName = method === 'QRIS' ? 'GoPay/OVO/Dana' : method === 'VA_BCA' ? 'BCA Virtual Account' : method === 'CARD' ? 'Kartu Kredit' : 'Indomaret/Alfamart';
            showAlert(`Pembayaran via ${methodName} berhasil. ${n > 1 ? `${n} pesanan (dipisah per toko)` : 'Pesanan'} diteruskan ke penjual; dana ditahan Vendora sampai paket kamu terima.`, 'success');
          }
        } else {
          showAlert(data.message || "Checkout gagal. Cek kembali stok produk.", "error");
        }
      } catch (err) {
        console.error(err);
        showAlert("Gagal terhubung ke server. Coba lagi.", "error");
      }
    };
    
    snapModal.classList.add('active');
    
    const closeBtn = document.getElementById('snap-close-btn');
    if (closeBtn) {
      closeBtn.onclick = () => {
        snapModal.classList.remove('active');
      };
    }
  }
}

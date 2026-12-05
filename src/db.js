// ─────────────────────────────────────────────────────────────
// db.js — localStorage persistence layer for the whole store.
// Provides a tiny synchronous "database" with seeding support.
// Syncs to Firebase Firestore for cross-device consistency.
// ─────────────────────────────────────────────────────────────

import { initFirebase, isFirebaseReady, firestoreSet, firestoreGet, firestoreListen } from './firebase.js';

const KEYS = {
  users: 'houselaxmicloth_users',
  products: 'houselaxmicloth_products',
  orders: 'houselaxmicloth_orders',
  session: 'houselaxmicloth_session',
  cart: 'houselaxmicloth_cart',
  settings: 'houselaxmicloth_settings',
  wishlist: 'houselaxmicloth_wishlist',
  reviews: 'houselaxmicloth_reviews',
  messages: 'houselaxmicloth_messages',
  coupons: 'houselaxmicloth_coupons',
  payments: 'houselaxmicloth_payments',
  sales: 'houselaxmicloth_sales',
  alerts: 'houselaxmicloth_alerts',
  pdfs: 'houselaxmicloth_pdfs',
  notifications: 'houselaxmicloth_notifications',
};

// Initialize Firebase (non-blocking)
initFirebase();

// Sync helpers - write to Firestore when localStorage changes
function syncToFirestore(key, data) {
  if (!isFirebaseReady()) return;
  const collection = key.replace('houselaxmicloth_', '');
  firestoreSet('store', collection, { data, updatedAt: Date.now() });
}

// Listen for Firestore changes and update localStorage
export function listenFromFirestore(key, callback) {
  if (!isFirebaseReady()) return () => {};
  const collection = key.replace('houselaxmicloth_', '');
  return firestoreListen('store', collection, (docData) => {
    if (docData && docData.data) {
      localStorage.setItem(key, JSON.stringify(docData.data));
      callback(docData.data);
    }
  });
}

// ---- generic helpers ----------------------------------------
function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function write(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function uid(prefix = '') {
  return (
    prefix +
    Date.now().toString(36) +
    Math.random().toString(36).slice(2, 8).toUpperCase()
  );
}

// ---- Product seeds ------------------------------------------
function seedProducts() {
  const names = [
    ['2D Suit', 'Classic 2D printed suit set with matching dupatta.'],
    ['2D Suit — Teej Special', 'Festive teej special 2D suit in rich colours.'],
    ['3D Flowers', 'Hand-worked 3D floral design on premium fabric.'],
    ['3D Punjab Suit', 'Heavy 3D Punjabi-style designer suit.'],
    ['3D Suit (Maroon)', 'Elegant maroon 3D designer suit for occasions.'],
    ['3D Suit (Teal)', 'Stunning teal 3D suit with fine embroidery.'],
    ['Designer Anarkali', 'Flowing anarkali with delicate gota detailing.'],
    ['Party Wear Lehenga', 'Sparkling party lehenga with zari work.'],
    ['Cotton Daily Suit', 'Light and breathable everyday cotton suit.'],
    ['Silk Saree', 'Pure silk saree with woven border.'],
  ];
  const prices = [2550, 3850, 3250, 4650, 4050, 3250, 2950, 5450, 1790, 4200];
  const cats = ['Suits', 'Suits', 'Suits', 'Suits', 'Suits', 'Suits', 'Ethnic', 'Lehenga', 'Daily Wear', 'Saree'];

  // shippingCost: per-unit shipping fee (0 = free for that product)
  // paymentMethods: which online/COD methods this product accepts
  const shipCosts = [99, 99, 120, 150, 120, 99, 99, 180, 50, 130];
  const payMethods = [
    ['upi', 'card', 'cod'], ['upi', 'card', 'cod'], ['upi', 'card', 'cod'],
    ['upi', 'card'], ['upi', 'card', 'cod'], ['upi', 'card', 'cod'],
    ['upi', 'card', 'cod'], ['upi', 'card'], ['cod'], ['upi', 'card', 'cod'],
  ];

  return names.map((n, i) => ({
    id: 'P' + (i + 1),
    name: n[0],
    description: n[1],
    category: cats[i],
    price: prices[i],
    mrp: Math.round(prices[i] * 1.25 / 10) * 10,
    stock: i % 4 === 2 ? 0 : 20 + i * 5,
    image: '',
    images: [],
    
    images: [],
    featured: i < 6,
    shippingCost: shipCosts[i],
    paymentMethods: payMethods[i],
    weightGrams: 500,
  }));
}

// ---- Seed users ---------------------------------------------
function seedUsers() {
  return [
    {
      id: 'U-admin',
      name: 'Store Admin',
      email: 'admin@laxmiclothhouse.com',
      // password stored plainly for demo purposes (hint only)
      password: 'admin123',
      role: 'admin',
    },
  ];
}

// ---- Default site settings ---------------------------------
const DEFAULT_SETTINGS = {
  storeName: 'Laxmiclothhouse Suit Collection',
     logoUrl: null,
   logoWidth: 40,
   logoLetter: 'B',
  tagline: 'Suit Collection',
  announcement: 'Free shipping on orders above ₹1499 · COD available across India',
  heroHeading: 'Designer Suits & Ethnic Elegance',
  heroSubheading:
    'Heavy 3D work, rich zari, finest fabrics — made for your special days.',
  contactPhone: '+91 98765 43210',
  contactEmail: 'support@laxmiclothhouse.com',
  contactAddress:
    'Najafgarh Road, Near Balour More, Opp. Sector 9, Bahadurgarh — 124507',
  storePincode: '124507',
  // Razorpay merchant key. Use a TEST key for the sandbox,
  // or your LIVE key for real payments. Managed in Admin → Settings.
  razorpayKeyId: 'rzp_test_TYAM6GyacLBRrL',
  paymentMode: 'live',
  freeShippingThreshold: 1499,
  // Delivery promise in days (min-max window), used when Delhivery's live
  // serviceability answer is unavailable. Delhivery itself decides which
  // pincodes are deliverable.
  deliveryMinDays: 4,
  deliveryMaxDays: 7,
  shippingSource: 'product',  // 'product' | 'delhivery'
  // Delhivery-style rate card — used when shippingSource === 'delhivery'.
  // A zone key is matched as: longest `pin:12345` prefix → lowercase state
  // name → 'default'. Per zone:
  //   same      flat base charge (₹)
  //   per500g   added for every 500 g slab of parcel weight (₹)
  //   codExtra  surcharge when the payment mode is COD (₹)
  //   minCharge floor for the zone (₹)
  //   freeAbove free shipping at/above this order value (0 = never free)
  // Delhivery has no public unauthenticated rate API — the real numbers come
  // from your Delhivery contract. Edit them in Admin → Settings → Delivery.
  rateCard: {
    zones: {
      'pin:124': { same: 40, per500g: 25, codExtra: 20, minCharge: 60, freeAbove: 0 },
      'pin:12': { same: 60, per500g: 35, codExtra: 25, minCharge: 80, freeAbove: 0 },
      'pin:13': { same: 60, per500g: 35, codExtra: 25, minCharge: 80, freeAbove: 0 },
      default: { same: 90, per500g: 50, codExtra: 40, minCharge: 120, freeAbove: 0 },
    },
  },
  homeCategories: ['Suits', 'Ethnic', 'Lehenga', 'Saree'],
};

function seedSettings() {
  write(KEYS.settings, DEFAULT_SETTINGS);
  return DEFAULT_SETTINGS;
}

// ---- Public API ---------------------------------------------
export const db = {
  getUsers() {
    let u = read(KEYS.users, null);
    if (u === null) {
      u = seedUsers();
      write(KEYS.users, u);
    }
    return u;
  },
  saveUsers(u) {
    write(KEYS.users, u);
    syncToFirestore(KEYS.users, u);
  },

  getProducts() {
    let p = read(KEYS.products, null);
    if (p === null) {
      p = seedProducts();
      write(KEYS.products, p);
    }
    return p;
  },
  saveProducts(p) {
    write(KEYS.products, p);
    syncToFirestore(KEYS.products, p);
  },

  getOrders() {
    return read(KEYS.orders, []);
  },
  saveOrders(o) {
    write(KEYS.orders, o);
    syncToFirestore(KEYS.orders, o);
  },

  getSession() {
    return read(KEYS.session, null);
  },
  saveSession(s) {
    write(KEYS.session, s);
  },
  clearSession() {
    localStorage.removeItem(KEYS.session);
  },

  getCart() {
    return read(KEYS.cart, []);
  },
  saveCart(c) {
    write(KEYS.cart, c);
  },

  getSettings() {
    let s = read(KEYS.settings, null);
    if (s === null) {
      s = seedSettings();
    }
    return { ...DEFAULT_SETTINGS, ...s };
  },
  saveSettings(s) {
    write(KEYS.settings, s);
    syncToFirestore(KEYS.settings, s);
  },

  // wishlist stored as map: { [userId]: [productId, ...] }
  getWishlists() {
    return read(KEYS.wishlist, {});
  },
  saveWishlists(w) {
    write(KEYS.wishlist, w);
    syncToFirestore(KEYS.wishlist, w);
  },

  // reviews stored as array of objects
  getReviews() {
    return read(KEYS.reviews, []);
  },
  saveReviews(r) {
    write(KEYS.reviews, r);
    syncToFirestore(KEYS.reviews, r);
  },

  // messages stored as array of objects
  getMessages() {
    return read(KEYS.messages, []);
  },
  saveMessages(m) {
    write(KEYS.messages, m);
    syncToFirestore(KEYS.messages, m);

  },

  // coupons: array of { id, code, type, value, minOrder, active, createdAt }
  getCoupons() {
    return read(KEYS.coupons, []);
  },
  saveCoupons(c) {
    write(KEYS.coupons, c);
    syncToFirestore(KEYS.coupons, c);
  },

  // payments: audit log of every payment attempt/callback
  getPayments() {
    return read(KEYS.payments, []);
  },
  savePayments(p) {
    write(KEYS.payments, p);
    syncToFirestore(KEYS.payments, p);
  },

  // sales: promotional discounts created by admin
  // { id, type: 'product'|'category'|'storewide'|'flash', name, discountType: 'percent'|'flat', value, productId?, category?, startsAt?, endsAt?, active }
  getSales() {
    const rows = read(KEYS.sales, []);
    return Array.isArray(rows) ? rows.filter((s) => s && typeof s === 'object' && s.id && (s.name || s.value != null)) : [];
  },
  saveSales(s) {
    write(KEYS.sales, s);
    syncToFirestore(KEYS.sales, s);
  },

  // alerts: site-wide announcements created by admin
  // { id, type: 'announcement'|'sale_start'|'flash_sale'|'maintenance'|'new_arrival', message, startsAt?, endsAt?, active, createdAt }
  getAlerts() {
    return read(KEYS.alerts, []);
  },
  saveAlerts(a) {
    write(KEYS.alerts, a);
    syncToFirestore(KEYS.alerts, a);
  },

  // archived PDF reports
  getPdfs() {
    return read(KEYS.pdfs, []);
  },
  savePdfs(p) {
    write(KEYS.pdfs, p);
    syncToFirestore(KEYS.pdfs, p);
  },

  // admin activity notifications
  getNotifications() {
    return read(KEYS.notifications, []);
  },
  saveNotifications(n) {
    write(KEYS.notifications, n);
    syncToFirestore(KEYS.notifications, n);
  },

  uid,
};

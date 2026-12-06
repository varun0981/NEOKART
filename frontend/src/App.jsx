import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownRight, ArrowLeft, ArrowRight, ArrowUpRight, BadgeCheck, Check, ChevronDown, ChevronRight,
  CircleHelp, Clock3, CreditCard, Headphones, Heart, ImagePlus, MapPin, Menu, Minus, PackageCheck, Plus,
  Search, ShieldCheck, ShoppingBag, ShoppingCart, SlidersHorizontal, Sparkles, Star, Truck, Upload, UserRound, X, Zap
} from "lucide-react";
import { demoProducts } from "./catalog.js";

const rawApiUrl = (import.meta.env.VITE_API_URL ?? (import.meta.env.DEV ? "http://localhost:8000" : "")).trim().replace(/\/+$/, "");
const API_URL = rawApiUrl === "/api" ? "" : rawApiUrl;
const CATEGORIES = ["All Deals", "Electronics", "Cyber Gear", "Home Studio", "Wearables", "Audio", "Best Sellers"];
const PRODUCT_CATEGORIES = ["Electronics", "Cyber Gear", "Home Studio", "Wearables", "Audio", "Travel & Lifestyle"];
const formatINR = (amount) => new Intl.NumberFormat("en-IN", {
  style: "currency", currency: "INR", maximumFractionDigits: 0
}).format(Number(amount) || 0);

function getProductImage(product) {
  return product?.imageUrl || product?.image || "";
}

async function request(path, options = {}) {
  const token = localStorage.getItem("neo-token");
  const isFormData = options.body instanceof FormData;
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      ...(isFormData ? {} : { "Content-Type": "application/json" }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers
    }
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || `Request failed (${response.status})`);
  return result;
}

function getCustomerId() {
  const existing = localStorage.getItem("neo-customer-id");
  if (existing) return existing;
  const id = globalThis.crypto?.randomUUID?.() || `guest-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  localStorage.setItem("neo-customer-id", id);
  return id;
}

function Modal({ title, children, onClose, wide = false }) {
  return (
    <div className="overlay" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className={`modal-panel ${wide ? "modal-wide" : ""}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-heading">
          <div><span className="eyebrow">NEOKART / MARKETPLACE</span><h2>{title}</h2></div>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><X size={20} /></button>
        </div>
        {children}
      </section>
    </div>
  );
}

function Rating({ rating, reviews }) {
  return (
    <span className="rating">
      <Star size={13} fill="currentColor" />
      <b>{Number(rating).toFixed(1)}</b>
      <span className="review-count">({Number(reviews).toLocaleString("en-IN")})</span>
    </span>
  );
}

function ExpressBadge() {
  return <span className="express-badge"><Zap size={11} fill="currentColor" /> NEOKART EXPRESS</span>;
}

function ProductCard({ product, onOpen, onAdd }) {
  const discount = Math.max(0, Math.round((1 - product.price / product.mrp) * 100));
  return (
    <article className="product-card">
      <button className="product-image-wrap" onClick={() => onOpen(product)} aria-label={`View ${product.name}`}>
        <img src={getProductImage(product)} alt={product.name} loading="lazy" />
        {discount > 0 && <span className="discount-tag">{discount}% OFF</span>}
        <span className="image-arrow"><ArrowUpRight size={17} /></span>
      </button>
      <div className="product-copy">
        <div className="product-meta"><span>{product.category}</span><Rating rating={product.rating} reviews={product.reviews} /></div>
        <button className="product-name" onClick={() => onOpen(product)}>{product.name}</button>
        <p className="product-description">{product.description}</p>
        <div className="delivery-line">{product.express ? <ExpressBadge /> : <span className="delivery-muted"><Truck size={12} /> Fast delivery</span>}<span>{product.stock < 10 ? `Only ${product.stock} left` : "In stock"}</span></div>
        <div className="product-buy-row">
          <div className="price-stack"><strong>{formatINR(product.price)}</strong><del>{formatINR(product.mrp)}</del></div>
          <button className="add-btn" onClick={() => onAdd(product)} aria-label={`Add ${product.name} to cart`}><Plus size={18} /></button>
        </div>
      </div>
    </article>
  );
}

function App() {
  const [products, setProducts] = useState(demoProducts);
  const [catalogOnline, setCatalogOnline] = useState(false);
  const [catalogError, setCatalogError] = useState("");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All Deals");
  const [priceCap, setPriceCap] = useState(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [cart, setCart] = useState(() => {
    try { return JSON.parse(localStorage.getItem("neo-cart") || "[]"); } catch { return []; }
  });
  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [locationOpen, setLocationOpen] = useState(false);
  const [pincode, setPincode] = useState(localStorage.getItem("neo-pincode") || "560098");
  const [pincodeDraft, setPincodeDraft] = useState(pincode);
  const [locationMessage, setLocationMessage] = useState("");
  const [accountOpen, setAccountOpen] = useState(false);
  const [authMode, setAuthMode] = useState("login");
  const [account, setAccount] = useState(() => {
    try { return JSON.parse(localStorage.getItem("neo-account") || "null"); } catch { return null; }
  });
  const [orders, setOrders] = useState([]);
  const [page, setPage] = useState("home");
  const [toast, setToast] = useState("");
  const [busy, setBusy] = useState(false);
  const [checkoutError, setCheckoutError] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [createImageUrl, setCreateImageUrl] = useState("");
  const [createError, setCreateError] = useState("");
  const searchRef = useRef(null);
  const cartTotal = cart.reduce((sum, item) => sum + item.product.price * item.quantity, 0);
  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0);

  useEffect(() => {
    let active = true;
    request("/api/products").then(({ products: results }) => {
      if (active && Array.isArray(results) && results.length) {
        setProducts(results);
        setCatalogOnline(true);
        setCatalogError("");
      }
    }).catch((error) => {
      if (active) setCatalogError(`Showing preview catalog while services reconnect: ${error.message}`);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => { localStorage.setItem("neo-cart", JSON.stringify(cart)); }, [cart]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(""), 2600);
    return () => clearTimeout(timer);
  }, [toast]);

  const visibleProducts = useMemo(() => {
    let result = products;
    if (category === "Best Sellers") result = result.filter((item) => item.rating >= 4.6 || /bestseller|top rated|popular/i.test(item.tag));
    else if (category !== "All Deals") result = result.filter((item) => item.category === category);
    if (priceCap) result = result.filter((item) => item.price <= priceCap);
    if (query.trim()) {
      const needle = query.trim().toLowerCase();
      result = result.filter((item) => `${item.name} ${item.category} ${item.description}`.toLowerCase().includes(needle));
    }
    return result;
  }, [products, category, query]);

  const suggestions = useMemo(() => {
    if (!query.trim()) return [];
    return products.filter((item) => `${item.name} ${item.category}`.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 5);
  }, [products, query]);

  function addToCart(product) {
    setCart((current) => {
      const existing = current.find((item) => item.product.id === product.id);
      if (existing) return current.map((item) => item.product.id === product.id ? { ...item, quantity: Math.min(item.quantity + 1, product.stock) } : item);
      return [...current, { product, quantity: 1 }];
    });
    setToast("Added to your cart");
  }

  function updateQuantity(productId, delta) {
    setCart((current) => current.map((item) => item.product.id === productId
      ? { ...item, quantity: Math.max(0, Math.min(item.quantity + delta, item.product.stock)) } : item
    ).filter((item) => item.quantity > 0));
  }

  function openOrders() {
    setPage("orders");
    setCartOpen(false);
    request(`/api/orders?customerId=${encodeURIComponent(account?.id || getCustomerId())}`)
      .then(({ orders: result }) => setOrders(result || []))
      .catch(() => setOrders([]));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function selectCategory(next) {
    setCategory(next);
    setPriceCap(null);
    setPage("home");
    setSearchOpen(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function handleAuth(event) {
    event.preventDefault();
    setBusy(true);
    const form = new FormData(event.currentTarget);
    const body = Object.fromEntries(form.entries());
    try {
      const result = await request(`/api/auth/${authMode === "login" ? "login" : "register"}`, { method: "POST", body: JSON.stringify(body) });
      localStorage.setItem("neo-token", result.token);
      localStorage.setItem("neo-account", JSON.stringify(result.user));
      setAccount(result.user);
      setAccountOpen(false);
      setToast(`Welcome${result.user.name ? `, ${result.user.name.split(" ")[0]}` : " back"}!`);
    } catch (error) { setToast(error.message); }
    finally { setBusy(false); }
  }

  async function handleCheckout(event) {
    event.preventDefault();
    setBusy(true);
    setCheckoutError("");
    const form = new FormData(event.currentTarget);
    const address = Object.fromEntries(["name", "mobile", "street", "city", "state", "pincode"].map((key) => [key, String(form.get(key) || "").trim()]));
    const paymentMethod = String(form.get("paymentMethod") || "UPI");
    try {
      const result = await request("/api/orders", {
        method: "POST",
        body: JSON.stringify({
          items: cart.map((item) => ({ productId: item.product.id, quantity: item.quantity })),
          address,
          paymentMethod,
          customerId: account?.id || getCustomerId(),
          email: account?.email || ""
        })
      });
      setOrders((current) => [result.order, ...current]);
      setCart([]);
      setCheckoutOpen(false);
      setCartOpen(false);
      setPage("orders");
      window.scrollTo({ top: 0, behavior: "smooth" });
      setToast(`Order placed · ${result.order.id.slice(0, 8).toUpperCase()}`);
    } catch (error) { setCheckoutError(error.message); }
    finally { setBusy(false); }
  }

  function savePincode(event) {
    event.preventDefault();
    if (!/^\d{6}$/.test(pincodeDraft)) {
      setLocationMessage("Enter a valid 6-digit PIN code.");
      return;
    }
    setPincode(pincodeDraft);
    localStorage.setItem("neo-pincode", pincodeDraft);
    setLocationMessage("Delivery location updated.");
    setTimeout(() => setLocationOpen(false), 700);
  }

  function handleBuyNow(product) {
    addToCart(product);
    setSelectedProduct(null);
    setCartOpen(true);
  }

  async function handleImageUpload(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setCreateError("Please select an image file (JPEG, PNG, WebP, AVIF, or GIF).");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setCreateError("Image must be 5MB or smaller.");
      return;
    }
    setUploadingImage(true);
    setCreateError("");
    try {
      const formData = new FormData();
      formData.append("image", file);
      const result = await request("/api/products/upload", { method: "POST", body: formData });
      setCreateImageUrl(result.imageUrl);
      setToast("Image uploaded to CDN");
    } catch (error) {
      setCreateError(error.message);
    } finally {
      setUploadingImage(false);
    }
  }

  async function handleCreateProduct(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const imageUrl = String(createImageUrl || form.get("imageUrl") || "").trim();
    if (!imageUrl) {
      setCreateError("Upload a product image first or enter a valid HTTPS image URL.");
      return;
    }
    setBusy(true);
    setCreateError("");
    try {
      const result = await request("/api/products", {
        method: "POST",
        body: JSON.stringify({
          name: String(form.get("name") || "").trim(),
          category: String(form.get("category") || "Electronics"),
          price: Number(form.get("price")),
          mrp: Number(form.get("mrp")),
          stock: Number(form.get("stock")),
          tag: String(form.get("tag") || "New arrival").trim(),
          description: String(form.get("description") || "").trim(),
          imageUrl
        })
      });
      setProducts((current) => [result.product, ...current]);
      setCreateOpen(false);
      setCreateImageUrl("");
      setToast(`${result.product.name} added to catalog`);
    } catch (error) {
      setCreateError(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="app-shell">
      <div className="announcement"><span className="announcement-live" /> THE EDITORIAL SALE IS LIVE <span className="announcement-divider">/</span> UP TO 60% OFF TECH & GEAR <ArrowRight size={13} /></div>
      <header className="site-header">
        <div className="header-main">
          <button className="mobile-menu icon-btn" aria-label="Open categories" onClick={() => document.querySelector(".category-strip")?.scrollIntoView({ behavior: "smooth" })}><Menu /></button>
          <button className="brand-lockup" onClick={() => { setPage("home"); setCategory("All Deals"); window.scrollTo({ top: 0, behavior: "smooth" }); }} aria-label="NEOKART home">
            <span className="brand-mark">N<span className="brand-dot">.</span></span><span className="brand-caption">GEAR UP. STAND OUT.</span>
          </button>
          <button className="delivery-select" onClick={() => { setPincodeDraft(pincode); setLocationMessage(""); setLocationOpen(true); }}>
            <MapPin size={16} /><span><small>Deliver to</small><b>{pincode === "560098" ? "Bengaluru" : "PIN"} {pincode}</b></span><ChevronDown size={14} />
          </button>
          <div className="search-wrap" ref={searchRef}>
            <div className={`search-box ${searchOpen ? "search-active" : ""}`}>
              <label className="search-category"><SlidersHorizontal size={13} /><select aria-label="Filter search by category" value={category} onChange={(event) => { setCategory(event.target.value); setPriceCap(null); setPage("home"); }}><option value="All Deals">All</option>{CATEGORIES.slice(1).map((item) => <option key={item} value={item}>{item}</option>)}</select><ChevronDown size={12} /></label>
              <input value={query} onChange={(event) => { setQuery(event.target.value); setPriceCap(null); setSearchOpen(true); setPage("home"); }} onFocus={() => setSearchOpen(true)} onKeyDown={(event) => { if (event.key === "Enter") { setSearchOpen(false); setPage("home"); } if (event.key === "Escape") setSearchOpen(false); }} placeholder="Search gear, brands, categories..." aria-label="Search products" />
              {query && <button className="search-clear" onClick={() => setQuery("")} aria-label="Clear search"><X size={15} /></button>}
              <button className="search-submit" aria-label="Search" onClick={() => { setSearchOpen(false); setPage("home"); }}><Search size={19} /></button>
            </div>
            {searchOpen && suggestions.length > 0 && (
              <div className="suggestion-panel">
                <div className="suggestion-label">QUICK MATCHES</div>
                {suggestions.map((item) => <button key={item.id} className="suggestion-item" onClick={() => { setQuery(item.name); setSelectedProduct(item); setSearchOpen(false); }}><Search size={14} /><span>{item.name}</span><small>{item.category}</small></button>)}
                <button className="suggestion-all" onClick={() => setSearchOpen(false)}>Show all results for “{query}” <ArrowRight size={14} /></button>
              </div>
            )}
          </div>
          <div className="header-actions">
            <div className="account-wrap">
              <button className="header-action account-action" onClick={() => account ? setAccountOpen((value) => !value) : setAccountOpen(true)}>
                <UserRound size={18} /><span><small>{account ? "Welcome back" : "Hello, sign in"}</small><b>{account?.name?.split(" ")[0] || "Account"} <ChevronDown size={12} /></b></span>
              </button>
              {accountOpen && account && (
                <div className="account-menu">
                  <strong>{account.name}</strong><span>{account.email}</span>
                  <button onClick={openOrders}><PackageCheck size={15} /> Your orders</button>
                  <button onClick={() => { localStorage.removeItem("neo-token"); localStorage.removeItem("neo-account"); setAccount(null); setAccountOpen(false); setToast("You’ve signed out"); }}><ArrowRight size={15} /> Sign out</button>
                </div>
              )}
            </div>
            <button className="header-action orders-action" onClick={openOrders}><PackageCheck size={18} /><span><small>Track</small><b>Orders</b></span></button>
            <button className="cart-action" onClick={() => setCartOpen(true)} aria-label={`Cart, ${cartCount} items`}><ShoppingCart size={21} /><span>Cart</span><b className="cart-count">{cartCount}</b></button>
          </div>
        </div>
      </header>

      <nav className="category-strip" aria-label="Shop categories">
        <div className="category-inner">
          {CATEGORIES.map((item, index) => <button key={item} className={`${category === item ? "category-active" : ""} ${index === 0 ? "deals-category" : ""}`} onClick={() => selectCategory(item)}>{index === 0 && <Zap size={14} />}{item}{category === item && <span className="category-underline" />}</button>)}
          <span className="category-note"><Sparkles size={13} /> Curated for your next upgrade</span>
        </div>
      </nav>

      {page === "home" ? (
        <main>
          {!query && category === "All Deals" && (
            <>
              <section className="hero-section">
                <div className="hero-grid-lines" />
                <div className="hero-content">
                  <div className="hero-kicker"><span /> INDIA’S MARKETPLACE FOR WHAT’S NEXT</div>
                  <h1>THE FUTURE<br />LOOKS <span>BRIGHTER.</span></h1>
                  <p>Upgrade your everyday with gear that hits different. The Editorial Sale is on.</p>
                  <button className="primary-btn hero-cta" onClick={() => document.getElementById("deals")?.scrollIntoView({ behavior: "smooth" })}>Explore the sale <ArrowRight size={17} /></button>
                  <div className="hero-proof"><span><ShieldCheck size={15} /> Secure checkout</span><i /><span><Truck size={15} /> Fast delivery, pan-India</span></div>
                </div>
                <div className="hero-art">
                  <div className="hero-orbit orbit-one" /><div className="hero-orbit orbit-two" />
                  <img src="https://images.unsplash.com/photo-1498049794561-7780e7231661?auto=format&fit=crop&w=1200&q=90" alt="A curated collection of modern tech" />
                  <div className="hero-float-card"><span>CURATED EDIT / 01</span><strong>Up to <em>60%</em><br />off tech & gear</strong><small>ENDS SOON <ArrowDownRight size={12} /></small></div>
                  <div className="hero-side-label">N° 01 &nbsp; / &nbsp; THE UPGRADE EDIT</div>
                </div>
                <div className="hero-index"><b>01</b><span>/</span><span>03</span><div /></div>
              </section>
              <section className="service-row">
                <div><span className="service-icon"><Truck size={17} /></span><span><b>Express delivery</b><small>On select gear, to your door</small></span></div>
                <div><span className="service-icon"><ShieldCheck size={17} /></span><span><b>Secure checkout</b><small>UPI, card or pay on delivery</small></span></div>
                <div><span className="service-icon"><BadgeCheck size={17} /></span><span><b>Genuine products</b><small>Curated. Verified. Yours.</small></span></div>
                <div><span className="service-icon"><CircleHelp size={17} /></span><span><b>Here to help</b><small>Support that gets it</small></span></div>
              </section>
              <section className="deal-bento page-width" id="deals">
                <div className="section-heading">
                  <div><span className="eyebrow"><span className="live-dot" /> LIVE RIGHT NOW</span><h2>Small price. <span>Big energy.</span></h2></div>
                  <button className="text-link" onClick={() => selectCategory("All Deals")}>All deals <ArrowRight size={15} /></button>
                </div>
                <div className="bento-grid">
                  <button className="bento-card bento-under" onClick={() => { setQuery(""); setCategory("All Deals"); setPriceCap(4999); setPage("home"); document.getElementById("catalog")?.scrollIntoView({ behavior: "smooth" }); }}>
                    <span className="bento-index">01 / THE STARTER KIT</span><span className="bento-watermark">₹</span><span className="bento-copy"><small>THE SMART UPGRADE</small><b>Top tech<br />under <em>₹4,999</em></b><span>Big utility. Little spend. <ArrowRight size={14} /></span></span><span className="bento-graphic graphic-ring" />
                  </button>
                  <button className="bento-card bento-lightning" onClick={() => { setQuery(""); selectCategory("Best Sellers"); }}>
                    <span className="bento-index">02 / MOVING FAST</span><span className="bento-copy"><small><Zap size={12} /> LIGHTNING DEALS</small><b>Good gear.<br /><em>Gone soon.</em></b><span>Grab the good stuff <ArrowRight size={14} /></span></span><span className="bento-lightning-art"><Zap size={98} strokeWidth={0.75} /></span>
                  </button>
                  <button className="bento-card bento-work" onClick={() => selectCategory("Home Studio")}>
                    <span className="bento-index">03 / DESK MODE</span><span className="bento-copy"><small>WORK, REIMAGINED</small><b>Your next<br /><em>workstation.</em></b><span>Build your better setup <ArrowRight size={14} /></span></span><span className="bento-work-image" />
                  </button>
                  <button className="bento-card bento-audio" onClick={() => selectCategory("Audio")}>
                    <span className="bento-index">04 / TUNE IN</span><span className="bento-copy"><small>MAKE SOME SPACE</small><b>Sound that<br /><em>stays with you.</em></b><span>Discover audio <ArrowRight size={14} /></span></span><span className="soundwave"><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /></span>
                  </button>
                </div>
              </section>
            </>
          )}

          <section className="catalog-section page-width" id="catalog">
            <div className="section-heading catalog-heading">
              <div><span className="eyebrow">{query ? "SEARCH RESULTS" : priceCap ? "THE STARTER KIT / UNDER ₹4,999" : category === "All Deals" ? "THE NEOKART EDIT" : `EXPLORE / ${category.toUpperCase()}`}</span><h2>{query ? <>Results for <span>“{query}”</span></> : priceCap ? <>Tech under <span>₹4,999.</span></> : category === "All Deals" ? <>Find your <span>next favourite.</span></> : <>{category}<span>.</span></>}</h2><p>{catalogOnline ? "The latest picks, ready when you are." : catalogError || "Loading the latest gear…"}</p></div>
              <div className="catalog-controls"><span className="results-count">{visibleProducts.length} PRODUCTS</span><button className="sort-select" onClick={() => setCategory("Best Sellers")}><SlidersHorizontal size={14} /> Curated picks <ChevronDown size={13} /></button><button className="sort-select add-product-trigger" onClick={() => { setCreateImageUrl(""); setCreateError(""); setCreateOpen(true); }}><Plus size={14} /> Add product</button></div>
            </div>
            {visibleProducts.length > 0 ? <div className="product-grid">
              {visibleProducts.map((product) => <ProductCard key={product.id} product={product} onOpen={setSelectedProduct} onAdd={addToCart} />)}
            </div> : <div className="empty-search"><Search size={30} /><h3>No gear found — yet.</h3><p>Try a different search or browse all of our latest picks.</p><button className="secondary-btn" onClick={() => { setQuery(""); setCategory("All Deals"); }}>Browse all products</button></div>}
          </section>

          <section className="newsletter page-width">
            <div><span className="eyebrow">THE GOOD STUFF, FIRST</span><h2>Get in on the <span>next upgrade.</span></h2><p>New drops, lightning deals and things worth knowing. No noise.</p></div>
            <form onSubmit={(event) => { event.preventDefault(); setToast("You’re on the list. Stay tuned."); event.currentTarget.reset(); }}><input type="email" placeholder="Your email address" required aria-label="Email address" /><button className="primary-btn">Count me in <ArrowRight size={15} /></button></form>
          </section>
        </main>
      ) : (
        <main className="orders-page page-width">
          <button className="back-link" onClick={() => { setPage("home"); setCategory("All Deals"); }}><ArrowLeft size={15} /> Back to shopping</button>
          <div className="section-heading"><div><span className="eyebrow">YOUR NEOKART / ORDERS</span><h2>Every order, <span>in motion.</span></h2><p>Updates from checkout to your doorstep.</p></div><PackageCheck className="orders-heading-icon" size={40} /></div>
          {orders.length ? <div className="order-list">{orders.map((order) => <OrderCard key={order.id} order={order} />)}</div> : <div className="empty-search orders-empty"><PackageCheck size={34} /><h3>No orders here. Yet.</h3><p>Your next favourite thing is only a click away.</p><button className="primary-btn" onClick={() => { setPage("home"); setCategory("All Deals"); }}>Explore the marketplace <ArrowRight size={15} /></button></div>}
        </main>
      )}

      <footer className="site-footer">
        <div className="footer-main page-width"><div><span className="footer-brand">NEOKART<span>.</span></span><p>Deep pine. Dusty rose.<br />Curated for how you work.</p></div><div className="footer-links"><span>THE MARKETPLACE</span><button onClick={() => selectCategory("Electronics")}>Electronics</button><button onClick={() => selectCategory("Cyber Gear")}>Cyber gear</button><button onClick={() => selectCategory("Home Studio")}>Home studio</button></div><div className="footer-links"><span>HERE FOR YOU</span><button onClick={openOrders}>Track an order</button><button onClick={() => setLocationOpen(true)}>Delivery locations</button><button onClick={() => setToast("Our support team is here to help.")}>Get support</button></div><div className="footer-legal"><span>MADE FOR INDIA, WITH INTENT.</span><p>© 2025 NEOKART MARKETPLACE<br />All prices inclusive of applicable taxes.</p></div></div>
        <div className="footer-bottom page-width"><span>DEEP PINE. EDITORIAL DEALS.</span><span>INDIA &nbsp;·&nbsp; ₹ INR</span></div>
      </footer>

      {selectedProduct && <Modal title="Product detail" onClose={() => setSelectedProduct(null)} wide>
        <div className="detail-layout">
          <div className="detail-image"><img src={getProductImage(selectedProduct)} alt={selectedProduct.name} /><span className="detail-image-label">NEOKART / VERIFIED PICK</span></div>
          <div className="detail-copy"><span className="eyebrow">{selectedProduct.category.toUpperCase()} / {selectedProduct.tag.toUpperCase()}</span><h3>{selectedProduct.name}</h3><Rating rating={selectedProduct.rating} reviews={selectedProduct.reviews} /><p className="detail-description">{selectedProduct.description}</p>
            <div className="detail-price">{formatINR(selectedProduct.price)} <del>{formatINR(selectedProduct.mrp)}</del><span>{Math.round((1 - selectedProduct.price / selectedProduct.mrp) * 100)}% OFF</span></div>
            <div className="detail-stock"><span className="live-dot" /> {selectedProduct.stock > 0 ? `${selectedProduct.stock} in stock` : "Currently unavailable"} <span className="detail-stock-note">/ Sold by NEOKART</span></div>
            {selectedProduct.express && <div className="detail-express"><ExpressBadge /><span>Delivery in 1 day to {pincode}</span></div>}
            <h4>THE DETAILS</h4><ul className="spec-list">{selectedProduct.specs.map((spec) => <li key={spec}><Check size={14} />{spec}</li>)}</ul>
            <form className="pin-check" onSubmit={(event) => { event.preventDefault(); const pin = new FormData(event.currentTarget).get("pin"); setLocationMessage(/^\d{6}$/.test(String(pin)) ? `Delivery available to ${pin}.` : "Enter a valid 6-digit PIN code."); }}><label htmlFor="detail-pin">CHECK DELIVERY</label><div><MapPin size={15} /><input id="detail-pin" name="pin" maxLength="6" inputMode="numeric" placeholder={pincode} /><button>Check</button></div>{locationMessage && <small>{locationMessage}</small>}</form>
            <div className="detail-actions"><button className="secondary-btn" disabled={!selectedProduct.stock} onClick={() => addToCart(selectedProduct)}><ShoppingBag size={16} /> Add to cart</button><button className="primary-btn" disabled={!selectedProduct.stock} onClick={() => handleBuyNow(selectedProduct)}>Buy now <ArrowRight size={16} /></button></div>
            <p className="detail-safe"><ShieldCheck size={14} /> Secure payments · Hassle-free support</p>
          </div>
        </div>
      </Modal>}

      {locationOpen && <Modal title="Where should we deliver?" onClose={() => setLocationOpen(false)}>
        <p className="modal-intro">Find the gear that gets to you fastest. We deliver across India.</p><form className="location-form" onSubmit={savePincode}><label htmlFor="location-pin">6-DIGIT PIN CODE</label><div className="location-input"><MapPin size={17} /><input id="location-pin" value={pincodeDraft} onChange={(event) => setPincodeDraft(event.target.value.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" maxLength={6} placeholder="560098" autoFocus /><button className="primary-btn">Update location <ArrowRight size={15} /></button></div>{locationMessage && <small>{locationMessage}</small>}</form>        <div className="location-current"><MapPin size={15} /><span>Current selection</span><b>{pincode === "560098" ? "Bengaluru, Karnataka" : "Delivery PIN"} · {pincode}</b></div></Modal>}

      {accountOpen && !account && <Modal title={authMode === "login" ? "Good to see you." : "Your next upgrade starts here."} onClose={() => setAccountOpen(false)}>
        <p className="modal-intro">{authMode === "login" ? "Sign in to pick up where you left off." : "Create your NEOKART account in a few seconds."}</p>
        <form className="stack-form" onSubmit={handleAuth}>
          {authMode === "register" && <label>Your name<input name="name" autoComplete="name" required minLength="2" maxLength="100" placeholder="How should we call you?" /></label>}
          <label>Email address<input name="email" type="email" autoComplete="email" required placeholder="you@example.com" /></label>
          <label>Password<input name="password" type="password" autoComplete={authMode === "login" ? "current-password" : "new-password"} required minLength={authMode === "register" ? 10 : 1} maxLength="128" placeholder={authMode === "register" ? "At least 10 characters" : "Your password"} /></label>
          {authMode === "register" && <small className="form-hint">Use at least 10 characters for a stronger password.</small>}
          <button className="primary-btn form-submit" disabled={busy}>{busy ? "One moment…" : authMode === "login" ? "Sign in" : "Create account"} <ArrowRight size={15} /></button>
        </form>
        <p className="auth-switch">{authMode === "login" ? "New to NEOKART?" : "Already have an account?"} <button onClick={() => setAuthMode(authMode === "login" ? "register" : "login")}>{authMode === "login" ? "Create an account" : "Sign in"}</button></p>
      </Modal>}

      {cartOpen && <div className="drawer-scrim" onMouseDown={(event) => event.target === event.currentTarget && setCartOpen(false)}>
        <aside className="cart-drawer" aria-label="Shopping cart">
          <div className="drawer-heading"><div><span className="eyebrow">YOUR NEXT UPGRADE</span><h2>Your cart <span>({cartCount})</span></h2></div><button className="icon-btn" onClick={() => setCartOpen(false)} aria-label="Close cart"><X size={20} /></button></div>
          {cart.length ? <>
            <div className="free-delivery-progress"><div className="free-delivery-copy"><span>{cartTotal >= 499 ? "You’ve unlocked free delivery." : `Add ${formatINR(499 - cartTotal)} for free delivery.`}</span><b>{cartTotal >= 499 ? "UNLOCKED" : `${formatINR(Math.min(cartTotal, 499))} / ₹499`}</b></div><div className="progress-track"><span style={{ width: `${Math.min(cartTotal / 499 * 100, 100)}%` }} /></div></div>
            <div className="cart-items">{cart.map(({ product, quantity }) => <div className="cart-item" key={product.id}><button className="cart-item-image" onClick={() => { setCartOpen(false); setSelectedProduct(product); }}><img src={getProductImage(product)} alt="" /></button><div className="cart-item-copy"><span>{product.category}</span><button onClick={() => { setCartOpen(false); setSelectedProduct(product); }}>{product.name}</button><div className="quantity-control"><button onClick={() => updateQuantity(product.id, -1)} aria-label="Decrease quantity"><Minus size={13} /></button><span>{quantity}</span><button onClick={() => updateQuantity(product.id, 1)} aria-label="Increase quantity"><Plus size={13} /></button></div></div><strong>{formatINR(product.price * quantity)}</strong></div>)}</div>
            <div className="cart-summary"><div><span>Subtotal</span><b>{formatINR(cartTotal)}</b></div><div><span>Delivery</span><b>{cartTotal >= 499 ? "FREE" : formatINR(49)}</b></div><div className="cart-total"><span>Estimated total</span><b>{formatINR(cartTotal + (cartTotal >= 499 ? 0 : 49))}</b></div><small>Taxes included · Final total shown at checkout</small><button className="primary-btn checkout-cta" onClick={() => { setCartOpen(false); setCheckoutOpen(true); }}>Continue to checkout <ArrowRight size={16} /></button><p><ShieldCheck size={13} /> Secure checkout · UPI, Card & Cash on Delivery</p></div>
          </> : <div className="cart-empty"><ShoppingBag size={34} /><h3>Room for something good.</h3><p>Your cart is waiting for its first upgrade.</p><button className="primary-btn" onClick={() => { setCartOpen(false); document.getElementById("catalog")?.scrollIntoView({ behavior: "smooth" }); }}>Explore the gear <ArrowRight size={15} /></button></div>}
        </aside>
      </div>}

      {checkoutOpen && <Modal title="Almost yours." onClose={() => setCheckoutOpen(false)} wide>
        <div className="checkout-layout"><form className="checkout-form" onSubmit={handleCheckout}>
          <div className="checkout-step"><span>01</span><div><h3>Delivery details</h3><p>One last detail before it’s on its way.</p></div></div>
          <div className="form-grid">
            <label>FULL NAME<input name="name" defaultValue={account?.name || ""} autoComplete="name" required maxLength="100" placeholder="Name on the door" /></label>
            <label>MOBILE NUMBER<div className="mobile-field"><span>+91</span><input name="mobile" type="tel" inputMode="numeric" autoComplete="tel-national" required pattern="[0-9 ]{10,12}" placeholder="98765 43210" /></div></label>
            <label className="form-span">FLAT / STREET ADDRESS<input name="street" autoComplete="street-address" required maxLength="250" placeholder="Flat, building, street, landmark" /></label>
            <label>CITY<input name="city" autoComplete="address-level2" required maxLength="100" defaultValue="Bengaluru" placeholder="City" /></label>
            <label>STATE<input name="state" autoComplete="address-level1" required maxLength="100" defaultValue="Karnataka" placeholder="State" /></label>
            <label>6-DIGIT PIN CODE<input name="pincode" inputMode="numeric" autoComplete="postal-code" required pattern="[0-9]{6}" maxLength="6" defaultValue={pincode} placeholder="560098" /></label>
          </div>
          <div className="checkout-step payment-step"><span>02</span><div><h3>Payment method</h3><p>Choose how you’d like to pay.</p></div></div>
          <div className="payment-options"><label><input type="radio" name="paymentMethod" value="UPI" defaultChecked /><span><span className="payment-icon">UPI</span><b>UPI</b><small>GPay, PhonePe, Paytm</small></span><Check size={15} /></label><label><input type="radio" name="paymentMethod" value="Card" /><span><CreditCard size={18} /><b>Card</b><small>Credit or debit</small></span><Check size={15} /></label><label><input type="radio" name="paymentMethod" value="Cash on Delivery" /><span><span className="payment-icon cod-icon">₹</span><b>Cash on delivery</b><small>Pay when it arrives</small></span><Check size={15} /></label></div>
          {checkoutError && <p className="checkout-error" role="alert">{checkoutError}</p>}
          <button className="primary-btn place-order" disabled={busy || cart.length === 0}>{busy ? "Placing your order…" : <>Place your order <ArrowRight size={16} /></>}</button>
          <p className="checkout-legal"><ShieldCheck size={14} /> Your details are encrypted and secure.</p>
        </form>
          <aside className="checkout-summary"><span className="eyebrow">ORDER SUMMARY / {cartCount} ITEMS</span><div className="checkout-items">{cart.map(({ product, quantity }) => <div key={product.id}><img src={getProductImage(product)} alt="" /><span>{product.name}<small>Qty {quantity}</small></span><b>{formatINR(product.price * quantity)}</b></div>)}</div><div className="summary-rule" /><div className="summary-line"><span>Subtotal</span><b>{formatINR(cartTotal)}</b></div><div className="summary-line"><span>Delivery</span><b>{cartTotal >= 499 ? "FREE" : formatINR(49)}</b></div><div className="summary-line summary-grand"><span>Total payable</span><b>{formatINR(cartTotal + (cartTotal >= 499 ? 0 : 49))}</b></div><p><Truck size={14} /> Delivering to {pincode}</p></aside>
        </div>
      </Modal>}

      {createOpen && <Modal title="Add product to catalog" onClose={() => setCreateOpen(false)} wide>
        <p className="modal-intro">Upload a product image to S3 & CloudFront CDN and publish directly to the live catalog.</p>
        <form className="stack-form" onSubmit={handleCreateProduct}>
          <div className="form-grid">
            <label className="form-span">PRODUCT NAME<input name="name" required minLength="2" maxLength="140" placeholder="e.g. Sony WH-1000XM5 Wireless Headphones" /></label>
            <label>CATEGORY<select name="category" defaultValue="Electronics">{PRODUCT_CATEGORIES.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
            <label>BADGE TAG<input name="tag" maxLength="40" defaultValue="New arrival" placeholder="New arrival" /></label>
            <label>SELLING PRICE (₹)<input name="price" type="number" min="0" required placeholder="19999" /></label>
            <label>MRP (₹)<input name="mrp" type="number" min="0" required placeholder="24999" /></label>
            <label>STOCK UNITS<input name="stock" type="number" min="0" required defaultValue="15" /></label>
            <label>PRODUCT IMAGE (S3 + CLOUDFRONT)
              <div className="upload-box">
                <input type="file" accept="image/jpeg,image/png,image/webp,image/avif,image/gif" onChange={handleImageUpload} disabled={uploadingImage} />
                <span>{uploadingImage ? <><Upload size={14} /> Uploading to S3…</> : createImageUrl ? <><Check size={14} /> Uploaded to CloudFront CDN</> : <><ImagePlus size={14} /> Choose product image</>}</span>
              </div>
            </label>
            <label className="form-span">IMAGE URL (AUTO-FILLED AFTER UPLOAD)<input name="imageUrl" value={createImageUrl} onChange={(event) => setCreateImageUrl(event.target.value)} placeholder="https://...cloudfront.net/products/..." required /></label>
            <label className="form-span">DESCRIPTION<textarea name="description" rows="3" required maxLength="400" placeholder="Key highlights, specs, and who this gear is built for." /></label>
          </div>
          {createImageUrl && <div className="upload-preview"><img src={createImageUrl} alt="Uploaded product preview" /><span>{createImageUrl}</span></div>}
          {createError && <p className="checkout-error" role="alert">{createError}</p>}
          <button className="primary-btn form-submit" disabled={busy || uploadingImage}>{busy ? "Publishing product…" : <>Publish product <ArrowRight size={15} /></>}</button>
        </form>
      </Modal>}

      {toast && <div className="toast-message"><span><Check size={15} /></span>{toast}</div>}
      {searchOpen && <button className="search-dismiss" aria-label="Close suggestions" onClick={() => setSearchOpen(false)} />}
    </div>
  );
}

function OrderCard({ order }) {
  const steps = ["Order Placed", "Packed", "Shipped", "Out for Delivery", "Delivered"];
  const activeIndex = Math.max(0, steps.indexOf(order.status));
  const statusLabel = steps[activeIndex] || "Order Placed";
  return (
    <article className="order-card">
      <div className="order-card-head"><div><span className="eyebrow">ORDER / {String(order.id).slice(0, 8).toUpperCase()}</span><h3>{statusLabel}</h3><p><Clock3 size={13} /> Placed {new Date(order.createdAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</p></div><div className="order-total"><span>ORDER TOTAL</span><b>{formatINR(order.total)}</b><small>{order.paymentMethod}</small></div></div>
      <div className="order-timeline">{steps.map((step, index) => <div key={step} className={`timeline-step ${index <= activeIndex ? "step-done" : ""} ${index === activeIndex ? "step-current" : ""}`}><span className="timeline-dot">{index < activeIndex ? <Check size={12} /> : index === 0 ? <ShoppingBag size={11} /> : index === 4 ? <PackageCheck size={11} /> : <span />}</span><small>{step}</small></div>)}</div>
      <div className="order-card-items">{order.items?.map((item) => <div key={item.productId}><img src={getProductImage(item)} alt="" /><span>{item.name}<small>Qty {item.quantity}</small></span><b>{formatINR(item.unitPrice * item.quantity)}</b></div>)}</div>
      <div className="order-card-foot"><span><MapPin size={14} /> {order.address?.city}, {order.address?.state} {order.address?.pincode}</span><span><span className="live-dot" /> {order.notificationStatus === "sent" ? "Confirmation sent" : "Order confirmation queued"}</span></div>
    </article>
  );
}

export default App;

import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Bell, Camera, LayoutGrid, Plus, ScanBarcode, Settings, ShoppingBag, Store } from "lucide-react";
import { signOut } from "@/lib/auth/client";
import { clearTestSession } from "@/lib/test-session";
import { LangProvider, LANGS, useI18n } from "@/lib/i18n";
import {
  checkout,
  createShop,
  dismissAlert,
  getShop,
  joinShop,
  leaveShop,
  listAlerts,
  listProducts,
  listSales,
  saveProduct,
  setStock,
  startShopCheckout,
  confirmShopCheckout,
  startShopBillingPortal,
  voidSale,
} from "@/lib/shop.functions";

type Shop = {
  shopId: string;
  role: "admin" | "staff";
  name: string;
  joinCode: string;
  billing: { status: string; dueAt: string; daysLeft: number; locked: boolean; warn: boolean };
};
type Product = {
  id: number;
  barcode: string;
  name: string;
  pricePence: number;
  stock: number;
  lowStockAt: number;
  category: string;
};
type AlertRow = { id: number; barcode: string; name: string; createdAt: string };
type Line = { barcode: string; name: string; pricePence: number; qty: number };

const money = (pence: number) =>
  new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(pence / 100);

export function TillSnap() {
  return (
    <LangProvider>
      <ShopGate />
    </LangProvider>
  );
}

function ShopGate() {
  const { t } = useI18n();
  const [shop, setShop] = useState<Shop | null | undefined>(undefined);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    const next = await getShop();
    setShop(next);
  }, []);

  useEffect(() => {
    const sessionId = new URLSearchParams(window.location.search).get("session_id");
    if (!sessionId) {
      const billingResult = new URLSearchParams(window.location.search).get("billing");
      if (billingResult === "cancel") setError("Checkout was cancelled. No subscription was started.");
      refresh().catch((e: Error) => setError(e.message));
      return;
    }
    confirmShopCheckout({ data: { sessionId } })
      .then(async (result) => {
        if (!result.paid) setError("Stripe is still confirming the payment. Refresh in a moment if your subscription does not appear.");
        await refresh();
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => {
        window.history.replaceState({}, "", "/");
      });
  }, [refresh]);

  if (shop === undefined) {
    return (
      <main className="mx-auto max-w-lg px-5 py-16">
        <p className="display text-3xl">TillSnap</p>
        <p className="mt-2 text-muted">{t.opening}</p>
      </main>
    );
  }

  if (!shop) return <Onboard onReady={setShop} />;
  if (shop.billing.locked) return <Locked shop={shop} />;

  return (
    <>
      {shop.billing.warn ? <PaymentWarning shop={shop} /> : null}
      <Floor shop={shop} bootError={error} />
    </>
  );
}

function PayButton() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <div>
      <button
        type="button"
        disabled={busy}
        className="rounded-full bg-ink px-4 py-3 font-semibold text-paper disabled:opacity-50"
        onClick={() => {
          setBusy(true);
          setError("");
          startShopCheckout()
            .then((result) => {
              window.location.href = result.url;
            })
            .catch((e: Error) => {
              setError(e.message);
              setBusy(false);
            });
        }}
      >
        {busy ? "Opening Stripe…" : "Pay £20 with Stripe"}
      </button>
      {error ? <p className="mt-2 text-sm text-danger">{error}</p> : null}
    </div>
  );
}

function ManageBillingButton() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <div>
      <button
        type="button"
        disabled={busy}
        className="w-full rounded-full border border-line px-4 py-3 font-semibold disabled:opacity-50"
        onClick={() => {
          setBusy(true);
          setError("");
          startShopBillingPortal()
            .then((result) => { window.location.href = result.url; })
            .catch((e: Error) => { setError(e.message); setBusy(false); });
        }}
      >
        {busy ? "Opening billing…" : "Manage subscription"}
      </button>
      {error ? <p className="mt-2 text-sm text-danger">{error}</p> : null}
    </div>
  );
}

function PaymentWarning({ shop }: { shop: Shop }) {
  const due = new Date(shop.billing.dueAt).toLocaleDateString("en-GB");
  const days = shop.billing.daysLeft === 1 ? "1 day" : `${shop.billing.daysLeft} days`;
  return (
    <div className="mx-auto mt-3 max-w-6xl px-4">
      <div className="rounded-xl border border-ink bg-card px-4 py-3">
        <p className="font-semibold">The £20 payment for {shop.name} was due on {due}.</p>
        <p className="mt-1 text-sm">If it is not paid, this shop loses access in {days}.</p>
        {shop.role === "admin" ? (
          <div className="mt-3">
            <PayButton />
          </div>
        ) : (
          <p className="mt-2 text-sm text-muted">Ask the manager to pay. Staff cannot take payment for the subscription.</p>
        )}
      </div>
    </div>
  );
}

function Locked({ shop }: { shop: Shop }) {
  return (
    <main className="mx-auto max-w-lg px-5 py-16">
      <p className="display text-4xl">Shop locked</p>
      <p className="mt-3 text-muted">
        The £20 for {shop.name} was due more than 7 days ago, so the till is closed until it is paid.
      </p>
      {shop.role === "admin" ? (
        <div className="mt-6">
          <PayButton />
        </div>
      ) : (
        <p className="mt-4">Ask the manager to pay in Stripe. You will need a new staff code after it is paid.</p>
      )}
    </main>
  );
}

function Onboard({ onReady }: { onReady: (s: Shop) => void }) {
  const { t } = useI18n();
  const [name, setName] = useState("Corner shop");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const run = async (fn: () => Promise<Shop | null>) => {
    setBusy(true);
    setError("");
    try {
      const shop = await fn();
      if (shop) onReady(shop);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not open the shop");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto grid min-h-screen max-w-lg content-center gap-6 px-5 py-12">
      <div>
        <p className="text-sm font-semibold tracking-wide text-accent uppercase">{t.yourShop}</p>
        <h1 className="display mt-1 text-4xl">{t.openTill}</h1>
        <p className="mt-2 text-muted">{t.openHint}</p>
      </div>
      <section className="rounded-xl border border-line bg-card p-5">
        <h2 className="text-xl">{t.manager}</h2>
        <label className="mt-3 block text-sm font-medium" htmlFor="shop-name">
          {t.shopName}
        </label>
        <input
          id="shop-name"
          className="mt-1 w-full rounded-xl border border-line bg-paper px-3 py-3"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button
          type="button"
          disabled={busy}
          className="mt-3 w-full rounded-full bg-ink px-4 py-3 font-semibold text-paper disabled:opacity-60"
          onClick={() => run(() => createShop({ data: { name } }))}
        >
          {t.createShop}
        </button>
      </section>
      <section className="rounded-xl border border-line bg-card p-5">
        <h2 className="text-xl">{t.staff}</h2>
        <label className="mt-3 block text-sm font-medium" htmlFor="join-code">
          {t.shopCode}
        </label>
        <input
          id="join-code"
          className="mt-1 w-full rounded-xl border border-line bg-paper px-3 py-3 tracking-widest uppercase"
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
        <button
          type="button"
          disabled={busy}
          className="mt-3 w-full rounded-full border border-ink px-4 py-3 font-semibold disabled:opacity-60"
          onClick={() => run(() => joinShop({ data: { code } }))}
        >
          {t.joinShop}
        </button>
      </section>
      {error ? <p className="text-danger">{error}</p> : null}
    </main>
  );
}

type Tab = "scan" | "shelf" | "till" | "add" | "desk" | "settings";

function Floor({ shop, bootError }: { shop: Shop; bootError: string }) {
  const { t } = useI18n();
  const [tab, setTab] = useState<Tab>("till");
  const [products, setProducts] = useState<Product[]>([]);
  const [alerts, setAlerts] = useState<AlertRow[]>([]);
  const [basket, setBasket] = useState<Line[]>([]);
  const [error, setError] = useState(bootError);

  const load = useCallback(async () => {
    const [items, notes] = await Promise.all([listProducts(), listAlerts()]);
    setProducts(items);
    setAlerts(notes);
  }, []);

  useEffect(() => {
    load().catch((e: Error) => setError(e.message));
    const id = window.setInterval(() => {
      if (shop.role === "admin") {
        listAlerts()
          .then(setAlerts)
          .catch(() => undefined);
      }
    }, 8000);
    return () => window.clearInterval(id);
  }, [load, shop.role]);

  const addToBasket = (p: Product) => {
    if (p.stock < 1) {
      setError(`${p.name} is out of stock.`);
      setTab("till");
      return;
    }
    const existing = basket.find((line) => line.barcode === p.barcode);
    if (existing && existing.qty >= p.stock) {
      setError(`Only ${p.stock} ${p.name} available.`);
      setTab("till");
      return;
    }
    setError("");
    if (existing) {
      setBasket(basket.map((line) => line.barcode === p.barcode ? { ...line, qty: line.qty + 1 } : line));
    } else {
      setBasket([...basket, { barcode: p.barcode, name: p.name, pricePence: p.pricePence, qty: 1 }]);
    }
    setTab("till");
  };

  const tabs: Array<[Tab, string, typeof ScanBarcode]> =
    shop.role === "admin"
      ? [
          ["till", t.till, ShoppingBag],
          ["scan", t.scan, ScanBarcode],
          ["shelf", t.shelf, LayoutGrid],
          ["desk", t.desk, Store],
          ["settings", t.settings, Settings],
        ]
      : [
          ["till", t.till, ShoppingBag],
          ["scan", t.scan, ScanBarcode],
          ["add", t.add, Plus],
          ["shelf", t.shelf, LayoutGrid],
          ["settings", t.settings, Settings],
        ];

  return (
    <div className="mx-auto flex min-h-screen max-w-6xl flex-col pb-28">
      <header className="sticky top-0 z-10 flex items-center justify-between gap-3 bg-ink px-4 py-3 text-paper">
        <div>
          <p className="display flex items-center gap-2 text-2xl leading-none">
            <span className="mark" aria-hidden />
            TillSnap
          </p>
          <p className="mt-1 text-sm text-paper/70">
            {shop.name} · {shop.role === "admin" ? t.managerRole : t.staffRole}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {shop.role === "admin" && alerts.length > 0 ? (
            <button
              type="button"
              className="relative rounded-full bg-accent px-3 py-2 text-sm font-semibold text-paper"
              onClick={() => setTab("desk")}
            >
              <span className="inline-flex items-center gap-1">
                <Bell size={16} /> {alerts.length}
              </span>
            </button>
          ) : null}
          <button
            type="button"
            className="rounded-full border border-paper/40 px-4 py-2 text-sm font-semibold"
            onClick={() => setTab("settings")}
          >
            {t.settings}
          </button>
        </div>
      </header>
      {error ? <p className="mx-4 mt-3 rounded-xl bg-card px-3 py-2 text-danger">{error}</p> : null}
      <div className="flex-1 px-4 pt-4">
        {tab === "scan" ? (
          <ScanPane
            products={products}
            onFound={addToBasket}
            onStock={async (barcode, stock) => {
              await setStock({ data: { barcode, stock } });
              await load();
            }}
            onError={setError}
          />
        ) : null}
        {tab === "shelf" ? <Shelf products={products} onSell={addToBasket} /> : null}
        {tab === "till" ? (
          <Till
            products={products}
            basket={basket}
            setBasket={setBasket}
            onPaid={async (method, cashReceivedPence) => {
              await checkout({
                data: { lines: basket.map((l) => ({ barcode: l.barcode, qty: l.qty })), method, cashReceivedPence },
              });
              setBasket([]);
              await load();
            }}
            onVoid={async () => {
              const recent = await listSales();
              const target = (recent?.rows || []).find((s) => !s.voided);
              if (!target) throw new Error("No sale to void.");
              await voidSale({ data: { saleId: target.id } });
              await load();
            }}
            canVoid={shop.role === "admin"}
            onError={setError}
          />
        ) : null}
        {tab === "settings" ? <SettingsPane role={shop.role} billing={shop.billing} /> : null}
        {tab === "add" && shop.role === "staff" ? (
          <AddProductForm products={products} onChange={load} onError={setError} />
        ) : null}
        {tab === "desk" && shop.role === "admin" ? (
          <Desk
            shop={shop}
            products={products}
            alerts={alerts}
            onChange={load}
            onError={setError}
          />
        ) : null}
      </div>
      <nav className="fixed inset-x-0 bottom-0 border-t border-line bg-card/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl px-1 pb-[env(safe-area-inset-bottom)]">
          {tabs.map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              className={`flex flex-1 flex-col items-center gap-1 py-2.5 text-[11px] font-semibold ${
                tab === id ? "text-accent" : "text-muted"
              }`}
              onClick={() => setTab(id)}
            >
              <span className={`rounded-full px-3 py-1 ${tab === id ? "bg-accent/10" : ""}`}>
                <Icon size={20} />
              </span>
              {label}
              {id === "till" && basket.length ? ` (${basket.reduce((n, l) => n + l.qty, 0)})` : ""}
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}

type DetectorCtor = new (o: { formats: string[] }) => {
  detect: (s: HTMLVideoElement) => Promise<Array<{ rawValue: string }>>;
};

function BarcodeCam({
  onCode,
  onError,
  once,
  label,
}: {
  onCode: (code: string) => void;
  onError: (m: string) => void;
  once?: boolean;
  label?: string;
}) {
  const [live, setLive] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const onCodeRef = useRef(onCode);
  const onErrorRef = useRef(onError);
  onCodeRef.current = onCode;
  onErrorRef.current = onError;

  const start = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: "environment" } },
      });
      streamRef.current = stream;
      setLive(true);
    } catch (e) {
      onErrorRef.current(e instanceof Error ? e.message : "Allow the camera to scan a barcode.");
    }
  };

  useEffect(() => {
    if (!live) return;
    const video = videoRef.current;
    const stream = streamRef.current;
    if (!video || !stream) return;
    let stop = false;
    let controls: { stop: () => void } | null = null;
    video.srcObject = stream;
    video.setAttribute("playsinline", "true");
    void video.play().catch(() => undefined);

    const seen = { last: "", until: 0 };
    const accept = (value: string) => {
      const now = Date.now();
      if (!value || (value === seen.last && now < seen.until)) return;
      seen.last = value;
      seen.until = now + 1400;
      onCodeRef.current(value);
      if (once) {
        stop = true;
        controls?.stop();
        stream.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        setLive(false);
      }
    };

    const Detector = (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
    if (Detector) {
      const detector = new Detector({
        formats: ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "qr_code"],
      });
      const tick = async () => {
        if (stop || !videoRef.current) return;
        try {
          const codes = await detector.detect(videoRef.current);
          const value = codes[0]?.rawValue;
          if (value) accept(value);
        } catch {
          /* frame not ready */
        }
        if (!stop) requestAnimationFrame(() => void tick());
      };
      void tick();
    } else {
      void import("@zxing/browser")
        .then(async ({ BrowserMultiFormatReader }) => {
          if (stop) return;
          const reader = new BrowserMultiFormatReader();
          controls = await reader.decodeFromVideoElement(video, (result) => {
            const value = result?.getText();
            if (value) accept(value);
          });
        })
        .catch((e: Error) => onErrorRef.current(e.message || "This phone could not start the barcode reader."));
    }

    return () => {
      stop = true;
      controls?.stop();
      stream.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    };
  }, [live, once]);

  return (
    <div className="overflow-hidden rounded-xl border border-line bg-ink">
      {live ? (
        <video ref={videoRef} className="aspect-video w-full object-cover" muted playsInline autoPlay />
      ) : (
        <button
          type="button"
          className="flex aspect-video w-full flex-col items-center justify-center gap-2 text-paper"
          onClick={() => void start()}
        >
          <Camera size={28} />
          {label ?? "Scan barcode"}
        </button>
      )}
    </div>
  );
}

function ScanPane({
  products,
  onFound,
  onStock,
  onError,
}: {
  products: Product[];
  onFound: (p: Product) => void;
  onStock: (barcode: string, stock: number) => Promise<void>;
  onError: (m: string) => void;
}) {
  const [code, setCode] = useState("");
  const [qty, setQty] = useState("");
  const hit = products.find((p) => p.barcode === code.trim());

  useEffect(() => {
    if (hit) setQty(String(hit.stock));
  }, [hit]);

  return (
    <section className="space-y-4">
      <BarcodeCam onCode={setCode} onError={onError} />
      <label className="block text-sm font-medium" htmlFor="barcode">
        Barcode
      </label>
      <input
        id="barcode"
        inputMode="numeric"
        className="w-full rounded-xl border border-line bg-card px-3 py-3 text-lg"
        placeholder="Scan or type"
        value={code}
        onChange={(e) => setCode(e.target.value)}
      />
      {!hit && code.trim().length >= 4 ? (
        <p className="text-muted">Not on the shelf yet. A manager can add it from Desk.</p>
      ) : null}
      {hit ? (
        <article className="rounded-xl border border-line bg-card p-4">
          <p className="text-sm text-muted">{hit.category}</p>
          <h2 className="text-2xl">{hit.name}</h2>
          <p className="mt-1 text-2xl font-semibold">{money(hit.pricePence)}</p>
          <p className={hit.stock <= 0 ? "text-danger font-semibold" : hit.stock <= hit.lowStockAt ? "text-accent" : "text-moss"}>
            {hit.stock <= 0 ? "Out of stock" : `${hit.stock} on the shelf`}
          </p>
          <label className="mt-3 block text-sm font-medium" htmlFor="qty">
            Set stock
          </label>
          <div className="mt-1 flex gap-2">
            <input
              id="qty"
              inputMode="numeric"
              className="w-full rounded-xl border border-line bg-paper px-3 py-3"
              value={qty}
              onChange={(e) => setQty(e.target.value)}
            />
            <button
              type="button"
              className="rounded-full bg-ink px-4 py-3 font-semibold text-paper"
              onClick={() =>
                onStock(hit.barcode, Number(qty) || 0).catch((e: Error) => onError(e.message))
              }
            >
              Save
            </button>
          </div>
          <button
            type="button"
            className="mt-3 w-full rounded-full bg-accent px-4 py-3 font-semibold text-paper"
            onClick={() => onFound(hit)}
          >
            Add to till
          </button>
        </article>
      ) : null}
    </section>
  );
}

function Shelf({ products, onSell }: { products: Product[]; onSell: (p: Product) => void }) {
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState("All");
  const categories = ["All", ...new Set(products.map((p) => p.category).filter(Boolean)), "Low stock", "Out of stock"];
  const rows = products.filter((p) => {
    const matchesSearch = `${p.name} ${p.barcode}`.toLowerCase().includes(q.toLowerCase());
    const matchesFilter =
      filter === "All" ||
      (filter === "Low stock" && p.stock > 0 && p.stock <= p.lowStockAt) ||
      (filter === "Out of stock" && p.stock <= 0) ||
      (!["All", "Low stock", "Out of stock"].includes(filter) && p.category === filter);
    return matchesSearch && matchesFilter;
  });
  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-3xl">Shelf</h2>
        <p className="mt-1 text-sm text-muted">{products.length} products · {products.filter((p) => p.stock <= p.lowStockAt).length} need attention</p>
      </div>
      <input
        aria-label="Search products by name or barcode"
        className="w-full rounded-xl border border-line bg-card px-3 py-3"
        placeholder="Search products or scan a barcode"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <div className="flex gap-2 overflow-x-auto pb-1" aria-label="Filter products">
        {categories.map((category) => (
          <button
            key={category}
            type="button"
            aria-pressed={filter === category}
            className={`shrink-0 rounded-full border px-4 py-2 text-sm font-semibold ${filter === category ? "border-ink bg-ink text-paper" : "border-line bg-card"}`}
            onClick={() => setFilter(category)}
          >
            {category}
          </button>
        ))}
      </div>
      {rows.map((p) => (
        <article key={p.id} className="flex items-center justify-between gap-3 rounded-xl border border-line bg-card p-4">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">{p.category}</p>
            <h3 className="mt-1 text-lg leading-tight">{p.name}</h3>
            <p className="text-sm text-muted">{p.barcode}</p>
            <p className={p.stock <= 0 ? "font-semibold text-danger" : p.stock <= p.lowStockAt ? "font-semibold text-accent" : "text-moss"}>
              {p.stock <= 0 ? "Out of stock" : p.stock <= p.lowStockAt ? `Low stock · ${p.stock} left` : `${p.stock} in stock`}
            </p>
          </div>
          <div className="shrink-0 text-right">
            <p className="text-lg font-semibold">{money(p.pricePence)}</p>
            <button type="button" disabled={p.stock <= 0} className="mt-2 rounded-full bg-ink px-3 py-2 text-sm font-semibold text-paper disabled:cursor-not-allowed disabled:opacity-40" onClick={() => onSell(p)}>
              Add to till
            </button>
          </div>
        </article>
      ))}
      {rows.length === 0 ? <p className="rounded-xl border border-dashed border-line p-5 text-center text-muted">No products match this search or filter.</p> : null}
    </section>
  );
}

function Till({
  products,
  basket,
  setBasket,
  onPaid,
  onVoid,
  canVoid,
  onError,
}: {
  products: Product[];
  basket: Line[];
  setBasket: (next: Line[] | ((lines: Line[]) => Line[])) => void;
  onPaid: (method: "cash" | "card", cashReceivedPence?: number) => Promise<void>;
  onVoid: () => Promise<void>;
  canVoid: boolean;
  onError: (m: string) => void;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [typed, setTyped] = useState("");
  const [note, setNote] = useState("");
  const [method, setMethod] = useState<"cash" | "card" | null>(null);
  const [cashInput, setCashInput] = useState("");
  const total = basket.reduce((n, l) => n + l.pricePence * l.qty, 0);
  const receivedPence = /^\d*(?:\.\d{0,2})?$/.test(cashInput) && cashInput !== ""
    ? Math.round(Number(cashInput) * 100)
    : 0;
  const changePence = receivedPence - total;
  const appendCash = (key: string) => {
    setCashInput((current) => {
      if (key === "clear") return "";
      if (key === "back") return current.slice(0, -1);
      if (key === "." && current.includes(".")) return current;
      if (key === "." && !current) return "0.";
      const next = current + key;
      const [pounds, pennies = ""] = next.split(".");
      if (pennies.length > 2 || pounds.length > 7) return current;
      return next;
    });
  };
  const pay = (selected: "cash" | "card") => {
    if (selected === "cash" && receivedPence < total) {
      onError("The amount received must cover the total.");
      return;
    }
    setBusy(true);
    setNote("");
    onPaid(selected, selected === "cash" ? receivedPence : undefined)
      .then(() => {
        setNote(selected === "card" ? "Card payment recorded. Make sure it was approved on the terminal." : `Cash sale complete · give ${money(changePence)} change.`);
        setMethod(null);
        setCashInput("");
      })
      .catch((e: Error) => onError(e.message))
      .finally(() => setBusy(false));
  };

  const addCode = (raw: string) => {
    const code = raw.trim();
    if (!code) return;
    const product = products.find((p) => p.barcode === code);
    if (!product) {
      onError(`${t.nothing} ${code}.`);
      return;
    }
    if (product.stock < 1) {
      onError(`${product.name} is out of stock.`);
      return;
    }
    onError("");
    const existing = basket.find((line) => line.barcode === product.barcode);
    if (existing && existing.qty >= product.stock) {
      onError(`Only ${product.stock} ${product.name} available.`);
      return;
    }
    if (existing) {
      setBasket(basket.map((line) => line.barcode === product.barcode ? { ...line, qty: line.qty + 1 } : line));
    } else {
      setBasket([...basket, { barcode: product.barcode, name: product.name, pricePence: product.pricePence, qty: 1 }]);
    }
  };

  const changeQty = (line: Line, delta: number) => {
    const product = products.find((p) => p.barcode === line.barcode);
    const available = product?.stock ?? 0;
    setBasket((lines) =>
      lines
        .map((item) =>
          item.barcode === line.barcode
            ? { ...item, qty: Math.min(available, Math.max(0, item.qty + delta)) }
            : item,
        )
        .filter((item) => item.qty > 0),
    );
  };

  return (
    <section className="grid gap-4 lg:grid-cols-2 lg:items-start">
      <div className="space-y-3">
        <div>
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-accent">Point of sale</p>
          <h2 className="display text-4xl">{t.till}</h2>
          <p className="mt-1 text-sm text-muted">Scan products or enter a barcode to build the customer's basket.</p>
        </div>
        <BarcodeCam onCode={addCode} onError={onError} label={t.scanBarcode} />
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            addCode(typed);
            setTyped("");
          }}
        >
          <input
            inputMode="numeric"
            className="w-full rounded-xl border border-line bg-card px-4 py-4 text-lg"
            placeholder={t.typeBarcode}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
          />
          <button type="submit" className="rounded-xl bg-ink px-5 py-4 text-lg font-semibold text-paper">{t.add}</button>
        </form>
      </div>
      <div className="space-y-3">
        <div>
          <p className="text-sm font-semibold uppercase tracking-[0.18em] text-accent">Current sale</p>
          <h2 className="display text-4xl">{t.basket}</h2>
        </div>
        {basket.length === 0 ? <p className="rounded-xl border border-dashed border-line bg-card p-6 text-center text-muted">{t.emptyBasket}</p> : null}
        {basket.map((l) => {
          const stock = products.find((p) => p.barcode === l.barcode)?.stock ?? 0;
          return (
            <div key={l.barcode} className="rounded-xl border border-line bg-card px-4 py-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-lg font-semibold leading-tight">{l.name}</p>
                  <p className="mt-1 text-sm text-muted">{money(l.pricePence)} each · {stock} available</p>
                </div>
                <p className="shrink-0 text-lg font-semibold tabular-nums">{money(l.pricePence * l.qty)}</p>
              </div>
              <div className="mt-3 flex items-center justify-between gap-3">
                <div className="inline-flex items-center rounded-xl border border-line">
                  <button type="button" aria-label={`Remove one ${l.name}`} className="min-h-11 min-w-11 rounded-xl text-xl font-semibold disabled:opacity-30" disabled={busy} onClick={() => changeQty(l, -1)}>−</button>
                  <span className="min-w-8 text-center font-semibold tabular-nums">{l.qty}</span>
                  <button type="button" aria-label={`Add one ${l.name}`} className="min-h-11 min-w-11 rounded-xl text-xl font-semibold disabled:opacity-30" disabled={busy || l.qty >= stock} onClick={() => changeQty(l, 1)}>+</button>
                </div>
                <button type="button" className="rounded-full border border-line px-4 py-2 text-sm font-semibold" disabled={busy} onClick={() => setBasket(basket.filter((x) => x.barcode !== l.barcode))}>{t.remove}</button>
              </div>
            </div>
          );
        })}
        <div className="rounded-2xl bg-ink px-5 py-5 text-paper shadow-sm">
          <p className="text-sm text-paper/70">{basket.reduce((n, line) => n + line.qty, 0)} items</p>
          <p className="display text-5xl tabular-nums">{t.total} {money(total)}</p>
        </div>
        {!method ? (
          <div className="grid grid-cols-2 gap-3">
            <button type="button" disabled={!basket.length || busy} className="rounded-xl border-2 border-moss bg-moss px-4 py-5 text-xl font-semibold text-paper disabled:opacity-40" onClick={() => { setMethod("cash"); setCashInput(""); onError(""); }}>
              Cash
              <span className="mt-1 block text-sm font-normal text-paper/80">Enter amount received</span>
            </button>
            <button type="button" disabled={!basket.length || busy} className="rounded-xl border-2 border-ink bg-ink px-4 py-5 text-xl font-semibold text-paper disabled:opacity-40" onClick={() => { setMethod("card"); onError(""); }}>
              Card
              <span className="mt-1 block text-sm font-normal text-paper/80">Use card terminal</span>
            </button>
          </div>
        ) : method === "cash" ? (
          <div className="space-y-3 rounded-2xl border border-line bg-card p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xl font-semibold">Cash received</h3>
              <button type="button" className="text-sm font-semibold text-muted underline" onClick={() => setMethod(null)}>Change method</button>
            </div>
            <p className="text-sm text-muted">Sale total: <strong className="text-ink">{money(total)}</strong></p>
            <div className="rounded-xl bg-paper p-4 text-right">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted">Amount given</p>
              <p className="display text-4xl tabular-nums">{money(receivedPence)}</p>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {["1","2","3","4","5","6","7","8","9",".","0","back"].map((key) => (
                <button key={key} type="button" disabled={busy} className="min-h-14 rounded-xl border border-line bg-paper text-xl font-semibold active:bg-line" onClick={() => appendCash(key)}>
                  {key === "back" ? "⌫" : key}
                </button>
              ))}
              <button type="button" disabled={busy} className="col-span-3 rounded-xl border border-line px-3 py-2 text-sm font-semibold" onClick={() => appendCash("clear")}>Clear amount</button>
            </div>
            <div className={changePence >= 0 ? "rounded-xl bg-moss p-4 text-paper" : "rounded-xl bg-paper p-4 text-ink"}>
              <p className="text-sm opacity-80">{changePence >= 0 ? "Change to give" : "Still owed"}</p>
              <p className="display text-4xl tabular-nums">{money(Math.abs(changePence))}</p>
            </div>
            <button type="button" disabled={busy || receivedPence < total} className="w-full rounded-xl bg-moss px-4 py-4 text-lg font-semibold text-paper disabled:cursor-not-allowed disabled:opacity-40" onClick={() => pay("cash")}>
              {busy ? "Recording sale…" : `Confirm cash · give ${money(Math.max(0, changePence))} change`}
            </button>
          </div>
        ) : (
          <div className="space-y-3 rounded-2xl border border-line bg-card p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xl font-semibold">Card payment</h3>
              <button type="button" className="text-sm font-semibold text-muted underline" onClick={() => setMethod(null)}>Change method</button>
            </div>
            <p className="text-muted">Take {money(total)} on the shop's separate card terminal. Only continue after the terminal approves the payment.</p>
            <button type="button" disabled={busy} className="w-full rounded-xl bg-ink px-4 py-4 text-lg font-semibold text-paper disabled:opacity-40" onClick={() => pay("card")}>
              {busy ? "Recording sale…" : "Card approved · record sale"}
            </button>
          </div>
        )}
        <button type="button" disabled={!basket.length || busy} className="w-full rounded-xl border border-line px-4 py-3 font-semibold disabled:opacity-50" onClick={() => { setBasket([]); setMethod(null); setCashInput(""); onError(""); setNote(""); }}>
          {t.cancelSale}
        </button>
        {canVoid ? (
          <button type="button" disabled={busy} className="w-full rounded-xl border border-danger px-4 py-3 font-semibold text-danger disabled:opacity-50" onClick={() => {
            setBusy(true);
            onVoid().then(() => setNote(t.voided)).catch((e: Error) => onError(e.message)).finally(() => setBusy(false));
          }}>{t.voidLast}</button>
        ) : null}
        {note ? <p className="rounded-xl bg-moss/10 p-3 font-semibold text-moss">{note}</p> : null}
        <p className="rounded-lg bg-paper px-3 py-2 text-xs leading-relaxed text-muted">Card payments are taken on your separate card terminal. TillSnap records the sale but does not charge the customer's card.</p>
      </div>
    </section>
  );
}
function SettingsPane({
  role,
  billing,
}: {
  role: "admin" | "staff";
  billing: Shop["billing"];
}) {
  const { lang, setLang, t } = useI18n();
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);

  const confirm = async () => {
    setBusy(true);
    try {
      if (role === "staff") await leaveShop();
      await clearTestSession();
      await signOut();
    } catch {
      setBusy(false);
    }
  };

  return (
    <section className="mx-auto max-w-lg space-y-4">
      <h2 className="text-3xl">{t.settings}</h2>
      {role === "admin" ? (
        <section className="space-y-3 rounded-xl border border-line bg-card p-4">
          <div>
            <h3 className="text-xl font-semibold">Shop billing</h3>
            <p className="mt-1 text-sm text-muted">£20 per shop each month after your 14-day trial. Secure checkout and card details are handled by Stripe.</p>
            <p className="mt-2 text-sm font-semibold">Status: {billing.status.replaceAll("_", " ")}</p>
          </div>
          <PayButton />
          <ManageBillingButton />
        </section>
      ) : (
        <p className="rounded-xl border border-line bg-card p-4 text-sm text-muted">Subscription billing is managed by your shop manager.</p>
      )}
      <Link to="/get" className="block rounded-xl border border-line bg-card px-4 py-4 font-semibold">
        Get the app on this phone
      </Link>
      <label className="block text-sm font-medium">
        {t.language}
        <select
          className="mt-1 w-full rounded-xl border border-line bg-card px-3 py-4 text-lg"
          value={lang}
          onChange={(e) => setLang(e.target.value as typeof lang)}
        >
          {LANGS.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>
      </label>
      <button type="button" className="w-full rounded-full border border-danger px-4 py-4 text-lg font-semibold text-danger" onClick={() => setAsk(true)}>
        {t.signOut}
      </button>
      {ask ? (
        <div className="rounded-xl border border-line bg-card p-4">
          <p className="text-lg">{role === "staff" ? t.staffWarn : t.adminWarn}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className="rounded-full bg-ink px-4 py-3 font-semibold text-paper" disabled={busy} onClick={() => void confirm()}>
              {busy ? t.signingOut : t.signOut}
            </button>
            <button type="button" className="rounded-full border border-line px-4 py-3 font-semibold" onClick={() => setAsk(false)}>
              {t.stay}
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

function AddProductForm({
  products,
  onChange,
  onError,
}: {
  products: Product[];
  onChange: () => Promise<void>;
  onError: (m: string) => void;
}) {
  const [form, setForm] = useState({
    name: "",
    barcode: "",
    price: "1.00",
    stock: "0",
    category: "Grocery",
  });

  return (
    <form
      className="space-y-2 rounded-xl border border-line bg-card p-4"
      onSubmit={(e) => {
        e.preventDefault();
        const pounds = Number(form.price);
        saveProduct({
          data: {
            name: form.name,
            barcode: form.barcode.trim(),
            pricePence: Math.round(pounds * 100),
            stock: Number(form.stock) || 0,
            lowStockAt: 3,
            category: form.category,
          },
        })
          .then(() => {
            setForm({ name: "", barcode: "", price: "1.00", stock: "0", category: form.category });
            return onChange();
          })
          .catch((err: Error) => onError(err.message));
      }}
    >
      <h2 className="text-xl">Add a product</h2>
      <BarcodeCam
        once
        onError={onError}
        onCode={(barcode) => {
          const existing = products.find((p) => p.barcode === barcode);
          setForm((current) => ({
            ...current,
            barcode,
            name: existing?.name ?? current.name,
            price: existing ? (existing.pricePence / 100).toFixed(2) : current.price,
            stock: existing ? String(existing.stock) : current.stock,
            category: existing?.category ?? current.category,
          }));
        }}
      />
      <Field label="Name" value={form.name} onChange={(name) => setForm({ ...form, name })} />
      <Field label="Barcode" value={form.barcode} onChange={(barcode) => setForm({ ...form, barcode })} />
      <Field label="Price (£)" value={form.price} onChange={(price) => setForm({ ...form, price })} />
      <Field label="Stock" value={form.stock} onChange={(stock) => setForm({ ...form, stock })} />
      <label className="block text-sm font-medium">
        Category
        <select
          className="mt-1 w-full rounded-xl border border-line bg-paper px-3 py-3"
          value={form.category}
          onChange={(e) => setForm({ ...form, category: e.target.value })}
        >
          {["Grocery", "Drinks", "Snacks", "Household", "Other"].map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
      <button type="submit" className="w-full rounded-full bg-ink px-4 py-3 font-semibold text-paper">
        Save product
      </button>
    </form>
  );
}

function Desk({
  shop,
  products,
  alerts,
  onChange,
  onError,
}: {
  shop: Shop;
  products: Product[];
  alerts: AlertRow[];
  onChange: () => Promise<void>;
  onError: (m: string) => void;
}) {
  const [sales, setSales] = useState<Array<{ id: number; totalPence: number; createdAt: string; method: string; voided: boolean }>>([]);
  const [month, setMonth] = useState({ cash: 0, card: 0 });
  const out = products.filter((p) => p.stock <= 0).length;
  const low = products.filter((p) => p.stock > 0 && p.stock <= p.lowStockAt).length;

  useEffect(() => {
    listSales()
      .then((report) => {
        setSales(report.rows);
        setMonth({ cash: report.monthCash, card: report.monthCard });
      })
      .catch((e: Error) => onError(e.message));
  }, [onError, products]);

  return (
    <section className="space-y-4">
      <div className="grid grid-cols-3 gap-2">
        <Stat label="Lines" value={String(products.length)} />
        <Stat label="Low" value={String(low)} />
        <Stat label="Out" value={String(out)} />
      </div>
      <article className="rounded-xl border border-line bg-card p-4">
        <p className="text-sm text-muted">Taken this month</p>
        <p className="display text-4xl">{money(month.cash + month.card)}</p>
        <p className="mt-1 text-sm text-muted">
          Cash {money(month.cash)} · Card {money(month.card)}
        </p>
      </article>
      <article className="rounded-xl border border-line bg-card p-4">
        <p className="text-sm text-muted">Staff join code</p>
        <p className="display text-3xl tracking-widest">{shop.joinCode}</p>
      </article>
      {alerts.map((a) => (
        <article key={a.id} className="rounded-xl border border-line bg-card p-4">
          <p className="font-semibold text-danger">{a.name} is out of stock</p>
          <p className="text-sm text-muted">{a.barcode}</p>
          <button
            type="button"
            className="mt-2 rounded-full border border-line px-3 py-2 text-sm font-semibold"
            onClick={() =>
              dismissAlert({ data: { id: a.id } })
                .then(onChange)
                .catch((e: Error) => onError(e.message))
            }
          >
            Dismiss
          </button>
        </article>
      ))}
      <AddProductForm products={products} onChange={onChange} onError={onError} />
      <div>
        <h2 className="text-xl">Recent sales</h2>
        {sales.length === 0 ? <p className="mt-1 text-muted">No sales yet.</p> : null}
        {sales.map((s) => (
          <p key={s.id} className="mt-2 flex justify-between text-sm">
            <span className="text-muted">{s.createdAt.slice(0, 16).replace("T", " ")}</span>
            <span className="font-semibold">
              {s.voided ? "Cancelled" : `${s.method === "card" ? "Card" : "Cash"} ${money(s.totalPence)}`}
            </span>
          </p>
        ))}
      </div>
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-line bg-card p-3">
      <p className="text-xs text-muted">{label}</p>
      <p className="text-2xl font-semibold">{value}</p>
    </div>
  );
}

function Field({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="block text-sm font-medium">
      {label}
      <input
        className="mt-1 w-full rounded-xl border border-line bg-paper px-3 py-3"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required
      />
    </label>
  );
}

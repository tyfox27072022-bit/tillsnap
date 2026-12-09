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

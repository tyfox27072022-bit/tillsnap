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

// RESTORED_MARKER_PLACEHOLDER_SEE_ARTIFACTS

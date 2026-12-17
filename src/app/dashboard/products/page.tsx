"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import useSWR from "swr";
import { Plus, Search, Layers } from "lucide-react";
import { ProductTable, type Product } from "@/components/products/product-table";
import { AddProductModal } from "@/components/products/add-product-modal";
import { BulkUploadModal } from "@/components/products/bulk-upload-modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { fetcher } from "@/lib/fetcher";
import type { ListingStatus } from "@/types";

const FILTER_TABS = [
  { label: "Hepsi",         value: "all"     },
  { label: "Aktif",         value: "active"  },
  { label: "Duraklatıldı",  value: "paused"  },
  { label: "Sıcak",         value: "hot"     },
] as const;

type FilterValue = (typeof FILTER_TABS)[number]["value"];

export default function ProductsPage() {
  const [filter, setFilter] = useState<FilterValue>("all");
  const [search, setSearch] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);

  const { data, error, isLoading, mutate } = useSWR("/api/products", fetcher);
  const rawProducts = Array.isArray(data?.data) ? data.data : Array.isArray(data) ? data : [];
  // API veya eski SWR önbelleği geçici olarak boş bir satır döndürse bile tablo çökmesin.
  const products = rawProducts.filter((product: unknown): product is Product => {
    return Boolean(product && typeof product === "object" && "id" in product && typeof product.id === "string");
  });

  // Client-side filter
  const filtered = products.filter((p: { status: ListingStatus; pollTier: string; asin: string; title: string }) => {
    const matchesFilter =
      filter === "all"    ? true :
      filter === "active" ? p.status === "active" :
      filter === "paused" ? p.status === "paused" :
      filter === "hot"    ? p.pollTier === "hot"   :
      true;

    const q = search.toLowerCase();
    const matchesSearch =
      !q ||
      p.asin.toLowerCase().includes(q) ||
      p.title?.toLowerCase().includes(q);

    return matchesFilter && matchesSearch;
  });

  const runAction = async (url: string, method: string, failMsg: string) => {
    try {
      const res = await fetch(url, { method });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        alert(j.error ?? failMsg);
        return;
      }
      mutate();
    } catch {
      alert(failMsg);
    }
  };

  const handleRefresh = (id: string) => runAction(`/api/products/${id}/scrape`, "POST", "Yenileme başarısız.");
  const handleDelete = async (id: string) => {
    if (!confirm("Bu ürünü silmek istediğinize emin misiniz?")) return;
    await runAction(`/api/products/${id}`, "DELETE", "Silme başarısız.");
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
      className="space-y-6 max-w-7xl mx-auto"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">Ürünler</h1>
          <p className="text-sm text-slate-400 mt-1">
            {products.length} ürün takip ediliyor
          </p>
        </div>
        <div className="grid grid-cols-2 sm:flex items-center gap-2.5">
          <Button variant="ghost" className="min-h-10 sm:min-h-0" onClick={() => setBulkOpen(true)}>
            <Layers className="h-4 w-4" />
            Toplu ASIN
          </Button>
          <Button className="min-h-10 sm:min-h-0" onClick={() => setModalOpen(true)}>
            <Plus className="h-4 w-4" />
            Ürün Ekle
          </Button>
        </div>
      </div>

      {/* Filters + Search */}
      <div className="flex flex-col sm:flex-row gap-3 sm:gap-4 sm:items-center">
        {/* Tabs */}
        <div className="flex gap-1 bg-slate-900/60 border border-slate-700/50 rounded-xl p-1 overflow-x-auto max-w-full">
          {FILTER_TABS.map((tab) => (
            <button
              key={tab.value}
              onClick={() => setFilter(tab.value)}
              className={`flex-1 sm:flex-none whitespace-nowrap px-3 py-2 sm:py-1.5 rounded-lg text-sm font-medium transition-all duration-200 ${
                filter === tab.value
                  ? "bg-gradient-to-r from-violet-600 to-blue-600 text-white shadow-lg"
                  : "text-slate-400 hover:text-white hover:bg-white/5"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Search */}
        <div className="w-full sm:flex-1 sm:max-w-xs">
          <Input
            placeholder="ASIN veya başlık ara..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            icon={<Search className="h-4 w-4" />}
          />
        </div>
      </div>

      {/* Table */}
      <div className="bg-slate-900/50 backdrop-blur-xl border border-slate-700/50 rounded-2xl overflow-hidden">
        {error && (
          <div role="alert" className="m-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">
            Ürünler yüklenemedi. Sayfayı yenileyip tekrar dene.
          </div>
        )}
        <ProductTable
          products={filtered}
          loading={isLoading}
          onRefresh={handleRefresh}
          onDelete={handleDelete}
          onAddProduct={() => setModalOpen(true)}
        />
      </div>

      {/* Add Product Modal */}
      <AddProductModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onSuccess={() => mutate()}
      />

      {/* Toplu ASIN/URL Yükle */}
      <BulkUploadModal
        open={bulkOpen}
        onClose={() => setBulkOpen(false)}
        onSuccess={() => mutate()}
      />
    </motion.div>
  );
}

"use client";

import { useState } from "react";
import useSWR from "swr";
import { Plus, Search, Layers } from "lucide-react";
import { ProductGrid, type GridProduct } from "./product-grid";
import { AddProductModal } from "@/components/products/add-product-modal";
import { BulkUploadModal } from "@/components/products/bulk-upload-modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { fetcher } from "@/lib/fetcher";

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
  const products = rawProducts.filter((product: unknown): product is GridProduct => {
    return Boolean(product && typeof product === "object" && "id" in product && typeof product.id === "string");
  });

  // Client-side filter
  const filtered = products.filter((p: GridProduct) => {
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
    <div className="ln-urunler space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="ln-baslik">Ürünler</h1>
          <p className="ln-not">{products.length} ürün takip ediliyor</p>
        </div>
        <div className="grid grid-cols-2 sm:flex items-center gap-2.5">
          <Button variant="ghost" onClick={() => setBulkOpen(true)}>
            <Layers className="h-4 w-4" />
            Toplu ASIN
          </Button>
          <Button onClick={() => setModalOpen(true)}>
            <Plus className="h-4 w-4" />
            Ürün Ekle
          </Button>
        </div>
      </div>

      {/* Filters + Search */}
      <div className="flex flex-col sm:flex-row gap-3 sm:gap-4 sm:items-center">
        <div className="ln-sekmeler">
          {FILTER_TABS.map((tab) => (
            <button key={tab.value} type="button" aria-pressed={filter === tab.value} onClick={() => setFilter(tab.value)}>
              {tab.label}
            </button>
          ))}
        </div>
        <div className="w-full sm:flex-1 sm:max-w-xs">
          <Input
            aria-label="ASIN veya başlık ara"
            placeholder="ASIN veya başlık ara..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            icon={<Search className="h-4 w-4" />}
          />
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">
          Ürünler yüklenemedi. Sayfayı yenileyip tekrar dene.
        </div>
      )}
      <ProductGrid
        key={filter}
        products={filtered}
        loading={isLoading}
        onRefresh={handleRefresh}
        onDelete={handleDelete}
        onAdd={() => setModalOpen(true)}
      />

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
    </div>
  );
}

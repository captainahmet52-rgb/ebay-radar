import { ETSY_MIXED_SUBCATEGORY, findCatalogCategory } from "@/lib/etsy-catalog";

export function storeSelectionLabel(subCategory: string | null | undefined, productTypes?: readonly string[] | null): string {
  if (subCategory !== ETSY_MIXED_SUBCATEGORY) return subCategory ?? "";
  return productTypes?.length ? `${productTypes.length} ürün karışık` : "Hepsi karışık";
}

export function selectableTypes(category: string, productTypes?: readonly string[] | null): string[] {
  const types = [...(findCatalogCategory(category)?.subCategories ?? [])];
  return productTypes?.length ? types.filter((type) => productTypes.includes(type)) : types;
}

export function isValidTypeList(category: string, productTypes: readonly string[]): boolean {
  const types: readonly string[] = findCatalogCategory(category)?.subCategories ?? [];
  return productTypes.every((type) => types.includes(type));
}

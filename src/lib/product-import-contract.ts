export const MAX_PRODUCT_IMPORT = 500;

export type ProductImportSuggestion = {
  brand: string;
  catalogNumber: string;
  category: string | null;
  subcategory: string | null;
  type: string | null;
  source: 'manual' | 'automatic' | 'fallback' | 'unclassified';
};

export type ProductImportIssue = {
  brand: string;
  catalogNumber: string;
  reason: string;
};

export type ProductImportResult = {
  createdCount: number;
  skippedCount: number;
  failedCount: number;
  classifiedCount: number;
  fallbackCount: number;
  unclassifiedCount: number;
  isListed: boolean;
  skipped: ProductImportIssue[];
  failed: ProductImportIssue[];
};

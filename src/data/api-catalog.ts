// Shared API metadata types. Endpoint values come only from GET /api/list.
export interface ApiParameter {
  name: string;
  required: boolean;
  description?: string;
}

export interface ApiEndpoint {
  name: string;
  category: string;
  method: string;
  description?: string;
  parameters: ApiParameter[];
  path: string;
}

export type ApiCatalog = Record<string, ApiEndpoint[]>;

// Category keys come from plugin folder names (plugins/ai/ -> "ai"), so a new
// folder is a new category with no edit here. Labels are derived from the key,
// with a short list for acronyms that should stay uppercase.
const CATEGORY_WORDS: Record<string, string> = { ai: "AI", api: "API", ui: "UI", id: "ID" };

export function formatCategoryLabel(category: string): string {
  if (!category) return "Other";
  const words = category.split(/[-_\s]+/).filter(Boolean);
  if (words.length === 0) return category;
  return words
    .map((word) => CATEGORY_WORDS[word.toLowerCase()] ?? word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

export interface SkippedPlugin {
  file: string;
  reason: string;
}

export interface ApiCatalogResponse {
  success: boolean;
  totalEndpoints: number;
  categories: ApiCatalog;
  /** Present only when a plugin file could not be used. */
  skipped?: SkippedPlugin[];
}

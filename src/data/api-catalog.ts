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

export interface ApiCatalogResponse {
  success: boolean;
  totalEndpoints: number;
  categories: ApiCatalog;
}

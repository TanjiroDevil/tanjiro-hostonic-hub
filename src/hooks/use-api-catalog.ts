import { useQuery } from "@tanstack/react-query";
import type { ApiCatalogResponse } from "../data/api-catalog";

export async function fetchApiCatalog(signal?: AbortSignal): Promise<ApiCatalogResponse> {
  const response = await fetch("/api/list", { cache: "no-store", signal });
  if (!response.ok) throw new Error(`Unable to load API catalog (HTTP ${response.status}).`);
  const data = await response.json();
  if (!data?.success || !data.categories || typeof data.categories !== "object" ||
      Array.isArray(data.categories) || typeof data.totalEndpoints !== "number" ||
      (data.skipped !== undefined && (!Array.isArray(data.skipped) || data.skipped.some((entry: any) =>
        !entry || typeof entry.file !== "string" || typeof entry.reason !== "string"))) ||
      !Object.entries(data.categories).every(([category, endpoints]) => Array.isArray(endpoints) &&
        endpoints.every((ep) => ep && ep.category === category &&
          ["name", "method", "path", "description"].every((key) => typeof ep[key] === "string") &&
          Array.isArray(ep.parameters) && ep.parameters.every((p) => p &&
            typeof p.name === "string" && typeof p.required === "boolean" && typeof p.description === "string")))) {
    throw new Error("The API catalog returned an invalid response.");
  }
  return data;
}

export function useApiCatalog() {
  return useQuery({
    queryKey: ["api-catalog"],
    queryFn: ({ signal }) => fetchApiCatalog(signal),
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnMount: "always",
  });
}
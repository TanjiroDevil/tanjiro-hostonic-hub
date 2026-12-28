import { ApiCatalogView } from "../components/ApiCatalogView";

export function APIsPage() {
  return (
    <div className="relative">
      {/* Same continuous glow and grid as Home and the landing page, so the
          catalog never shows a seam at the edge of its container. */}
      <div className="page-aurora" aria-hidden="true">
        <span />
        <span />
        <span />
        <span />
        <span />
        <span />
      </div>
      <div className="page-grid" aria-hidden="true" />
      <div className="relative z-10">
        <ApiCatalogView />
      </div>
    </div>
  );
}

export default APIsPage;

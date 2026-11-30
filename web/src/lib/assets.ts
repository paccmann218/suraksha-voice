/** Static asset paths: plain public/ paths, no CDN. */
export const ASSETS = {
  WORLD: "/world/world.glb",
  CHARACTER: "/world/character.glb",
  PORTAL: "/world/portal.glb",
  STONE: "/world/stone.glb",
  LOADING_BACKGROUND: "/world/loading_background.webp",
  LOADING_FOREGROUND: "/world/loading_foreground.webp",
  STONE_IMG: "/world/stone.webp",
  /** Round table for the middle of the gallery. Z-up, ~0.9m, one baked material. */
  TABLE: "/world/arabic_table.glb",
  /** Already Y-up with its base on y=0; front (cabinet doors) faces -Z. */
  BOOKSHELF: "/world/old_bookshelf_low_poly.glb",
  /** Wall sconce. Already Y-up; base sits at y -0.317, so it needs seating. */
  TORCH: "/world/torch.glb",
  /** Incridea's tome art, reused for the architecture book. */
  BOOK_COVER: "/world/bookCoverTexture.jpg",
  BOOK_PAGE: "/world/pageTexture.jpg",
  /** Self-hosted so the world never depends on the gstatic CDN to decode Draco. */
  DRACO: "/draco/",
} as const;

/**
 * Third-party models that ask for attribution (CC BY 4.0). Read from each
 * GLB's own `asset.extras`; shown in the cottage panel and listed in the README.
 */
export const MODEL_CREDITS = [
  { title: "Arabic Table", author: "smaugthedeceiver", url: "https://sketchfab.com/3d-models/arabic-table-51f5f744692242aab2b93305c947dbc6" },
  { title: "Old Bookshelf Low poly", author: "Nollien", url: "https://sketchfab.com/3d-models/old-bookshelf-low-poly-eee6e5c5a94e4b2cad782ce91ed49e18" },
  { title: "Torch", author: "DJMaesen", url: "https://sketchfab.com/3d-models/torch-a3b8085436d14977a69f965859d96575" },
] as const;

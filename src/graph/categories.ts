/** Flat category colors from the style brief. The sheet's film code is FIL. */
const CATEGORY_COLORS: Record<string, string> = {
  ART: "#E63946",
  FIL: "#2A9D8F",
  FILM: "#2A9D8F",
  LIT: "#F4A261",
  MUS: "#3A86FF",
  MUSIC: "#3A86FF",
};

export const NEUTRAL_CATEGORY = "#9A9A9A";

export function primaryCategory(category: string): string {
  return category.split(/[;,]/)[0]?.trim().toUpperCase() ?? "";
}

export function categoryColor(category: string): string {
  return CATEGORY_COLORS[primaryCategory(category)] ?? NEUTRAL_CATEGORY;
}

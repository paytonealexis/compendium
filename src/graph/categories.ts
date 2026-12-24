/** Flat category colors from the style brief. The sheet's film code is FIL. */
const CATEGORY_COLORS: Record<string, string> = {
  ART: "#E63946",
  FIL: "#2A9D8F",
  FILM: "#2A9D8F",
  LIT: "#F4A261",
  MUS: "#3A86FF",
  MUSIC: "#3A86FF",
  ARC: "#8D6E63",
  DES: "#6B7C6A",
  TV: "#7B6D8D",
  FAS: "#A67C52",
  THE: "#8A6A4F",
  DAN: "#5C7A8A",
};

export const NEUTRAL_CATEGORY = "#9A9A9A";

export function primaryCategory(category: string): string {
  return category.split(/[;,]/)[0]?.trim().toUpperCase() ?? "";
}

export function categoryColor(category: string): string {
  return CATEGORY_COLORS[primaryCategory(category)] ?? NEUTRAL_CATEGORY;
}

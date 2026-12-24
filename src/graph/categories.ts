/** Sheet category codes collapse onto the five design families. */
export type CategoryFamily = "art" | "film" | "lit" | "music" | "design";

export const CATEGORY_FAMILIES: CategoryFamily[] = ["art", "film", "lit", "music", "design"];

const FAMILY_BY_CODE: Record<string, CategoryFamily> = {
  ART: "art",
  PHO: "art",
  FIL: "film",
  FILM: "film",
  LIT: "lit",
  MUS: "music",
  MUSIC: "music",
  DES: "design",
  ARC: "design",
  FAS: "design",
  DESIGN: "design",
};

export const CATEGORY_STYLE: Record<CategoryFamily, { primary: string; hover: string; selected: string }> = {
  art: { primary: "#D7142B", hover: "#FFEAF9", selected: "#FFEAF9" },
  film: { primary: "#04A875", hover: "#EBFFCB", selected: "#E2FFCB" },
  lit: { primary: "#FF7700", hover: "#FFF7DB", selected: "#FFF7DB" },
  music: { primary: "#1A2BEB", hover: "#DEF4FF", selected: "#E3F2FF" },
  design: { primary: "#A80492", hover: "#EBEAFF", selected: "#F4EAFF" },
};

export const NEUTRAL_CATEGORY = "#5F544C";
export const NEUTRAL_HOVER = "#FAF7F4";
export const NEUTRAL_SELECTED = "#FCFBFA";

export function primaryCategory(category: string): string {
  return category.split(/[;,]/)[0]?.trim().toUpperCase() ?? "";
}

export function categoryFamily(category: string): CategoryFamily | null {
  return FAMILY_BY_CODE[primaryCategory(category)] ?? null;
}

export function categoryColor(category: string): string {
  const family = categoryFamily(category);
  return family ? CATEGORY_STYLE[family].primary : NEUTRAL_CATEGORY;
}

export function categoryHover(category: string): string {
  const family = categoryFamily(category);
  return family ? CATEGORY_STYLE[family].hover : NEUTRAL_HOVER;
}

export function categorySelectedText(category: string): string {
  const family = categoryFamily(category);
  return family ? CATEGORY_STYLE[family].selected : NEUTRAL_SELECTED;
}

export function categoryLabel(category: string, kind: string): string {
  return categoryFamily(category) ?? kind;
}

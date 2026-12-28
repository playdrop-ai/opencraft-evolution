/** PlayDrop locale tags. Names are in the reader's own language, even before the pack loads. */
const names = {
  en: "English", fr: "Français", de: "Deutsch", es: "Español", "pt-BR": "Português (Brasil)",
  it: "Italiano", nl: "Nederlands", sv: "Svenska", nb: "Norsk bokmål", fi: "Suomi", pl: "Polski",
  tr: "Türkçe", ar: "العربية", th: "ไทย", vi: "Tiếng Việt", id: "Bahasa Indonesia",
  ja: "日本語", ko: "한국어", "zh-Hans": "简体中文", "zh-Hant": "繁體中文",
} as const;
export type Language = keyof typeof names;
export const LANGUAGES = (Object.keys(names) as Language[]).map((id) => ({ id, name: names[id] }));
export const isLanguage = (tag: unknown): tag is Language => typeof tag === "string" && Object.hasOwn(names, tag);

/** Explicit script wins over region. Keep saved tags canonical even on hosts using older browser language codes. */
export function pickLanguage(tag: string | null | undefined): Language {
  const [base, ...parts] = (tag ?? "").trim().toLowerCase().split(/[-_]/);
  if (base === "zh") {
    if (parts.includes("hans")) return "zh-Hans";
    return parts.some((p) => ["hant", "tw", "hk", "mo"].includes(p)) ? "zh-Hant" : "zh-Hans";
  }
  if (base === "pt") return "pt-BR";
  if (base === "no" || base === "nn") return "nb";
  if (base === "in") return "id";
  return isLanguage(base) ? base : "en";
}

const IN_MM: Record<string, number> = { mm: 1, cm: 10, m: 1000, in: 25.4, ft: 304.8 };
const IN_DEG: Record<string, number> = { deg: 1, rad: 180 / Math.PI };
const SIZE = /(?<![\w.])((?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*(mm|cm|m|in|ft|deg|rad)(?!\w)/gi;
/** Words a person chose, which may read like a size. */
const WORDS = new Set(["name", "body", "bodies", "label", "text", "title", "units"]);

/** "1 in + 2 mm" as "25.4 + 2". Anything that is not a sum of sizes is left as it is. */
function plainSize(text: string) {
  const plain = text.replace(SIZE, (_, value: string, unit: string) => {
    const key = unit.toLowerCase();
    return String(Number((Number(value) * (IN_MM[key] ?? IN_DEG[key]!)).toPrecision(15)));
  });
  return plain === text || /[^\w.+\-*/() ]|[\w.)]\s+[\w.(]/.test(plain) ? text : plain;
}

function plain(value: unknown, key = ""): unknown {
  if (typeof value === "string") return WORDS.has(key) ? value : plainSize(value);
  if (Array.isArray(value)) return value.map((item) => plain(item, key));
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, plain(item, name)]));
}

/**
 * A SolidCraft design with its sizes as the script writes them. SolidCraft keeps the unit a person
 * sees in a box ("1 mm"); a script's sizes are bare millimetres and degrees.
 */
export function plainSizes(design: string) {
  const document = JSON.parse(design);
  if ((document.units ?? "mm") !== "mm") return design;
  return JSON.stringify({
    ...document,
    ...(document.params && { params: plain(document.params) }),
    ...(document.features && { features: plain(document.features) }),
  });
}

import type { TransactionItem } from "./types";

function groupIndianDigits(digits: string): string {
  if (digits.length <= 3) return digits;
  const lastThree = digits.slice(-3);
  const rest = digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  return `${rest},${lastThree}`;
}

function groupWesternDigits(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/**
 * Parse a decimal string (e.g. "142750.50") into exact minor units (BigInt)
 * without converting through IEEE-754 floating point.
 */
export function parseDecimalToMinorUnits(value: string): bigint {
  const trimmed = value.trim();
  const isNegative = trimmed.startsWith("-");
  const unsigned =
    isNegative || trimmed.startsWith("+") ? trimmed.slice(1) : trimmed;
  const [wholeRaw = "0", fracRaw = ""] = unsigned.split(".");
  const whole = wholeRaw.replace(/[^0-9]/g, "") || "0";
  const frac = fracRaw.replace(/[^0-9]/g, "").padEnd(2, "0").slice(0, 2);
  const minor = BigInt(whole) * 100n + BigInt(frac);
  return isNegative ? -minor : minor;
}

export function formatMinorUnits(minor: bigint, currency: string): string {
  const isNegative = minor < 0n;
  const abs = isNegative ? -minor : minor;
  const whole = (abs / 100n).toString();
  const frac = (abs % 100n).toString().padStart(2, "0");

  const ccy = (currency || "INR").toUpperCase();
  const grouped =
    ccy === "INR" ? groupIndianDigits(whole) : groupWesternDigits(whole);

  const symbol =
    ccy === "INR"
      ? "₹"
      : ccy === "USD"
      ? "$"
      : ccy === "EUR"
      ? "€"
      : ccy === "GBP"
      ? "£"
      : `${ccy} `;

  return `${isNegative ? "-" : ""}${symbol}${grouped}.${frac}`;
}

export function formatExactAmount(value: string, currency = "INR"): string {
  return formatMinorUnits(parseDecimalToMinorUnits(value), currency);
}

export interface CurrencyTotal {
  currency: string;
  minorUnits: bigint;
  formatted: string;
}

/**
 * Sum transaction amounts grouped by currency using exact BigInt minor units.
 */
export function sumTransactionsByCurrency(
  transactions: TransactionItem[]
): CurrencyTotal[] {
  const totals = new Map<string, bigint>();
  for (const tx of transactions) {
    const ccy = (tx.currency || "INR").toUpperCase();
    const prev = totals.get(ccy) ?? 0n;
    totals.set(ccy, prev + parseDecimalToMinorUnits(tx.amount));
  }

  return Array.from(totals.entries())
    .sort(([a], [b]) => {
      if (a === "INR") return -1;
      if (b === "INR") return 1;
      return a.localeCompare(b);
    })
    .map(([currency, minorUnits]) => ({
      currency,
      minorUnits,
      formatted: formatMinorUnits(minorUnits, currency),
    }));
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

export function formatTimestamp(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatShortDate(isoDate: string | null): string {
  if (!isoDate) return "—";
  // Parse YYYY-MM-DD directly to avoid timezone shift.
  const parts = isoDate.split("-");
  if (parts.length === 3) {
    const [year, month, day] = parts;
    const d = new Date(Number(year), Number(month) - 1, Number(day));
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleDateString(undefined, {
        year: "numeric",
        month: "short",
        day: "2-digit",
      });
    }
  }
  return isoDate;
}

export function shortHash(hash: string, length = 12): string {
  const trimmed = hash.trim();
  if (trimmed.length <= length) return trimmed;
  return `${trimmed.slice(0, length)}…`;
}

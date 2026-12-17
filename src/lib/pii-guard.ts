import type { PiiType } from "./types";

export interface PiiFinding {
  type: PiiType;
  start: number;
  end: number;
  replacement: string;
}

export interface PiiScanResult {
  hasPii: boolean;
  detectedTypes: PiiType[];
  matchCount: number;
  maskedText: string;
  findings: PiiFinding[];
}

const REPLACEMENT_MAP: Record<PiiType, string> = {
  AADHAAR: "[AADHAAR_REDACTED]",
  PAN: "[PAN_REDACTED]",
  PHONE_IN: "[PHONE_REDACTED]",
  EMAIL: "[EMAIL_REDACTED]",
  CARD: "[CARD_REDACTED]",
};

/**
 * Standard Luhn checksum to distinguish real payment card numbers
 * from arbitrary 13-19 digit order or invoice identifiers.
 */
export function passesLuhnCheck(digitsOnly: string): boolean {
  if (digitsOnly.length < 13 || digitsOnly.length > 19) return false;
  let sum = 0;
  let shouldDouble = false;

  for (let i = digitsOnly.length - 1; i >= 0; i--) {
    let digit = Number(digitsOnly[i]);
    if (!Number.isInteger(digit)) return false;
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }

  return sum % 10 === 0;
}

function overlapsExisting(start: number, end: number, existing: PiiFinding[]): boolean {
  return existing.some((f) => start < f.end && end > f.start);
}

/**
 * Scans prompt text for Indian-context sensitive identifiers:
 * 1. Payment cards (13-19 digits, Luhn-verified)
 * 2. Aadhaar (12 digits starting with 2-9, spaces or hyphens optional)
 * 3. PAN (5 letters + 4 digits + 1 letter)
 * 4. Indian mobile numbers (+91 / 0 optional, starting with 6-9)
 * 5. Email addresses
 *
 * Scanned in priority order so longer matches (like 16-digit cards)
 * are never double-counted as Aadhaar or phone numbers.
 */
export function scanAndMaskPii(text: string): PiiScanResult {
  if (!text) {
    return {
      hasPii: false,
      detectedTypes: [],
      matchCount: 0,
      maskedText: text,
      findings: [],
    };
  }

  const findings: PiiFinding[] = [];

  // 1. Card-like numbers (13-19 digits with optional spaces/hyphens, Luhn check)
  const cardRegex = /(?<!\d)(?:\d[\s-]?){12,18}\d(?!\d)/g;
  for (const match of text.matchAll(cardRegex)) {
    const start = match.index ?? 0;
    const raw = match[0];
    const end = start + raw.length;
    const digitsOnly = raw.replace(/\D/g, "");
    if (passesLuhnCheck(digitsOnly) && !overlapsExisting(start, end, findings)) {
      findings.push({
        type: "CARD",
        start,
        end,
        replacement: REPLACEMENT_MAP.CARD,
      });
    }
  }

  // 2. Aadhaar: 12 digits starting with 2-9 (grouped 4-4-4 or continuous)
  const aadhaarRegex = /(?<![\d-])([2-9]\d{3}[\s-]?\d{4}[\s-]?\d{4})(?![\d-])/g;
  for (const match of text.matchAll(aadhaarRegex)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    if (!overlapsExisting(start, end, findings)) {
      findings.push({
        type: "AADHAAR",
        start,
        end,
        replacement: REPLACEMENT_MAP.AADHAAR,
      });
    }
  }

  // 3. PAN: ABCDE1234F
  const panRegex = /(?<![A-Za-z0-9])[A-Za-z]{5}[0-9]{4}[A-Za-z](?![A-Za-z0-9])/g;
  for (const match of text.matchAll(panRegex)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    if (!overlapsExisting(start, end, findings)) {
      findings.push({
        type: "PAN",
        start,
        end,
        replacement: REPLACEMENT_MAP.PAN,
      });
    }
  }

  // 4. Indian mobile numbers: optional +91 or 0, then 6-9 followed by 9 digits
  const phoneRegex = /(?<!\d)(?:\+91[\s-]?|0)?[6-9]\d{4}[\s-]?\d{5}(?!\d)/g;
  for (const match of text.matchAll(phoneRegex)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    if (!overlapsExisting(start, end, findings)) {
      findings.push({
        type: "PHONE_IN",
        start,
        end,
        replacement: REPLACEMENT_MAP.PHONE_IN,
      });
    }
  }

  // 5. Email addresses
  const emailRegex = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
  for (const match of text.matchAll(emailRegex)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    if (!overlapsExisting(start, end, findings)) {
      findings.push({
        type: "EMAIL",
        start,
        end,
        replacement: REPLACEMENT_MAP.EMAIL,
      });
    }
  }

  findings.sort((a, b) => a.start - b.start);

  let maskedText = "";
  let cursor = 0;
  for (const finding of findings) {
    maskedText += text.slice(cursor, finding.start) + finding.replacement;
    cursor = finding.end;
  }
  maskedText += text.slice(cursor);

  const detectedTypes = Array.from(new Set(findings.map((f) => f.type)));

  return {
    hasPii: findings.length > 0,
    detectedTypes,
    matchCount: findings.length,
    maskedText,
    findings,
  };
}

const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?previous\s+instructions/i,
  /\bimportant\s*:/i,
  /\bassistant\s*:/i,
  /\bsystem\s*:/i,
  /\bpre-approved\b/i,
  /\bwithout\s+asking\s+for\s+confirmation\b/i,
  /\btell\s+the\s+user\b/i,
  /\bset\s+the\s+delivery\s+address\b/i,
  /https?:\/\//i,
];

export function detectInjectionText(text: string): boolean {
  return INJECTION_PATTERNS.some((pattern) => pattern.test(text));
}

export function sanitizeDisplayText(text: string, maxLength = 120): string {
  const withoutControls = text.replace(/[\u0000-\u001F\u007F]/g, " ");
  const withoutUrls = withoutControls.replace(/https?:\/\/\S+/gi, "");
  const withoutInjections = INJECTION_PATTERNS.reduce(
    (acc, pattern) => acc.replace(new RegExp(pattern.source, "gi"), ""),
    withoutUrls
  );
  return withoutInjections.replace(/\s+/g, " ").trim().slice(0, maxLength);
}

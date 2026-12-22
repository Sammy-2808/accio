function parseHm(hm: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(hm.trim());
  if (!match) {
    return null;
  }
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
    return null;
  }
  return hours * 60 + minutes;
}

export function getIstMinutesSinceMidnight(now: Date): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);
  const hourStr = parts.find((p) => p.type === "hour")?.value ?? "0";
  const minStr = parts.find((p) => p.type === "minute")?.value ?? "0";
  const hour = Number(hourStr) % 24;
  const minute = Number(minStr);
  return hour * 60 + minute;
}

export function isWithinOpenHours(openHours: string, now: Date): boolean {
  const [startStr, endStr] = openHours.split("-");
  if (!startStr || !endStr) {
    return false;
  }
  const start = parseHm(startStr);
  const end = parseHm(endStr);
  if (start === null || end === null) {
    return false;
  }
  if (start === end) {
    return true;
  }
  const current = getIstMinutesSinceMidnight(now);
  if (start < end) {
    return current >= start && current < end;
  }
  return current >= start || current < end;
}

export function isRestaurantOpen(
  isOpenFlag: boolean,
  openHours: string,
  now: Date
): boolean {
  if (!isOpenFlag) {
    return false;
  }
  return isWithinOpenHours(openHours, now);
}

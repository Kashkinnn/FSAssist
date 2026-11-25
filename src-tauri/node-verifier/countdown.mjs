function parseIsoDate(raw) {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() + 1 !== month ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day, utcMs: dt.getTime() };
}

function isLeapYear(y) {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

export function compute_expiration_date(fsic_date_issued) {
  const parsed = parseIsoDate(fsic_date_issued);
  if (!parsed) return null;
  const nextYear = parsed.year + 1;
  let nextDay = parsed.day;
  if (parsed.month === 2 && parsed.day === 29 && !isLeapYear(nextYear)) {
    nextDay = 28;
  }
  const mm = String(parsed.month).padStart(2, "0");
  const dd = String(nextDay).padStart(2, "0");
  return `${nextYear}-${mm}-${dd}`;
}

export function calculate_countdown_badge(expiration_date, todayStr) {
  const exp = parseIsoDate(expiration_date);
  const today = parseIsoDate(todayStr);
  if (!exp || !today) {
    return {
      days_left: null,
      badge_text: "Pending FSIC",
      bucket: "PendingFsic",
    };
  }
  const days = Math.round((exp.utcMs - today.utcMs) / 86400000);
  if (days < 0) {
    const abs = Math.abs(days);
    return {
      days_left: days,
      badge_text: abs === 1 ? "Overdue by 1 day" : `Overdue by ${abs} days`,
      bucket: "Overdue",
    };
  }
  if (days === 0) {
    return {
      days_left: 0,
      badge_text: "Expires today",
      bucket: "ExpiringSoon30d",
    };
  }
  if (days === 30) {
    return {
      days_left: 30,
      badge_text: "1 month left (30d)",
      bucket: "ExpiringSoon30d",
    };
  }
  if (days >= 14 && days <= 29) {
    const weeks = Math.floor(days / 7);
    const rem = days % 7;
    const badge_text =
      rem === 0
        ? `${weeks} weeks left`
        : rem === 1
          ? `${weeks} weeks, 1 day left`
          : `${weeks} weeks, ${rem} days left`;
    return {
      days_left: days,
      badge_text,
      bucket: "ExpiringSoon30d",
    };
  }
  if (days >= 7 && days <= 13) {
    const rem = days % 7;
    const badge_text =
      rem === 0
        ? "1 week left"
        : rem === 1
          ? "1 week, 1 day left"
          : `1 week, ${rem} days left`;
    return {
      days_left: days,
      badge_text,
      bucket: "ExpiringSoon30d",
    };
  }
  if (days >= 1 && days <= 6) {
    return {
      days_left: days,
      badge_text: days === 1 ? "1 day left" : `${days} days left`,
      bucket: "ExpiringSoon30d",
    };
  }
  const months = Math.floor(days / 30);
  const rem = days % 30;
  return {
    days_left: days,
    badge_text: `${months}m ${rem}d left`,
    bucket: "Valid",
  };
}

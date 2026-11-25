use chrono::{Months, NaiveDate};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum ExpiryBucket {
    PendingFsic,
    Overdue,
    ExpiringSoon30d,
    Valid,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CountdownInfo {
    pub days_left: Option<i64>,
    pub badge_text: String,
    pub bucket: ExpiryBucket,
}

pub fn compute_expiration_date(fsic_date_issued: Option<&str>) -> Option<String> {
    let raw = fsic_date_issued?.trim();
    if raw.is_empty() {
        return None;
    }
    let parsed = NaiveDate::parse_from_str(raw, "%Y-%m-%d").ok()?;
    let next_year = parsed.checked_add_months(Months::new(12))?;
    Some(next_year.format("%Y-%m-%d").to_string())
}

pub fn calculate_countdown_badge(expiration_date: Option<&str>, today: NaiveDate) -> CountdownInfo {
    let Some(raw) = expiration_date.map(str::trim).filter(|s| !s.is_empty()) else {
        return CountdownInfo {
            days_left: None,
            badge_text: "Pending FSIC".to_string(),
            bucket: ExpiryBucket::PendingFsic,
        };
    };

    let Ok(exp_date) = NaiveDate::parse_from_str(raw, "%Y-%m-%d") else {
        return CountdownInfo {
            days_left: None,
            badge_text: "Pending FSIC".to_string(),
            bucket: ExpiryBucket::PendingFsic,
        };
    };

    let days = (exp_date - today).num_days();
    let (badge_text, bucket) = if days < 0 {
        let abs = days.abs();
        let label = if abs == 1 {
            "Overdue by 1 day".to_string()
        } else {
            format!("Overdue by {abs} days")
        };
        (label, ExpiryBucket::Overdue)
    } else if days == 0 {
        ("Expires today".to_string(), ExpiryBucket::ExpiringSoon30d)
    } else if days == 30 {
        ("1 month left (30d)".to_string(), ExpiryBucket::ExpiringSoon30d)
    } else if (14..=29).contains(&days) {
        let weeks = days / 7;
        let rem = days % 7;
        let label = if rem == 0 {
            format!("{weeks} weeks left")
        } else if rem == 1 {
            format!("{weeks} weeks, 1 day left")
        } else {
            format!("{weeks} weeks, {rem} days left")
        };
        (label, ExpiryBucket::ExpiringSoon30d)
    } else if (7..=13).contains(&days) {
        let rem = days % 7;
        let label = if rem == 0 {
            "1 week left".to_string()
        } else if rem == 1 {
            "1 week, 1 day left".to_string()
        } else {
            format!("1 week, {rem} days left")
        };
        (label, ExpiryBucket::ExpiringSoon30d)
    } else if (1..=6).contains(&days) {
        let label = if days == 1 {
            "1 day left".to_string()
        } else {
            format!("{days} days left")
        };
        (label, ExpiryBucket::ExpiringSoon30d)
    } else {
        let months = days / 30;
        let rem = days % 30;
        (format!("{months}m {rem}d left"), ExpiryBucket::Valid)
    };

    CountdownInfo {
        days_left: Some(days),
        badge_text,
        bucket,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::NaiveDate;

    #[test]
    fn test_compute_expiration_date_standard_and_leap_year() {
        assert_eq!(
            compute_expiration_date(Some("2025-12-12")),
            Some("2026-12-12".to_string())
        );
        assert_eq!(
            compute_expiration_date(Some("2024-02-29")),
            Some("2025-02-28".to_string())
        );
        assert_eq!(compute_expiration_date(None), None);
        assert_eq!(compute_expiration_date(Some("   ")), None);
    }

    #[test]
    fn test_calculate_countdown_badge_buckets_and_labels() {
        let today = NaiveDate::from_ymd_opt(2026, 11, 25).unwrap();

        let d30 = calculate_countdown_badge(Some("2026-12-25"), today);
        assert_eq!(d30.days_left, Some(30));
        assert_eq!(d30.badge_text, "1 month left (30d)");
        assert_eq!(d30.bucket, ExpiryBucket::ExpiringSoon30d);

        let d17 = calculate_countdown_badge(Some("2026-12-12"), today);
        assert_eq!(d17.days_left, Some(17));
        assert_eq!(d17.badge_text, "2 weeks, 3 days left");
        assert_eq!(d17.bucket, ExpiryBucket::ExpiringSoon30d);

        let d5 = calculate_countdown_badge(Some("2026-11-30"), today);
        assert_eq!(d5.badge_text, "5 days left");
        assert_eq!(d5.bucket, ExpiryBucket::ExpiringSoon30d);

        let d0 = calculate_countdown_badge(Some("2026-11-25"), today);
        assert_eq!(d0.badge_text, "Expires today");
        assert_eq!(d0.bucket, ExpiryBucket::ExpiringSoon30d);

        let overdue = calculate_countdown_badge(Some("2026-11-21"), today);
        assert_eq!(overdue.days_left, Some(-4));
        assert_eq!(overdue.badge_text, "Overdue by 4 days");
        assert_eq!(overdue.bucket, ExpiryBucket::Overdue);

        let valid = calculate_countdown_badge(Some("2027-04-15"), today);
        assert_eq!(valid.bucket, ExpiryBucket::Valid);

        let pending = calculate_countdown_badge(None, today);
        assert_eq!(pending.bucket, ExpiryBucket::PendingFsic);
        assert_eq!(pending.badge_text, "Pending FSIC");
    }
}

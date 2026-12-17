use chrono::{Datelike, Duration, NaiveDate, TimeZone, Timelike, Utc, Weekday};
use chrono_tz::Tz;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RepeatRule {
    None,
    Daily,
    Weekdays,
    Weekly,
    Monthly,
    MonthEnd,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ScheduleVerdict {
    pub status: String,
    pub status_label: String,
    pub moved_label: Option<String>,
    pub moved_minutes: i64,
    pub lateness_minutes: i64,
}

pub fn days_in_month(year: i32, month: u32) -> u32 {
    let (next_year, next_month) = if month == 12 { (year + 1, 1) } else { (year, month + 1) };
    NaiveDate::from_ymd_opt(next_year, next_month, 1)
        .unwrap()
        .signed_duration_since(NaiveDate::from_ymd_opt(year, month, 1).unwrap())
        .num_days() as u32
}

/// Evaluates moved-time and lateness against the moved (planned_start_utc) timestamp.
pub fn evaluate_moved_and_lateness(
    original_start_utc: Option<i64>,
    planned_start_utc: Option<i64>,
    actual_start_utc: Option<i64>,
    tolerance_minutes: i64,
) -> ScheduleVerdict {
    let Some(planned) = planned_start_utc else {
        return ScheduleVerdict {
            status: "unscheduled".into(),
            status_label: "Unscheduled".into(),
            moved_label: None,
            moved_minutes: 0,
            lateness_minutes: 0,
        };
    };

    let mut moved_minutes = 0i64;
    let mut moved_label = None;
    if let Some(orig) = original_start_utc {
        if orig != planned {
            moved_minutes = (planned - orig) / 60_000;
            if moved_minutes > 0 {
                moved_label = Some(format!("moved {} min later", moved_minutes));
            } else if moved_minutes < 0 {
                moved_label = Some(format!("moved {} min earlier", moved_minutes.abs()));
            }
        }
    }

    let Some(actual) = actual_start_utc else {
        return ScheduleVerdict {
            status: "planned".into(),
            status_label: "Planned".into(),
            moved_label,
            moved_minutes,
            lateness_minutes: 0,
        };
    };

    let lateness_minutes = (actual - planned) / 60_000;
    if lateness_minutes.abs() <= tolerance_minutes {
        ScheduleVerdict {
            status: "on_time".into(),
            status_label: "On time".into(),
            moved_label,
            moved_minutes,
            lateness_minutes,
        }
    } else if lateness_minutes > tolerance_minutes {
        ScheduleVerdict {
            status: "late".into(),
            status_label: format!("{} min late", lateness_minutes),
            moved_label,
            moved_minutes,
            lateness_minutes,
        }
    } else {
        ScheduleVerdict {
            status: "early".into(),
            status_label: format!("{} min early", lateness_minutes.abs()),
            moved_label,
            moved_minutes,
            lateness_minutes,
        }
    }
}

pub fn local_day_bounds_utc(utc_ms: i64, tz: Tz) -> (i64, i64) {
    let dt = Utc.timestamp_millis_opt(utc_ms).unwrap().with_timezone(&tz);
    let date = dt.date_naive();
    let start = tz
        .from_local_datetime(&date.and_hms_opt(0, 0, 0).unwrap())
        .earliest()
        .unwrap()
        .timestamp_millis();
    let next_date = date + Duration::days(1);
    let end = tz
        .from_local_datetime(&next_date.and_hms_opt(0, 0, 0).unwrap())
        .earliest()
        .unwrap()
        .timestamp_millis()
        - 1;
    (start, end)
}

pub fn compute_next_repeat_utc(current_utc_ms: i64, rule: RepeatRule, tz: Tz) -> Option<i64> {
    if rule == RepeatRule::None {
        return None;
    }
    let dt = Utc.timestamp_millis_opt(current_utc_ms).unwrap().with_timezone(&tz);
    let time = dt.time();
    let date = dt.date_naive();

    let next_date = match rule {
        RepeatRule::None => return None,
        RepeatRule::Daily => date + Duration::days(1),
        RepeatRule::Weekdays => match date.weekday() {
            Weekday::Fri => date + Duration::days(3),
            Weekday::Sat => date + Duration::days(2),
            _ => date + Duration::days(1),
        },
        RepeatRule::Weekly => date + Duration::days(7),
        RepeatRule::Monthly | RepeatRule::MonthEnd => {
            let (ny, nm) = if date.month() == 12 {
                (date.year() + 1, 1)
            } else {
                (date.year(), date.month() + 1)
            };
            let max_d = days_in_month(ny, nm);
            let target_d = if rule == RepeatRule::MonthEnd {
                max_d
            } else {
                date.day().min(max_d)
            };
            NaiveDate::from_ymd_opt(ny, nm, target_d).unwrap()
        }
    };

    let naive_dt = next_date.and_hms_opt(time.hour(), time.minute(), time.second()).unwrap();
    Some(tz.from_local_datetime(&naive_dt).earliest().unwrap().timestamp_millis())
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono_tz::Asia::Kolkata;

    #[test]
    fn moved_time_evaluated_fairly() {
        let orig = 1_700_000_000_000i64;
        let moved = orig + 15 * 60_000;
        let actual = moved;
        let v = evaluate_moved_and_lateness(Some(orig), Some(moved), Some(actual), 5);
        assert_eq!(v.status, "on_time");
        assert_eq!(v.status_label, "On time");
        assert_eq!(v.moved_label.as_deref(), Some("moved 15 min later"));
    }

    #[test]
    fn month_end_clamping_across_leap_and_non_leap_years() {
        let jan31_2025 = Kolkata
            .from_local_datetime(&NaiveDate::from_ymd_opt(2025, 1, 31).unwrap().and_hms_opt(9, 0, 0).unwrap())
            .unwrap()
            .timestamp_millis();
        let feb_2025 = compute_next_repeat_utc(jan31_2025, RepeatRule::Monthly, Kolkata).unwrap();
        let feb_dt = Utc.timestamp_millis_opt(feb_2025).unwrap().with_timezone(&Kolkata);
        assert_eq!((feb_dt.year(), feb_dt.month(), feb_dt.day()), (2025, 2, 28));

        let jan31_2024 = Kolkata
            .from_local_datetime(&NaiveDate::from_ymd_opt(2024, 1, 31).unwrap().and_hms_opt(9, 0, 0).unwrap())
            .unwrap()
            .timestamp_millis();
        let feb_2024 = compute_next_repeat_utc(jan31_2024, RepeatRule::Monthly, Kolkata).unwrap();
        let feb_leap_dt = Utc.timestamp_millis_opt(feb_2024).unwrap().with_timezone(&Kolkata);
        assert_eq!((feb_leap_dt.year(), feb_leap_dt.month(), feb_leap_dt.day()), (2024, 2, 29));
    }

    #[test]
    fn midnight_boundary_in_ist() {
        // 2026-03-15 23:45 IST == 2026-03-15 18:15 UTC
        let late_night = Kolkata
            .from_local_datetime(&NaiveDate::from_ymd_opt(2026, 3, 15).unwrap().and_hms_opt(23, 45, 0).unwrap())
            .unwrap()
            .timestamp_millis();
        let (start, end) = local_day_bounds_utc(late_night, Kolkata);
        assert!(late_night >= start && late_night <= end);
        assert_eq!(end - start + 1, 24 * 60 * 60 * 1000);
    }
}

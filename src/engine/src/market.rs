use jiff::{
    Timestamp, ToSpan,
    civil::{Date, Time, Weekday, date, time},
    tz::{Offset, TimeZone},
};

// Same for NSE and BSE. From NSE circular CMTR78111, weekdays only.
const INDIA_HOLIDAYS: [Date; 10] = [
    date(2027, 1, 26),
    date(2027, 3, 10),
    date(2027, 3, 22),
    date(2027, 3, 26),
    date(2027, 4, 14),
    date(2027, 4, 15),
    date(2027, 4, 19),
    date(2027, 5, 17),
    date(2027, 6, 16),
    date(2027, 10, 29),
];

// From the NYSE Group calendar of 22 December 2026. Nasdaq keeps the same days.
const US_HOLIDAYS: [Date; 19] = [
    date(2027, 1, 1),
    date(2027, 1, 18),
    date(2027, 2, 15),
    date(2027, 3, 26),
    date(2027, 5, 31),
    date(2027, 6, 18),
    date(2027, 7, 5),
    date(2027, 9, 6),
    date(2027, 11, 25),
    date(2027, 12, 24),
    date(2028, 1, 17),
    date(2028, 2, 21),
    date(2028, 4, 14),
    date(2028, 5, 29),
    date(2028, 6, 19),
    date(2028, 7, 4),
    date(2028, 9, 4),
    date(2028, 11, 23),
    date(2028, 12, 25),
];

// Days that end at 13:00.
const US_SHORT_DAYS: [Date; 3] = [date(2027, 11, 26), date(2028, 7, 3), date(2028, 11, 24)];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Market {
    India,
    UnitedStates,
    Metals,
    Crypto,
    /// Without fixed hours: foreign markets, commodities, currencies, funds and bonds.
    Published,
}

struct Schedule {
    timezone: TimeZone,
    opens_day_before: bool,
    open: Time,
    close: Time,
    holidays: &'static [Date],
    short_days: &'static [Date],
}

pub(crate) fn india_time() -> TimeZone {
    TimeZone::fixed(Offset::from_seconds(19_800).expect("valid offset"))
}

/// Close of an Indian trading day.
pub(crate) fn india_close(day: Date) -> Option<Timestamp> {
    india_time()
        .to_timestamp(day.to_datetime(time(15, 30, 0, 0)))
        .ok()
}

impl Market {
    fn schedule(self) -> Option<Schedule> {
        match self {
            Self::India => Some(Schedule {
                timezone: india_time(),
                opens_day_before: false,
                open: time(9, 15, 0, 0),
                close: time(15, 30, 0, 0),
                holidays: &INDIA_HOLIDAYS,
                short_days: &[],
            }),
            Self::UnitedStates => Some(Schedule {
                timezone: TimeZone::get("America/New_York").ok()?,
                opens_day_before: false,
                open: time(9, 30, 0, 0),
                close: time(16, 0, 0, 0),
                holidays: &US_HOLIDAYS,
                short_days: &US_SHORT_DAYS,
            }),
            Self::Metals => Some(Schedule {
                timezone: TimeZone::get("America/New_York").ok()?,
                opens_day_before: true,
                open: time(18, 0, 0, 0),
                close: time(17, 0, 0, 0),
                holidays: &[],
                short_days: &[],
            }),
            Self::Crypto | Self::Published => None,
        }
    }

    /// Open and close of the session in progress, or of the last one that ended.
    pub(crate) fn latest_session(self, now: Timestamp) -> (Timestamp, Timestamp) {
        let always = (Timestamp::MIN, Timestamp::MAX);
        let Some(s) = self.schedule() else {
            return always;
        };
        let today = now.to_zoned_datetime(s.timezone.clone()).date();
        (-1..30)
            .filter_map(|back| today.checked_sub(back.days()).ok())
            .filter(|day| {
                !matches!(day.weekday(), Weekday::Saturday | Weekday::Sunday)
                    && !s.holidays.contains(day)
            })
            .filter_map(|day| {
                let opens = if s.opens_day_before {
                    day.yesterday().ok()?
                } else {
                    day
                };
                let at = |d: Date, t: Time| s.timezone.to_timestamp(d.to_datetime(t)).ok();
                let close = if s.short_days.contains(&day) {
                    time(13, 0, 0, 0)
                } else {
                    s.close
                };
                Some((at(opens, s.open)?, at(day, close)?))
            })
            .find(|(open, _)| *open <= now)
            .unwrap_or(always)
    }
}

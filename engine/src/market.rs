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

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Market {
    India,
    Metals,
    Crypto,
}

struct Schedule {
    timezone: TimeZone,
    opens_day_before: bool,
    open: Time,
    close: Time,
    holidays: &'static [Date],
}

pub(crate) fn india_time() -> TimeZone {
    TimeZone::fixed(Offset::from_seconds(19_800).expect("valid offset"))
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
            }),
            Self::Metals => Some(Schedule {
                timezone: TimeZone::get("America/New_York").ok()?,
                opens_day_before: true,
                open: time(18, 0, 0, 0),
                close: time(17, 0, 0, 0),
                holidays: &[],
            }),
            Self::Crypto => None,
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
                Some((at(opens, s.open)?, at(day, s.close)?))
            })
            .find(|(open, _)| *open <= now)
            .unwrap_or(always)
    }
}

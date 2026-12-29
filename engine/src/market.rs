use jiff::{
    Timestamp, ToSpan,
    civil::{Date, Time, Weekday, time},
    tz::{Offset, TimeZone},
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Market {
    India,
}

impl Market {
    pub fn currency(self) -> &'static str {
        match self {
            Self::India => "INR",
        }
    }

    pub fn timezone(self) -> TimeZone {
        match self {
            Self::India => TimeZone::fixed(Offset::from_seconds(19_800).expect("valid offset")),
        }
    }

    fn hours(self) -> (Time, Time) {
        match self {
            Self::India => (time(9, 15, 0, 0), time(15, 30, 0, 0)),
        }
    }

    /// Open and close of the session in progress, or of the last one that ended.
    pub(crate) fn latest_session(
        self,
        now: Timestamp,
        holidays: &[Date],
    ) -> Option<(Timestamp, Timestamp)> {
        let tz = self.timezone();
        let (open, close) = self.hours();
        let today = now.to_zoned_datetime(tz.clone()).date();
        (0..30)
            .filter_map(|back| today.checked_sub(back.days()).ok())
            .filter(|day| {
                !matches!(day.weekday(), Weekday::Saturday | Weekday::Sunday)
                    && !holidays.contains(day)
            })
            .filter_map(|day| {
                let at = |t: Time| tz.to_timestamp(day.to_datetime(t)).ok();
                Some((at(open)?, at(close)?))
            })
            .find(|(open, _)| *open <= now)
    }
}

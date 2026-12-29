use std::time::Duration;

#[derive(Debug, Clone, PartialEq, thiserror::Error)]
pub enum Error {
    #[error("login missing or expired")]
    LoginNeeded,
    #[error("this account has no access to the data")]
    NoPermission,
    #[error("too many requests, retry in {}s", .retry_in.as_secs())]
    RateLimited { retry_in: Duration },
    #[error("the source returned no data for this instrument")]
    NoData,
    #[error("the source does not cover this instrument")]
    NotCovered,
    #[error("could not reach the source")]
    Unreachable,
    #[error("the source failed: {0}")]
    Failed(String),
}

impl From<reqwest::Error> for Error {
    fn from(e: reqwest::Error) -> Self {
        if e.is_decode() {
            Self::Failed("unreadable response".into())
        } else {
            Self::Unreachable
        }
    }
}

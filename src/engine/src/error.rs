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

impl Error {
    pub fn code(&self) -> &'static str {
        match self {
            Self::LoginNeeded => "login_needed",
            Self::NoPermission => "no_permission",
            Self::RateLimited { .. } => "rate_limited",
            Self::NoData => "no_data",
            Self::NotCovered => "not_covered",
            Self::Unreachable => "unreachable",
            Self::Failed(_) => "failed",
        }
    }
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

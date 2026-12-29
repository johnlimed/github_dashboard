use serde::Serialize;

/// An error for the page. The message is written for the person reading it.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Error {
    pub code: &'static str,
    pub message: String,
}

impl Error {
    pub fn signed_out() -> Self {
        Self {
            code: "signed-out",
            message: "Please sign in again.".into(),
        }
    }

    pub fn github(message: impl Into<String>) -> Self {
        Self {
            code: "github",
            message: message.into(),
        }
    }

    pub fn unreachable() -> Self {
        Self::github("Could not reach GitHub.")
    }

    pub fn cancelled() -> Self {
        Self {
            code: "cancelled",
            message: "Sign-in was cancelled.".into(),
        }
    }
}

//! Requests to GitHub's API for the page, with the login added here so the page never holds it.

use serde::Serialize;

use crate::error::Error;

const API: &str = "https://api.github.com";

#[derive(Serialize)]
pub struct Answer {
    status: u16,
    etag: Option<String>,
    limited: bool,
    body: String,
}

/// Only what the dashboard reads: the chosen repos, and the runs and workflows of a repo.
fn is_allowed(path: &str) -> bool {
    let (route, query) = path.split_once('?').unwrap_or((path, ""));
    let safe = |text: &str, extra: &str| text.chars().all(|c| c.is_ascii_alphanumeric() || extra.contains(c));
    if !safe(route, "/-_.") || !safe(query, "=&_") {
        return false;
    }
    match route.split('/').collect::<Vec<_>>()[..] {
        ["", "user", "installations"] => true,
        ["", "user", "installations", id, "repositories"] => id.parse::<u64>().is_ok(),
        ["", "repos", owner, repo, "actions", "runs" | "workflows"] => ![owner, repo].iter().any(|part| matches!(*part, "" | "." | "..")),
        _ => false,
    }
}

pub async fn get(http: &reqwest::Client, token: &str, path: &str, etag: Option<String>) -> Result<Answer, Error> {
    if !is_allowed(path) {
        return Err(Error::github("Runboard does not read that."));
    }
    let mut request = http
        .get(format!("{API}{path}"))
        .bearer_auth(token)
        .header("accept", "application/vnd.github+json")
        .header("x-github-api-version", "2022-11-28");
    if let Some(etag) = etag {
        request = request.header("if-none-match", etag);
    }
    let response = request.send().await.map_err(|_| Error::unreachable())?;
    let header = |name: &str| response.headers().get(name).and_then(|value| value.to_str().ok()).map(String::from);
    let status = response.status().as_u16();
    let limited = status == 429 || (status == 403 && header("x-ratelimit-remaining").as_deref() == Some("0"));
    let etag = header("etag");
    let body = response.text().await.map_err(|_| Error::unreachable())?;
    Ok(Answer {
        status,
        etag,
        limited,
        body,
    })
}

#[cfg(test)]
mod tests {
    use super::is_allowed;

    #[test]
    fn only_the_dashboards_own_requests_are_sent() {
        for path in [
            "/user/installations?per_page=100&page=1",
            "/user/installations/12/repositories?per_page=100&page=2",
            "/repos/sam/reef.web/actions/runs?per_page=50",
            "/repos/sam/reef/actions/workflows?per_page=100",
        ] {
            assert!(is_allowed(path), "{path}");
        }
        for path in [
            "",
            "/user",
            "/repos/sam/reef",
            "/repos/sam/../actions/runs",
            "/repos/sam/reef/actions/secrets",
            "/repos/sam/reef/actions/runs/../../contents",
            "/repos/sam/reef/contents/x?a=/actions/runs",
            "@evil.example/repos/a/b/actions/runs",
            "/repos/sam/re%2e/actions/runs",
        ] {
            assert!(!is_allowed(path), "{path}");
        }
    }
}

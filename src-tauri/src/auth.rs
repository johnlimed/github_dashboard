//! Signing in with GitHub's device flow, and keeping the login fresh.
//! It needs no secret: the client id is public, and the person approves the sign-in on github.com.

use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tokio::sync::Mutex;

use crate::error::Error;
use crate::store::LoginStore;

/// Renew this long before GitHub stops accepting the login.
const RENEW_EARLY_SECS: u64 = 300;

#[derive(Clone, Serialize, Deserialize)]
struct Login {
    access_token: String,
    refresh_token: Option<String>,
    expires_at: Option<u64>,
}

#[derive(Default)]
struct Held {
    loaded: bool,
    login: Option<Login>,
}

#[derive(Clone, Deserialize)]
struct Device {
    device_code: String,
    user_code: String,
    expires_in: u64,
    interval: u64,
}

struct Attempt {
    number: u64,
    device: Device,
}

/// GitHub answers "not yet" and "no" with status 200 and an error code.
#[derive(Deserialize)]
#[serde(untagged)]
enum Reply<T> {
    Refused { error: String },
    Accepted(T),
}

#[derive(Deserialize)]
struct Tokens {
    access_token: String,
    refresh_token: Option<String>,
    expires_in: Option<u64>,
}

pub struct Auth {
    http: reqwest::Client,
    base: String,
    client_id: String,
    store: Box<dyn LoginStore>,
    held: Mutex<Held>,
    attempt: Mutex<Option<Attempt>>,
    attempts: AtomicU64,
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|time| time.as_secs())
        .unwrap_or_default()
}

impl Auth {
    pub fn new(http: reqwest::Client, base: &str, client_id: &str, store: Box<dyn LoginStore>) -> Self {
        Self {
            http,
            base: base.into(),
            client_id: client_id.into(),
            store,
            held: Mutex::default(),
            attempt: Mutex::default(),
            attempts: AtomicU64::new(0),
        }
    }

    pub async fn signed_in(&self) -> bool {
        self.held().await.login.is_some()
    }

    /// A login GitHub accepts now. Requests wait here together, because a refresh token works only once.
    pub async fn token(&self) -> Result<String, Error> {
        let mut held = self.held().await;
        let login = held.login.clone().ok_or_else(Error::signed_out)?;
        if login.expires_at.is_none_or(|at| at > now() + RENEW_EARLY_SECS) {
            return Ok(login.access_token);
        }
        let reply = match &login.refresh_token {
            Some(token) => self.exchange(&[("grant_type", "refresh_token"), ("refresh_token", token)]).await?,
            None => Reply::Refused {
                error: "no_refresh_token".into(),
            },
        };
        match reply {
            Reply::Accepted(tokens) => Ok(self.keep(&mut held, tokens)),
            Reply::Refused { .. } => {
                held.login = None;
                self.store.clear();
                Err(Error::signed_out())
            }
        }
    }

    /// Asks GitHub for the code the person has to enter there.
    pub async fn start(&self) -> Result<String, Error> {
        if self.client_id.is_empty() {
            return Err(Error::github(
                "This copy of Runboard is not connected to a GitHub App yet. The README says how.",
            ));
        }
        let number = self.attempts.fetch_add(1, Ordering::SeqCst) + 1;
        match self.post("/login/device/code", &[]).await? {
            Reply::Accepted::<Device>(device) => {
                let code = device.user_code.clone();
                *self.attempt.lock().await = Some(Attempt { number, device });
                Ok(code)
            }
            Reply::Refused { error } => Err(Error::github(format!("GitHub did not start the sign-in ({error})."))),
        }
    }

    /// Waits until the person has entered the code, or it runs out, or they cancel.
    pub async fn finish(&self) -> Result<(), Error> {
        let Some(Attempt { number, device }) = self.attempt.lock().await.take() else {
            return Err(Error::cancelled());
        };
        let deadline = Instant::now() + Duration::from_secs(device.expires_in);
        let mut wait = Duration::from_secs(device.interval);
        while Instant::now() < deadline {
            tokio::time::sleep(wait).await;
            if self.attempts.load(Ordering::SeqCst) != number {
                return Err(Error::cancelled());
            }
            let grant = [
                ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
                ("device_code", &device.device_code),
            ];
            match self.exchange(&grant).await {
                Ok(Reply::Accepted(tokens)) => {
                    let mut held = self.held().await;
                    if self.attempts.load(Ordering::SeqCst) != number {
                        return Err(Error::cancelled());
                    }
                    self.keep(&mut held, tokens);
                    return Ok(());
                }
                Ok(Reply::Refused { error }) => match error.as_str() {
                    "authorization_pending" => {}
                    "slow_down" => wait += Duration::from_secs(5),
                    "expired_token" => break,
                    "access_denied" => return Err(Error::github("The sign-in was turned down on GitHub.")),
                    _ => return Err(Error::github(format!("GitHub did not accept the sign-in ({error})."))),
                },
                // A dropped connection should not end the sign-in.
                Err(_) => {}
            }
        }
        Err(Error::github("The code ran out. Please try again."))
    }

    pub fn cancel(&self) {
        self.attempts.fetch_add(1, Ordering::SeqCst);
    }

    pub async fn sign_out(&self) {
        self.cancel();
        let mut held = self.held().await;
        held.login = None;
        self.store.clear();
    }

    async fn held(&self) -> tokio::sync::MutexGuard<'_, Held> {
        let mut held = self.held.lock().await;
        if !held.loaded {
            held.loaded = true;
            held.login = self.store.load().and_then(|saved| serde_json::from_str(&saved).ok());
        }
        held
    }

    fn keep(&self, held: &mut Held, tokens: Tokens) -> String {
        let login = Login {
            access_token: tokens.access_token.clone(),
            refresh_token: tokens.refresh_token,
            expires_at: tokens.expires_in.map(|seconds| now() + seconds),
        };
        // Without a password store the login still works until Runboard is closed.
        if let Err(error) = serde_json::to_string(&login)
            .map_err(|error| error.to_string())
            .and_then(|text| self.store.save(&text))
        {
            eprintln!("The login could not be saved: {error}");
        }
        held.login = Some(login);
        tokens.access_token
    }

    async fn exchange(&self, form: &[(&str, &str)]) -> Result<Reply<Tokens>, Error> {
        self.post("/login/oauth/access_token", form).await
    }

    async fn post<T: serde::de::DeserializeOwned>(&self, path: &str, form: &[(&str, &str)]) -> Result<Reply<T>, Error> {
        let mut fields = vec![("client_id", self.client_id.as_str())];
        fields.extend_from_slice(form);
        let request = self
            .http
            .post(format!("{}{path}", self.base))
            .header("accept", "application/json")
            .form(&fields);
        let response = request.send().await.map_err(|_| Error::unreachable())?;
        if response.status().is_server_error() {
            return Err(Error::unreachable());
        }
        response
            .json()
            .await
            .map_err(|_| Error::github("GitHub’s answer could not be read."))
    }
}

#[cfg(test)]
mod tests {
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::{Arc, Mutex as StdMutex};

    use super::*;

    #[derive(Clone, Default)]
    struct MemoryStore(Arc<StdMutex<Option<String>>>);

    impl LoginStore for MemoryStore {
        fn load(&self) -> Option<String> {
            self.0.lock().unwrap().clone()
        }
        fn save(&self, login: &str) -> Result<(), String> {
            *self.0.lock().unwrap() = Some(login.into());
            Ok(())
        }
        fn clear(&self) {
            *self.0.lock().unwrap() = None;
        }
    }

    /// Answers each request with the next reply, then stops listening. Returns its address and what it was sent.
    fn fake_github(replies: &[(u16, &str)]) -> (String, Arc<StdMutex<Vec<String>>>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://{}", listener.local_addr().unwrap());
        let replies: Vec<_> = replies.iter().map(|(status, body)| (*status, body.to_string())).collect();
        let seen = Arc::new(StdMutex::new(Vec::new()));
        let log = seen.clone();
        std::thread::spawn(move || {
            for (status, body) in replies {
                let (mut stream, _) = listener.accept().unwrap();
                let mut request = String::new();
                let mut buffer = [0; 4096];
                loop {
                    let read = stream.read(&mut buffer).unwrap();
                    request.push_str(&String::from_utf8_lossy(&buffer[..read]));
                    let Some((head, sent)) = request.split_once("\r\n\r\n") else {
                        continue;
                    };
                    let length = head
                        .lines()
                        .find_map(|line| line.to_lowercase().strip_prefix("content-length: ")?.parse().ok());
                    if read == 0 || sent.len() >= length.unwrap_or(0) {
                        break;
                    }
                }
                log.lock().unwrap().push(request);
                let head = format!(
                    "HTTP/1.1 {status} X\r\ncontent-type: application/json\r\ncontent-length: {}\r\nconnection: close",
                    body.len()
                );
                stream.write_all(format!("{head}\r\n\r\n{body}").as_bytes()).unwrap();
            }
        });
        (address, seen)
    }

    fn auth(base: &str, store: &MemoryStore) -> Auth {
        Auth::new(
            reqwest::Client::builder().no_proxy().build().unwrap(),
            base,
            "client",
            Box::new(store.clone()),
        )
    }

    fn saved(expires_at: u64) -> MemoryStore {
        let store = MemoryStore::default();
        store
            .save(&format!(
                r#"{{"access_token":"old","refresh_token":"again","expires_at":{expires_at}}}"#
            ))
            .unwrap();
        store
    }

    const DEVICE: &str = r#"{"device_code":"d","user_code":"ABCD-1234","verification_uri":"x","expires_in":60,"interval":0}"#;
    const TOKENS: &str = r#"{"access_token":"new","refresh_token":"next","expires_in":28800}"#;

    #[tokio::test]
    async fn signs_in_once_the_code_is_entered_and_remembers_it() {
        let (base, seen) = fake_github(&[(200, DEVICE), (200, r#"{"error":"authorization_pending"}"#), (200, TOKENS)]);
        let store = MemoryStore::default();
        let auth = auth(&base, &store);
        assert!(!auth.signed_in().await);
        assert_eq!(auth.start().await.unwrap(), "ABCD-1234");
        auth.finish().await.unwrap();
        assert_eq!(auth.token().await.unwrap(), "new");
        assert!(store.load().unwrap().contains("next"));
        assert!(seen.lock().unwrap()[2].contains("device_code=d"));
    }

    #[tokio::test]
    async fn a_turned_down_or_cancelled_sign_in_leaves_nothing_behind() {
        let (base, _) = fake_github(&[(200, DEVICE), (200, r#"{"error":"access_denied"}"#), (200, DEVICE)]);
        let store = MemoryStore::default();
        let auth = auth(&base, &store);
        auth.start().await.unwrap();
        assert_eq!(auth.finish().await.unwrap_err().code, "github");
        auth.start().await.unwrap();
        auth.cancel();
        assert_eq!(auth.finish().await.unwrap_err().code, "cancelled");
        assert!(store.load().is_none());
    }

    #[tokio::test]
    async fn a_login_about_to_run_out_is_renewed_only_once() {
        let (base, seen) = fake_github(&[(200, TOKENS)]);
        let store = saved(now() + 10);
        let auth = auth(&base, &store);
        let (first, second) = tokio::join!(auth.token(), auth.token());
        assert_eq!((first.unwrap(), second.unwrap()), ("new".into(), "new".into()));
        assert_eq!(seen.lock().unwrap().len(), 1);
        assert!(store.load().unwrap().contains("next"));
    }

    #[tokio::test]
    async fn a_refused_renewal_signs_out_but_an_outage_does_not() {
        let (base, _) = fake_github(&[(502, ""), (200, r#"{"error":"bad_refresh_token"}"#)]);
        let store = saved(1);
        let auth = auth(&base, &store);
        assert_eq!(auth.token().await.unwrap_err().code, "github");
        assert!(auth.signed_in().await);
        assert_eq!(auth.token().await.unwrap_err().code, "signed-out");
        assert!(store.load().is_none());
    }

    #[tokio::test]
    async fn signing_out_forgets_the_login() {
        let store = saved(now() + 10_000);
        let auth = auth("http://unused.invalid", &store);
        assert_eq!(auth.token().await.unwrap(), "old");
        auth.sign_out().await;
        assert!(store.load().is_none() && !auth.signed_in().await);
    }
}

/// Where the login is kept between visits.
pub trait LoginStore: Send + Sync {
    fn load(&self) -> Option<String>;
    fn save(&self, login: &str) -> Result<(), String>;
    fn clear(&self);
}

/// The computer's own password store: Keychain, Windows Credential Manager or the Linux Secret Service.
pub struct SystemStore;

impl SystemStore {
    fn entry() -> keyring::Result<keyring::Entry> {
        keyring::Entry::new("Runboard", "github.com")
    }
}

impl LoginStore for SystemStore {
    fn load(&self) -> Option<String> {
        Self::entry().and_then(|entry| entry.get_password()).ok()
    }

    fn save(&self, login: &str) -> Result<(), String> {
        Self::entry()
            .and_then(|entry| entry.set_password(login))
            .map_err(|error| error.to_string())
    }

    fn clear(&self) {
        // Fails when there is nothing to delete, which is what was wanted.
        let _ = Self::entry().and_then(|entry| entry.delete_credential());
    }
}

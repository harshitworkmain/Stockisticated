use keyring::Entry;
use secrecy::{ExposeSecret, SecretString};

const SERVICE: &str = "io.github.harshitworkmain.stockisticated";

fn entry(name: &str) -> Result<Entry, String> {
    Entry::new(SERVICE, name).map_err(|e| e.to_string())
}

pub fn read(name: &str) -> Option<SecretString> {
    entry(name).ok()?.get_password().ok().map(Into::into)
}

pub fn write(name: &str, value: &SecretString) -> Result<(), String> {
    entry(name)?
        .set_password(value.expose_secret())
        .map_err(|e| format!("Couldn't save to the system keyring: {e}"))
}

pub fn remove(name: &str) -> Result<(), String> {
    match entry(name)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

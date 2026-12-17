use aes_gcm::{
    aead::{Aead, KeyInit},
    Aes256Gcm, Nonce,
};
use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use pbkdf2::pbkdf2_hmac;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::Sha256;
use thiserror::Error;

const ITERATIONS: u32 = 150_000;

#[derive(Debug, Error)]
pub enum CryptoError {
    #[error("Passphrase must be at least 4 characters")]
    WeakPassphrase,
    #[error("Decryption failed: wrong passphrase or corrupted backup")]
    DecryptFailed,
    #[error("Invalid backup envelope")]
    InvalidEnvelope,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EncryptedEnvelope {
    pub format: String,
    pub alg: String,
    pub kdf: String,
    pub iterations: u32,
    #[serde(rename = "saltB64")]
    pub salt_b64: String,
    #[serde(rename = "ivB64")]
    pub iv_b64: String,
    #[serde(rename = "ciphertextB64")]
    pub ciphertext_b64: String,
}

fn derive_key(passphrase: &str, salt: &[u8], iterations: u32) -> [u8; 32] {
    let mut key = [0u8; 32];
    pbkdf2_hmac::<Sha256>(passphrase.as_bytes(), salt, iterations, &mut key);
    key
}

pub fn encrypt_backup(plaintext: &str, passphrase: &str) -> Result<EncryptedEnvelope, CryptoError> {
    if passphrase.len() < 4 {
        return Err(CryptoError::WeakPassphrase);
    }
    let mut salt = [0u8; 16];
    let mut iv = [0u8; 12];
    rand::thread_rng().fill_bytes(&mut salt);
    rand::thread_rng().fill_bytes(&mut iv);

    let key = derive_key(passphrase, &salt, ITERATIONS);
    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|_| CryptoError::InvalidEnvelope)?;
    let ciphertext = cipher
        .encrypt(Nonce::from_slice(&iv), plaintext.as_bytes())
        .map_err(|_| CryptoError::InvalidEnvelope)?;

    Ok(EncryptedEnvelope {
        format: "thadam-encrypted-v1".into(),
        alg: "AES-256-GCM".into(),
        kdf: "PBKDF2-SHA256".into(),
        iterations: ITERATIONS,
        salt_b64: B64.encode(salt),
        iv_b64: B64.encode(iv),
        ciphertext_b64: B64.encode(ciphertext),
    })
}

pub fn decrypt_backup(envelope: &EncryptedEnvelope, passphrase: &str) -> Result<String, CryptoError> {
    if envelope.format != "thadam-encrypted-v1" || envelope.alg != "AES-256-GCM" {
        return Err(CryptoError::InvalidEnvelope);
    }
    let salt = B64.decode(&envelope.salt_b64).map_err(|_| CryptoError::InvalidEnvelope)?;
    let iv = B64.decode(&envelope.iv_b64).map_err(|_| CryptoError::InvalidEnvelope)?;
    let ct = B64.decode(&envelope.ciphertext_b64).map_err(|_| CryptoError::InvalidEnvelope)?;

    let key = derive_key(passphrase, &salt, envelope.iterations.max(10_000));
    let cipher = Aes256Gcm::new_from_slice(&key).map_err(|_| CryptoError::InvalidEnvelope)?;
    let plain = cipher
        .decrypt(Nonce::from_slice(&iv), ct.as_ref())
        .map_err(|_| CryptoError::DecryptFailed)?;

    String::from_utf8(plain).map_err(|_| CryptoError::DecryptFailed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trip_encrypt_decrypt() {
        let payload = r#"{"profile":"Personal","balancePaise":125050}"#;
        let env = encrypt_backup(payload, "family-secret-99").unwrap();
        let recovered = decrypt_backup(&env, "family-secret-99").unwrap();
        assert_eq!(recovered, payload);
        assert!(decrypt_backup(&env, "wrong-pass").is_err());
    }
}

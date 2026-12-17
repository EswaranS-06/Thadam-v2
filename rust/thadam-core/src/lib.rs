pub mod crypto;
pub mod money;
pub mod sync;
pub mod time;

#[cfg(feature = "wasm")]
use wasm_bindgen::prelude::*;

#[cfg(feature = "wasm")]
#[wasm_bindgen]
pub fn wasm_parse_inr_to_paise(input: &str) -> Result<i64, JsValue> {
    money::parse_inr_to_paise(input).map_err(|e| JsValue::from_str(&e.to_string()))
}

#[cfg(feature = "wasm")]
#[wasm_bindgen]
pub fn wasm_format_paise_inr(paise: i64) -> String {
    money::format_paise_inr(paise, false)
}

#[cfg(feature = "wasm")]
#[wasm_bindgen]
pub fn wasm_evaluate_moved_lateness(
    original_start_utc: Option<i64>,
    planned_start_utc: Option<i64>,
    actual_start_utc: Option<i64>,
) -> String {
    let verdict = time::evaluate_moved_and_lateness(original_start_utc, planned_start_utc, actual_start_utc, 5);
    serde_json::to_string(&verdict).unwrap_or_else(|_| "{}".to_string())
}

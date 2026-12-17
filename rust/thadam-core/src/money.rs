use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum MoneyError {
    #[error("Invalid INR amount: {0}")]
    InvalidAmount(String),
    #[error("Amount overflow")]
    Overflow,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TransactionType {
    Expense,
    Income,
    Transfer,
    Adjustment,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LedgerEntry {
    pub id: String,
    pub tx_type: TransactionType,
    pub amount_paise: i64,
    pub account_id: String,
    pub to_account_id: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct IncomeExpenseSummary {
    pub income_paise: i64,
    pub expense_paise: i64,
    pub net_paise: i64,
    pub transfer_volume_paise: i64,
    pub adjustment_net_paise: i64,
}

/// Parses an INR string (e.g., "1,250.50", "₹99.99", "-40.5") into exact integer paise.
/// Never uses floating point arithmetic.
pub fn parse_inr_to_paise(input: &str) -> Result<i64, MoneyError> {
    let cleaned: String = input
        .chars()
        .filter(|c| !matches!(c, '₹' | ',' | ' ' | '\t' | '\n'))
        .collect();
    if cleaned.is_empty() {
        return Ok(0);
    }

    let (sign, unsigned) = if let Some(rest) = cleaned.strip_prefix('-') {
        (-1i64, rest)
    } else if let Some(rest) = cleaned.strip_prefix('+') {
        (1i64, rest)
    } else {
        (1i64, cleaned.as_str())
    };

    let parts: Vec<&str> = unsigned.split('.').collect();
    if parts.len() > 2 {
        return Err(MoneyError::InvalidAmount(input.to_string()));
    }

    let whole_str = if parts[0].is_empty() { "0" } else { parts[0] };
    if !whole_str.chars().all(|c| c.is_ascii_digit()) {
        return Err(MoneyError::InvalidAmount(input.to_string()));
    }
    let whole: i64 = whole_str
        .parse()
        .map_err(|_| MoneyError::InvalidAmount(input.to_string()))?;

    let frac_str = parts.get(1).copied().unwrap_or("");
    if !frac_str.chars().all(|c| c.is_ascii_digit()) {
        return Err(MoneyError::InvalidAmount(input.to_string()));
    }
    let mut padded = frac_str.chars().take(2).collect::<String>();
    while padded.len() < 2 {
        padded.push('0');
    }
    let paise: i64 = padded
        .parse()
        .map_err(|_| MoneyError::InvalidAmount(input.to_string()))?;

    let total = whole
        .checked_mul(100)
        .and_then(|w| w.checked_add(paise))
        .ok_or(MoneyError::Overflow)?;

    Ok(if total == 0 { 0 } else { sign * total })
}

/// Formats integer paise in Indian numbering system (e.g. 12540050 -> "₹1,25,400.50").
pub fn format_paise_inr(paise: i64, show_plus: bool) -> String {
    let sign = if paise < 0 {
        "-"
    } else if show_plus && paise > 0 {
        "+"
    } else {
        ""
    };
    let abs = paise.unsigned_abs();
    let rupees = abs / 100;
    let rem_paise = abs % 100;
    let grouped = format_indian_digits(rupees);
    format!("{sign}₹{grouped}.{rem_paise:02}")
}

fn format_indian_digits(n: u64) -> String {
    let s = n.to_string();
    if s.len() <= 3 {
        return s;
    }
    let split_at = s.len() - 3;
    let (prefix, last_three) = s.split_at(split_at);
    let mut chunks = Vec::new();
    let bytes = prefix.as_bytes();
    let mut i = bytes.len();
    while i > 0 {
        let start = i.saturating_sub(2);
        chunks.push(&prefix[start..i]);
        i = start;
    }
    chunks.reverse();
    format!("{},{}", chunks.join(","), last_three)
}

pub fn compute_account_balance_paise(
    opening_paise: i64,
    entries: &[LedgerEntry],
    account_id: &str,
) -> i64 {
    let mut bal = opening_paise;
    for e in entries {
        match e.tx_type {
            TransactionType::Income if e.account_id == account_id => {
                bal += e.amount_paise;
            }
            TransactionType::Expense if e.account_id == account_id => {
                bal -= e.amount_paise;
            }
            TransactionType::Transfer => {
                if e.account_id == account_id {
                    bal -= e.amount_paise;
                }
                if e.to_account_id.as_deref() == Some(account_id) {
                    bal += e.amount_paise;
                }
            }
            TransactionType::Adjustment if e.account_id == account_id => {
                bal += e.amount_paise;
            }
            _ => {}
        }
    }
    bal
}

/// Transfers and balance adjustments NEVER count as income or expense.
pub fn summarize_income_expense(entries: &[LedgerEntry]) -> IncomeExpenseSummary {
    let mut income_paise = 0i64;
    let mut expense_paise = 0i64;
    let mut transfer_volume_paise = 0i64;
    let mut adjustment_net_paise = 0i64;

    for e in entries {
        match e.tx_type {
            TransactionType::Income => income_paise += e.amount_paise,
            TransactionType::Expense => expense_paise += e.amount_paise,
            TransactionType::Transfer => transfer_volume_paise += e.amount_paise.abs(),
            TransactionType::Adjustment => adjustment_net_paise += e.amount_paise,
        }
    }

    IncomeExpenseSummary {
        income_paise,
        expense_paise,
        net_paise: income_paise - expense_paise,
        transfer_volume_paise,
        adjustment_net_paise,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_inr_without_float_drift() {
        assert_eq!(parse_inr_to_paise("19.99").unwrap(), 1999);
        assert_eq!(parse_inr_to_paise("₹1,25,400.50").unwrap(), 12_540_050);
        assert_eq!(parse_inr_to_paise("-40.5").unwrap(), -4050);
        assert_eq!(parse_inr_to_paise("500").unwrap(), 50_000);
    }

    #[test]
    fn formats_indian_numbering() {
        assert_eq!(format_paise_inr(12_540_050, false), "₹1,25,400.50");
        assert_eq!(format_paise_inr(-45000, false), "-₹450.00");
        assert_eq!(format_paise_inr(0, true), "₹0.00");
    }

    #[test]
    fn transfers_and_adjustments_excluded_from_income_expense() {
        let entries = vec![
            LedgerEntry {
                id: "1".into(),
                tx_type: TransactionType::Income,
                amount_paise: 500_000,
                account_id: "bank".into(),
                to_account_id: None,
            },
            LedgerEntry {
                id: "2".into(),
                tx_type: TransactionType::Expense,
                amount_paise: 120_000,
                account_id: "upi".into(),
                to_account_id: None,
            },
            LedgerEntry {
                id: "3".into(),
                tx_type: TransactionType::Transfer,
                amount_paise: 200_000,
                account_id: "bank".into(),
                to_account_id: Some("upi".into()),
            },
            LedgerEntry {
                id: "4".into(),
                tx_type: TransactionType::Adjustment,
                amount_paise: 15_000,
                account_id: "cash".into(),
                to_account_id: None,
            },
        ];
        let summary = summarize_income_expense(&entries);
        assert_eq!(summary.income_paise, 500_000);
        assert_eq!(summary.expense_paise, 120_000);
        assert_eq!(summary.net_paise, 380_000);
        assert_eq!(compute_account_balance_paise(0, &entries, "bank"), 300_000);
        assert_eq!(compute_account_balance_paise(0, &entries, "upi"), 80_000);
        assert_eq!(compute_account_balance_paise(0, &entries, "cash"), 15_000);
    }
}

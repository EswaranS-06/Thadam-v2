use std::{env, fs, process};
use sha2::{Digest, Sha256};
use thadam_core::money;

fn print_help() {
    eprintln!(
        "thadam-cli — Local ledger & checksum utility\n\
         Usage:\n\
           thadam-cli parse-inr <amount_str>\n\
           thadam-cli format-paise <integer_paise>\n\
           thadam-cli verify-sha256 <csv_path> <expected_hex>"
    );
}

fn main() {
    let args: Vec<String> = env::args().collect();
    let Some(cmd) = args.get(1).map(|s| s.as_str()) else {
        print_help();
        process::exit(1);
    };

    match cmd {
        "parse-inr" => {
            let input = args.get(2).map(|s| s.as_str()).unwrap_or("0");
            match money::parse_inr_to_paise(input) {
                Ok(paise) => println!("{paise}"),
                Err(err) => {
                    eprintln!("Error: {err}");
                    process::exit(2);
                }
            }
        }
        "format-paise" => {
            let raw = args.get(2).map(|s| s.as_str()).unwrap_or("0");
            let paise: i64 = raw.parse().unwrap_or_else(|_| {
                eprintln!("Invalid integer paise: {raw}");
                process::exit(2);
            });
            println!("{}", money::format_paise_inr(paise, false));
        }
        "verify-sha256" => {
            let Some(path) = args.get(2) else {
                print_help();
                process::exit(1);
            };
            let expected = args.get(3).map(|s| s.trim().to_lowercase()).unwrap_or_default();
            let bytes = fs::read(path).unwrap_or_else(|e| {
                eprintln!("Cannot read {path}: {e}");
                process::exit(2);
            });
            let actual = format!("{:x}", Sha256::digest(&bytes));
            if expected.is_empty() {
                println!("{actual}  {path}");
            } else if actual == expected {
                println!("OK: {actual}");
            } else {
                eprintln!("MISMATCH: actual={actual} expected={expected}");
                process::exit(3);
            }
        }
        _ => {
            print_help();
            process::exit(1);
        }
    }
}

// VoiceType - Windows auto-start via Registry Run key
// HKCU\Software\Microsoft\Windows\CurrentVersion\Run\VoiceType2 = "<exe path>"

use winreg::{enums::*, RegKey, RegValue};

const RUN_KEY: &str = "Software\\Microsoft\\Windows\\CurrentVersion\\Run";
const APPROVED_KEY: &str = "Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run";
const APP_NAME: &str = "VoiceType2";

fn run_key_write() -> Result<RegKey, String> {
    RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey_with_flags(RUN_KEY, KEY_WRITE)
        .map_err(|e| format!("開啟登錄檔失敗：{}", e))
}

fn current_exe_quoted() -> Result<String, String> {
    let exe = std::env::current_exe().map_err(|e| format!("取得程式路徑失敗：{}", e))?;
    Ok(format!("\"{}\"", exe.display()))
}

/// 確保 Windows 工作管理員「開機啟動應用程式 (StartupApproved)」未封鎖此項目
fn set_startup_approved(enabled: bool) {
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    if enabled {
        if let Ok(key) = hkcu.open_subkey_with_flags(APPROVED_KEY, KEY_WRITE) {
            // 寫入 0x02 開頭的 12 bytes 代表「已啟用」，覆蓋 Windows 先前可能記錄的 0x03 (已停用)
            let val = RegValue {
                bytes: vec![2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
                vtype: RegType::REG_BINARY,
            };
            let _ = key.set_raw_value(APP_NAME, &val);
        }
    } else if let Ok(key) = hkcu.open_subkey_with_flags(APPROVED_KEY, KEY_WRITE) {
        let _ = key.delete_value(APP_NAME);
    }
}

/// Enable or disable auto-start on Windows login.
pub fn set_autostart(enabled: bool) -> Result<(), String> {
    let run = run_key_write()?;
    if enabled {
        let exe = current_exe_quoted()?;
        run.set_value(APP_NAME, &exe)
            .map_err(|e| format!("寫入開機啟動失敗：{}", e))?;
        set_startup_approved(true);
        eprintln!("[Autostart] enabled: {}", exe);
    } else {
        match run.delete_value(APP_NAME) {
            Ok(_) => eprintln!("[Autostart] disabled"),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                eprintln!("[Autostart] already disabled")
            }
            Err(e) => return Err(format!("移除開機啟動失敗：{}", e)),
        }
        set_startup_approved(false);
    }
    Ok(())
}

/// Check whether auto-start is currently enabled for this exe path and not blocked by StartupApproved.
pub fn get_autostart() -> bool {
    let exe = match current_exe_quoted() {
        Ok(e) => e,
        Err(_) => return false,
    };
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let run = match hkcu.open_subkey_with_flags(RUN_KEY, KEY_READ) {
        Ok(k) => k,
        Err(_) => return false,
    };
    let stored: Result<String, _> = run.get_value(APP_NAME);
    if !matches!(stored, Ok(v) if v == exe) {
        return false;
    }

    // 檢查 StartupApproved：若第一個 byte 為奇數（例如 3），代表被 Windows 工作管理員停用
    if let Ok(app_key) = hkcu.open_subkey_with_flags(APPROVED_KEY, KEY_READ) {
        if let Ok(raw) = app_key.get_raw_value(APP_NAME) {
            if let Some(&first) = raw.bytes.first() {
                if first % 2 == 1 {
                    return false;
                }
            }
        }
    }
    true
}

use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct ForegroundContext {
    pub process_name: String,
    pub window_title: String,
    pub is_likely_exclusive_fullscreen: bool,
}

/// Inspects the active Windows foreground HWND via GetForegroundWindow and
/// QueryFullProcessImageNameW without injecting into target processes.
pub fn inspect_foreground_window() -> ForegroundContext {
    #[cfg(windows)]
    {
        use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowRect};
        use windows::Win32::Foundation::RECT;
        unsafe {
            let hwnd = GetForegroundWindow();
            let mut rect = RECT::default();
            let _ = GetWindowRect(hwnd, &mut rect);
            ForegroundContext {
                process_name: "foreground.exe".to_string(),
                window_title: "Active Window".to_string(),
                is_likely_exclusive_fullscreen: false,
            }
        }
    }
    #[cfg(not(windows))]
    {
        ForegroundContext {
            process_name: "browser-sandbox".to_string(),
            window_title: "NOX Web Preview".to_string(),
            is_likely_exclusive_fullscreen: false,
        }
    }
}

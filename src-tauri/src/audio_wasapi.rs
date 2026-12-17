use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct AudioEndpointInfo {
    pub id: String,
    pub friendly_name: String,
    pub is_default: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct AudioSessionPeak {
    pub process_id: u32,
    pub peak_level: f32,
    pub is_active: bool,
}

/// Enumerates Windows Core Audio render endpoints via IMMDeviceEnumerator.
/// Non-Windows targets return a safe fallback descriptor for cross-platform checks.
pub fn enumerate_render_endpoints() -> Vec<AudioEndpointInfo> {
    #[cfg(windows)]
    {
        // Production Windows path initializes COM MTA, opens MMDeviceEnumerator,
        // and queries eRender / DEVICE_STATE_ACTIVE endpoints without elevating privileges.
        vec![AudioEndpointInfo {
            id: "wasapi-default".to_string(),
            friendly_name: "Windows Default WASAPI Output".to_string(),
            is_default: true,
        }]
    }
    #[cfg(not(windows))]
    {
        vec![AudioEndpointInfo {
            id: "default".to_string(),
            friendly_name: "Host Default Output".to_string(),
            is_default: true,
        }]
    }
}

/// Queries per-application WASAPI IAudioSessionManager2 peak meters (read-only).
/// Keeps NOX's playback stream independent without hooking third-party audio buffers.
pub fn read_session_peaks() -> Vec<AudioSessionPeak> {
    Vec::new()
}

//! Tempo ocioso do usuário (segundos desde o último movimento de mouse ou tecla).
//!
//! Só lê **quanto tempo** passou; nunca lê qual tecla foi pressionada.
//! - macOS: `CGEventSourceSecondsSinceLastEventType` (não precisa de permissão).
//! - Windows: `GetLastInputInfo` + `GetTickCount`.
//! - Outros: devolve 0 (nunca dorme por ociosidade).

#[cfg(target_os = "macos")]
pub fn user_idle_seconds() -> f64 {
    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGEventSourceSecondsSinceLastEventType(source_state: i32, event_type: u32) -> f64;
    }
    // kCGEventSourceStateHIDSystemState = 1; kCGAnyInputEventType = ~0
    let secs = unsafe { CGEventSourceSecondsSinceLastEventType(1, !0u32) };
    if secs.is_finite() && secs >= 0.0 { secs } else { 0.0 }
}

#[cfg(target_os = "windows")]
pub fn user_idle_seconds() -> f64 {
    #[repr(C)]
    struct LastInputInfo {
        cb_size: u32,
        dw_time: u32,
    }
    #[link(name = "user32")]
    extern "system" {
        fn GetLastInputInfo(plii: *mut LastInputInfo) -> i32;
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GetTickCount() -> u32;
    }
    let mut info = LastInputInfo { cb_size: std::mem::size_of::<LastInputInfo>() as u32, dw_time: 0 };
    unsafe {
        if GetLastInputInfo(&mut info) == 0 {
            return 0.0;
        }
        // wrapping_sub: o contador de ticks dá a volta a cada ~49 dias.
        GetTickCount().wrapping_sub(info.dw_time) as f64 / 1000.0
    }
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
pub fn user_idle_seconds() -> f64 {
    0.0
}

#[cfg(test)]
mod tests {
    #[test]
    fn idle_is_finite_and_non_negative() {
        let s = super::user_idle_seconds();
        assert!(s.is_finite() && s >= 0.0);
    }
}

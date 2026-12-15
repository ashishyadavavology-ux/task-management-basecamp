from __future__ import annotations

import wave
from pathlib import Path
import numpy as np

from app.providers.base import ProviderCapability

MUSIC_PRESETS: dict[str, dict] = {
    "devotional_epic_tanpura": {
        "label": "Sacred Tanpura & Warm Drone",
        "freqs": [130.81, 196.0, 261.63, 392.0],
        "pulse_hz": 0.18,
    },
    "sacred_flute_pad": {
        "label": "Serene Dawn Pad",
        "freqs": [146.83, 220.0, 293.66, 440.0],
        "pulse_hz": 0.14,
    },
    "dark_suspense_drone": {
        "label": "Dark Suspense Sub-Drone",
        "freqs": [65.41, 98.0, 103.83, 196.0],
        "pulse_hz": 0.35,
    },
    "historical_orchestral_strings": {
        "label": "Cinematic Warm Strings Bed",
        "freqs": [110.0, 164.81, 220.0, 329.63],
        "pulse_hz": 0.22,
    },
    "playful_storybook_marimba": {
        "label": "Gentle Storybook Chime",
        "freqs": [261.63, 329.63, 392.0, 523.25],
        "pulse_hz": 0.85,
    },
    "uplifting_piano_swell": {
        "label": "Inspiring Harmonic Swell",
        "freqs": [174.61, 220.0, 261.63, 349.23],
        "pulse_hz": 0.3,
    },
    "ambient_cinematic": {
        "label": "Ambient Cinematic Pad",
        "freqs": [130.81, 196.0, 246.94, 329.63],
        "pulse_hz": 0.2,
    },
}


def synthesize_ambient_bgm(
    preset_id: str,
    duration_sec: float,
    output_path: Path,
    sample_rate: int = 22050,
) -> Path:
    """
    Generate a clean, non-intrusive harmonic ambient underscore WAV bed locally
    so users have royalty-free background music immediately without external APIs.
    """
    preset = MUSIC_PRESETS.get(preset_id, MUSIC_PRESETS["ambient_cinematic"])
    dur = max(3.0, min(600.0, float(duration_sec)))
    n_samples = int(dur * sample_rate)
    t = np.linspace(0.0, dur, n_samples, endpoint=False)

    signal = np.zeros(n_samples, dtype=np.float32)
    freqs = preset["freqs"]
    for idx, f in enumerate(freqs):
        weight = 0.35 / (idx + 1)
        detune = 1.0 + (idx * 0.0012)
        signal += weight * np.sin(2.0 * np.pi * f * detune * t).astype(np.float32)

    # Gentle LFO breathing envelope
    lfo = 0.65 + 0.35 * np.sin(2.0 * np.pi * preset["pulse_hz"] * t).astype(np.float32)
    signal = signal * lfo

    # Smooth fade in & fade out (1.5s)
    fade_samples = min(int(1.5 * sample_rate), n_samples // 4)
    if fade_samples > 0:
        fade_in = np.linspace(0.0, 1.0, fade_samples, dtype=np.float32)
        fade_out = np.linspace(1.0, 0.0, fade_samples, dtype=np.float32)
        signal[:fade_samples] *= fade_in
        signal[-fade_samples:] *= fade_out

    peak = float(np.max(np.abs(signal))) or 1.0
    pcm = np.int16((signal / peak) * 0.45 * 32767)

    output_path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(output_path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(pcm.tobytes())
    return output_path


def list_music_presets() -> list[dict[str, str]]:
    return [{"id": k, "label": v["label"]} for k, v in MUSIC_PRESETS.items()]


async def check_music_providers() -> list[ProviderCapability]:
    return [
        ProviderCapability(
            id="local_synth",
            name="Local Ambient Underscore Synth + Upload",
            category="music",
            kind="local",
            configured=True,
            available=True,
            detail="Generates royalty-free harmonic beds locally or uses uploaded MP3/WAV music",
        )
    ]

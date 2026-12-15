from __future__ import annotations

import asyncio
import shutil
import subprocess
import sys
import wave
from pathlib import Path

import httpx

from app.core.config import settings
from app.providers.base import ProviderCapability


class TtsError(RuntimeError):
    def __init__(self, message: str, unconfigured: bool = False):
        super().__init__(message)
        self.unconfigured = unconfigured


def _find_piper_binary() -> str | None:
    if settings.piper_bin and Path(settings.piper_bin).exists():
        return settings.piper_bin
    return shutil.which(settings.piper_bin or "piper")


def _find_piper_models() -> list[Path]:
    model_dir = Path(settings.piper_model_dir)
    if not model_dir.exists():
        return []
    return sorted(model_dir.glob("*.onnx"))


def _has_windows_sapi() -> bool:
    return sys.platform.startswith("win")


def _list_windows_sapi_voices() -> list[dict[str, str]]:
    if not _has_windows_sapi():
        return []
    ps_script = (
        "Add-Type -AssemblyName System.Speech; "
        "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer; "
        "$s.GetInstalledVoices() | ForEach-Object { "
        "$v = $_.VoiceInfo; Write-Output ($v.Name + '|' + $v.Culture.Name) }"
    )
    try:
        res = subprocess.run(
            ["powershell", "-NoProfile", "-Command", ps_script],
            capture_output=True,
            text=True,
            timeout=10,
        )
        voices = []
        for line in res.stdout.splitlines():
            if "|" in line:
                name, culture = line.split("|", 1)
                voices.append({"id": name.strip(), "label": f"{name.strip()} ({culture.strip()})", "culture": culture.strip()})
        return voices
    except Exception:
        return []


def list_available_voices() -> list[dict[str, str]]:
    voices: list[dict[str, str]] = []
    for m in _find_piper_models():
        voices.append({"id": f"piper:{m.stem}", "label": f"Piper: {m.stem}", "provider": "piper"})
    for v in _list_windows_sapi_voices():
        voices.append({"id": f"sapi:{v['id']}", "label": f"Windows TTS: {v['label']}", "provider": "windows_sapi"})
    if not voices:
        voices.append({"id": "default", "label": "System Default Voice", "provider": "auto"})
    return voices


async def synthesize_speech(
    *,
    text: str,
    language: str,
    output_path: Path,
    provider: str | None = None,
    voice: str | None = None,
    speed: float = 1.0,
) -> tuple[Path, str, float | None]:
    if not text.strip():
        raise TtsError("Narration text is empty.")

    chosen = (provider or settings.tts_provider or "auto").lower()
    if chosen == "auto":
        if _find_piper_binary() and _find_piper_models():
            chosen = "piper"
        elif _has_windows_sapi():
            chosen = "windows_sapi"
        elif shutil.which("espeak-ng") or shutil.which("espeak"):
            chosen = "espeak"
        elif settings.elevenlabs_api_key:
            chosen = "elevenlabs"
        else:
            raise TtsError(
                "No local TTS engine (Piper, Windows Speech, or espeak-ng) or API key is available. Install Piper TTS or upload your own voice recording.",
                unconfigured=True,
            )

    output_path.parent.mkdir(parents=True, exist_ok=True)

    if chosen == "piper":
        piper_bin = _find_piper_binary()
        models = _find_piper_models()
        if not piper_bin or not models:
            raise TtsError(
                f"Piper TTS requires '{settings.piper_bin}' and at least one .onnx model in {settings.piper_model_dir}.",
                unconfigured=True,
            )
        selected_model = models[0]
        if voice and voice.startswith("piper:"):
            target_stem = voice.split(":", 1)[1]
            for m in models:
                if m.stem == target_stem:
                    selected_model = m
                    break
        elif "hi" in language.lower() or "hindi" in language.lower():
            for m in models:
                if "hi" in m.stem.lower():
                    selected_model = m
                    break

        length_scale = round(max(0.5, min(2.0, 1.0 / max(0.5, speed))), 2)
        proc = await asyncio.create_subprocess_exec(
            piper_bin,
            "--model",
            str(selected_model),
            "--output_file",
            str(output_path),
            "--length_scale",
            str(length_scale),
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        _, stderr = await asyncio.wait_for(proc.communicate(input=text.encode("utf-8")), timeout=45)
        if proc.returncode != 0 or not output_path.exists():
            raise TtsError(f"Piper TTS failed: {stderr.decode('utf-8', errors='ignore')}")
        return output_path, f"piper:{selected_model.stem}", _wav_duration(output_path)

    if chosen == "windows_sapi":
        if not _has_windows_sapi():
            raise TtsError("Windows SAPI TTS is only available on Windows hosts.", unconfigured=True)
        has_devanagari = any("\u0900" <= ch <= "\u097f" for ch in text)
        installed = _list_windows_sapi_voices()
        if has_devanagari and not any(v["culture"].lower().startswith("hi") for v in installed):
            raise TtsError(
                "No Hindi voice is installed in Windows Speech Synthesizer. Place a Hindi Piper .onnx voice in backend/data/piper_models/ or upload a custom voice recording for Hindi scenes.",
                unconfigured=True,
            )

        # SAPI rate is -10..10 (0 = 1.0x)
        rate = int(max(-10, min(10, round((speed - 1.0) * 8))))
        voice_name = ""
        if voice and voice.startswith("sapi:"):
            voice_name = voice.split(":", 1)[1]
        elif voice and voice != "default" and ":" not in voice:
            voice_name = voice

        import base64
        escaped_text = text.replace("'", "''")
        escaped_path = str(output_path).replace("'", "''")
        voice_stmt = ""
        if voice_name:
            esc_v = voice_name.replace("'", "''")
            voice_stmt = f"try {{ $synth.SelectVoice('{esc_v}') }} catch {{}}; "
        elif "hindi" in language.lower() or language.lower() == "hi":
            voice_stmt = (
                "$hi = $synth.GetInstalledVoices() | Where-Object { $_.VoiceInfo.Culture.Name -like 'hi*' } | Select-Object -First 1; "
                "if ($hi) { $synth.SelectVoice($hi.VoiceInfo.Name) }; "
            )

        ps_cmd = (
            "Add-Type -AssemblyName System.Speech; "
            "$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer; "
            f"$synth.Rate = {rate}; "
            f"{voice_stmt}"
            f"$synth.SetOutputToWaveFile('{escaped_path}'); "
            f"$synth.Speak('{escaped_text}'); "
            "$synth.SetOutputToNull(); "
            "$synth.Dispose();"
        )
        encoded_cmd = base64.b64encode(ps_cmd.encode("utf-16le")).decode("ascii")
        proc = await asyncio.create_subprocess_exec(
            "powershell",
            "-NoProfile",
            "-EncodedCommand",
            encoded_cmd,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        _, stderr = await asyncio.wait_for(proc.communicate(), timeout=45)
        if proc.returncode != 0 or not output_path.exists() or output_path.stat().st_size < 100:
            raise TtsError(
                f"Windows SAPI TTS failed: {stderr.decode('utf-8', errors='ignore') or 'empty audio output'}"
            )
        return output_path, "windows_sapi", _wav_duration(output_path)

    if chosen == "espeak":
        bin_path = shutil.which("espeak-ng") or shutil.which("espeak")
        if not bin_path:
            raise TtsError("espeak-ng is not installed on PATH.", unconfigured=True)
        wpm = int(max(90, min(320, round(165 * speed))))
        lang_code = "hi" if "hi" in language.lower() else "en"
        proc = await asyncio.create_subprocess_exec(
            bin_path,
            "-v",
            lang_code,
            "-s",
            str(wpm),
            "-w",
            str(output_path),
            text,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        _, stderr = await asyncio.wait_for(proc.communicate(), timeout=45)
        if proc.returncode != 0 or not output_path.exists():
            raise TtsError(f"espeak TTS failed: {stderr.decode('utf-8', errors='ignore')}")
        return output_path, "espeak-ng", _wav_duration(output_path)

    if chosen == "elevenlabs":
        if not settings.elevenlabs_api_key:
            raise TtsError("ELEVENLABS_API_KEY is not configured in .env.", unconfigured=True)
        voice_id = voice if voice and ":" not in voice and voice != "default" else "21m00Tcm4TlvDq8ikWAM"
        mp3_path = output_path.with_suffix(".mp3")
        async with httpx.AsyncClient(timeout=settings.provider_timeout_sec) as client:
            resp = await client.post(
                f"https://api.elevenlabs.io/v1/text-to-speech/{voice_id}",
                headers={"xi-api-key": settings.elevenlabs_api_key, "Content-Type": "application/json"},
                json={"text": text, "model_id": "eleven_multilingual_v2"},
            )
            resp.raise_for_status()
            mp3_path.write_bytes(resp.content)
        return mp3_path, "elevenlabs", None

    raise TtsError(f"Unsupported TTS provider '{chosen}'.", unconfigured=True)


def _wav_duration(path: Path) -> float | None:
    try:
        with wave.open(str(path), "rb") as wf:
            frames = wf.getnframes()
            rate = wf.getframerate()
            return round(frames / float(rate), 2) if rate else None
    except Exception:
        return None


async def check_tts_providers() -> list[ProviderCapability]:
    piper_bin = _find_piper_binary()
    piper_models = _find_piper_models()
    sapi_ok = _has_windows_sapi()
    espeak_ok = bool(shutil.which("espeak-ng") or shutil.which("espeak"))
    return [
        ProviderCapability(
            id="piper",
            name="Piper TTS (Local Neural)",
            category="tts",
            kind="local",
            configured=bool(piper_bin),
            available=bool(piper_bin and piper_models),
            detail=(
                f"{len(piper_models)} voice model(s) in {settings.piper_model_dir}"
                if piper_bin and piper_models
                else f"Install piper binary & .onnx voice in {settings.piper_model_dir}"
            ),
            requires_env=["PIPER_BIN", "PIPER_MODEL_DIR"],
        ),
        ProviderCapability(
            id="windows_sapi",
            name="Windows Speech Synthesizer (Offline)",
            category="tts",
            kind="local",
            configured=sapi_ok,
            available=sapi_ok,
            detail="Built-in offline OS speech engine" if sapi_ok else "Only available on Windows",
        ),
        ProviderCapability(
            id="espeak",
            name="eSpeak-NG (Offline)",
            category="tts",
            kind="local",
            configured=espeak_ok,
            available=espeak_ok,
            detail="Available on PATH" if espeak_ok else "Install espeak-ng to enable",
        ),
        ProviderCapability(
            id="elevenlabs",
            name="ElevenLabs Multilingual TTS",
            category="tts",
            kind="external_api",
            configured=bool(settings.elevenlabs_api_key),
            available=bool(settings.elevenlabs_api_key),
            detail="Configured via ELEVENLABS_API_KEY" if settings.elevenlabs_api_key else "Set ELEVENLABS_API_KEY in .env",
            requires_env=["ELEVENLABS_API_KEY"],
        ),
    ]

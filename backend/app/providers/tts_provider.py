from __future__ import annotations

import asyncio
import base64
import re
import shutil
import subprocess
import sys
import uuid
import wave
from pathlib import Path

import edge_tts
import httpx

from app.core.config import settings
from app.core.logging_config import logger
from app.providers.base import ProviderCapability
from app.services.ffmpeg_service import find_ffmpeg_binary, probe_media_duration


class TtsError(RuntimeError):
    def __init__(self, message: str, unconfigured: bool = False):
        super().__init__(message)
        self.unconfigured = unconfigured


EDGE_VOICES = [
    {
        "id": "edge:hi-IN-SwaraNeural",
        "voice_name": "hi-IN-SwaraNeural",
        "label": "Swara (Hindi · Female · Natural Neural)",
        "provider": "edge_tts",
        "language": "Hindi",
        "gender": "female",
        "supports_pitch": True,
    },
    {
        "id": "edge:hi-IN-MadhurNeural",
        "voice_name": "hi-IN-MadhurNeural",
        "label": "Madhur (Hindi · Male · Natural Neural)",
        "provider": "edge_tts",
        "language": "Hindi",
        "gender": "male",
        "supports_pitch": True,
    },
    {
        "id": "edge:en-IN-NeerjaNeural",
        "voice_name": "en-IN-NeerjaNeural",
        "label": "Neerja (English India · Female · Neural)",
        "provider": "edge_tts",
        "language": "English",
        "gender": "female",
        "supports_pitch": True,
    },
    {
        "id": "edge:en-IN-PrabhatNeural",
        "voice_name": "en-IN-PrabhatNeural",
        "label": "Prabhat (English India · Male · Neural)",
        "provider": "edge_tts",
        "language": "English",
        "gender": "male",
        "supports_pitch": True,
    },
    {
        "id": "edge:en-US-AriaNeural",
        "voice_name": "en-US-AriaNeural",
        "label": "Aria (English US · Female · Neural)",
        "provider": "edge_tts",
        "language": "English",
        "gender": "female",
        "supports_pitch": True,
    },
    {
        "id": "edge:en-US-GuyNeural",
        "voice_name": "en-US-GuyNeural",
        "label": "Guy (English US · Male · Neural)",
        "provider": "edge_tts",
        "language": "English",
        "gender": "male",
        "supports_pitch": True,
    },
]


def _is_hindi_text_or_lang(text: str, language: str) -> bool:
    if any("\u0900" <= ch <= "\u097f" for ch in text):
        return True
    low = (language or "").lower()
    return "hindi" in low or "हिन्दी" in low or "हिंदी" in low or low == "hi"


def split_narration_chunks(text: str, max_chars: int = 420) -> list[str]:
    """
    Split Hindi/English narration cleanly at sentence/punctuation boundaries (। ॥ . ! ? \\n)
    without dropping or repeating any text.
    """
    cleaned = re.sub(r"[ \t]+", " ", text.strip())
    if not cleaned:
        return []
    if len(cleaned) <= max_chars:
        return [cleaned]

    # Split at paragraph or sentence endings first
    paragraphs = [p.strip() for p in re.split(r"\n+", cleaned) if p.strip()]
    sentences: list[str] = []
    for para in paragraphs:
        parts = re.split(r"(?<=[.!?।॥])\s+", para)
        for p in parts:
            s = p.strip()
            if s:
                sentences.append(s)

    # Further split any unusually long single sentence on commas/semicolons
    clauses: list[str] = []
    for s in sentences:
        if len(s) <= max_chars:
            clauses.append(s)
        else:
            subparts = [sp.strip() for sp in re.split(r"(?<=[,;—–])\s+", s) if sp.strip()]
            for sp in subparts:
                if len(sp) <= max_chars:
                    clauses.append(sp)
                else:
                    # Hard word-boundary split for ultra-long unpunctuated runs
                    words = sp.split(" ")
                    buf = ""
                    for w in words:
                        if buf and len(buf) + 1 + len(w) > max_chars:
                            clauses.append(buf)
                            buf = w
                        else:
                            buf = f"{buf} {w}".strip()
                    if buf:
                        clauses.append(buf)

    chunks: list[str] = []
    current = ""
    for cl in clauses:
        if current and len(current) + 1 + len(cl) > max_chars:
            chunks.append(current)
            current = cl
        else:
            current = f"{current} {cl}".strip()
    if current:
        chunks.append(current)
    return chunks


def _find_piper_binary() -> str | None:
    if settings.piper_bin and Path(settings.piper_bin).exists():
        return settings.piper_bin
    return shutil.which(settings.piper_bin or "piper")


def _find_piper_models() -> list[Path]:
    models: list[Path] = []
    if settings.piper_hindi_model_path:
        hp = Path(settings.piper_hindi_model_path)
        if hp.exists() and hp.suffix == ".onnx":
            models.append(hp)
    model_dir = Path(settings.piper_model_dir)
    if model_dir.exists():
        for m in sorted(model_dir.glob("*.onnx")):
            if m not in models:
                models.append(m)
    return models


def _find_piper_hindi_model() -> Path | None:
    if settings.piper_hindi_model_path:
        hp = Path(settings.piper_hindi_model_path)
        if hp.exists() and hp.is_file():
            return hp
    for m in _find_piper_models():
        if "hi" in m.stem.lower() or "hindi" in m.stem.lower():
            return m
    return None


def _has_windows_sapi() -> bool:
    return sys.platform.startswith("win")


def _list_windows_sapi_voices() -> list[dict[str, str]]:
    if not _has_windows_sapi():
        return []
    ps_script = (
        "Add-Type -AssemblyName System.Speech; "
        "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer; "
        "$s.GetInstalledVoices() | ForEach-Object { "
        "$v = $_.VoiceInfo; Write-Output ($v.Name + '|' + $v.Culture.Name + '|' + $v.Gender) }"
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
            parts = line.split("|")
            if len(parts) >= 2:
                name = parts[0].strip()
                culture = parts[1].strip()
                gender = parts[2].strip().lower() if len(parts) > 2 else "female"
                voices.append(
                    {
                        "id": name,
                        "label": f"{name} ({culture})",
                        "culture": culture,
                        "gender": "male" if "male" in gender and "female" not in gender else "female",
                    }
                )
        return voices
    except Exception:
        return []


def list_available_voices() -> list[dict]:
    voices: list[dict] = list(EDGE_VOICES)
    for m in _find_piper_models():
        is_hi = "hi" in m.stem.lower() or "hindi" in m.stem.lower()
        voices.append(
            {
                "id": f"piper:{m.stem}",
                "label": f"Piper: {m.stem}",
                "provider": "piper",
                "language": "Hindi" if is_hi else "English",
                "gender": "female",
                "supports_pitch": False,
            }
        )
    for v in _list_windows_sapi_voices():
        is_hi = v["culture"].lower().startswith("hi")
        voices.append(
            {
                "id": f"sapi:{v['id']}",
                "label": f"Windows SAPI: {v['label']}",
                "provider": "windows_sapi",
                "language": "Hindi" if is_hi else "English",
                "gender": v["gender"],
                "supports_pitch": False,
            }
        )
    return voices


def _resolve_edge_voice(
    is_hindi: bool,
    gender: str | None,
    voice: str | None,
) -> str:
    if voice:
        if voice.startswith("edge:"):
            return voice.split(":", 1)[1]
        if any(v["voice_name"] == voice for v in EDGE_VOICES):
            return voice
    want_male = (gender or "female").lower() == "male"
    if is_hindi:
        return "hi-IN-MadhurNeural" if want_male else "hi-IN-SwaraNeural"
    return "en-IN-PrabhatNeural" if want_male else "en-IN-NeerjaNeural"


def _format_edge_rate(speed: float) -> str:
    pct = int(round((max(0.6, min(1.6, speed)) - 1.0) * 100))
    return f"+{pct}%" if pct >= 0 else f"{pct}%"


def _format_edge_pitch(pitch_hz: int) -> str:
    clamped = max(-30, min(30, int(pitch_hz)))
    return f"+{clamped}Hz" if clamped >= 0 else f"{clamped}Hz"


def _format_edge_volume(volume: float) -> str:
    pct = int(round((max(0.3, min(1.5, volume)) - 1.0) * 100))
    return f"+{pct}%" if pct >= 0 else f"{pct}%"


async def _synthesize_edge_tts(
    *,
    text: str,
    is_hindi: bool,
    gender: str | None,
    voice: str | None,
    speed: float,
    pitch_hz: int,
    volume: float,
    output_path: Path,
) -> tuple[Path, str, float | None]:
    mp3_path = output_path.with_suffix(".mp3")
    mp3_path.parent.mkdir(parents=True, exist_ok=True)
    voice_name = _resolve_edge_voice(is_hindi, gender, voice)
    rate_str = _format_edge_rate(speed)
    pitch_str = _format_edge_pitch(pitch_hz)
    vol_str = _format_edge_volume(volume)

    chunks = split_narration_chunks(text, max_chars=420)
    if not chunks:
        raise TtsError("Narration text is empty.")

    tmp_files: list[Path] = []
    try:
        if len(chunks) == 1:
            comm = edge_tts.Communicate(
                chunks[0],
                voice=voice_name,
                rate=rate_str,
                pitch=pitch_str,
                volume=vol_str,
            )
            await asyncio.wait_for(comm.save(str(mp3_path)), timeout=45)
        else:
            for idx, chunk in enumerate(chunks):
                part_path = settings.temp_dir / f"edge_{uuid.uuid4().hex[:8]}_{idx}.mp3"
                part_path.parent.mkdir(parents=True, exist_ok=True)
                comm = edge_tts.Communicate(
                    chunk,
                    voice=voice_name,
                    rate=rate_str,
                    pitch=pitch_str,
                    volume=vol_str,
                )
                await asyncio.wait_for(comm.save(str(part_path)), timeout=45)
                if not part_path.exists() or part_path.stat().st_size < 100:
                    raise TtsError(f"Edge TTS generated empty audio for chunk {idx + 1}.")
                tmp_files.append(part_path)

            ffmpeg = find_ffmpeg_binary()
            if not ffmpeg:
                raise TtsError("FFmpeg is required to merge multi-chunk Hindi narration audio.")
            list_file = settings.temp_dir / f"edge_concat_{uuid.uuid4().hex[:8]}.txt"
            list_file.write_text(
                "\n".join(f"file '{p.resolve().as_posix()}'" for p in tmp_files),
                encoding="utf-8",
            )
            tmp_files.append(list_file)
            proc = await asyncio.create_subprocess_exec(
                ffmpeg,
                "-y",
                "-f",
                "concat",
                "-safe",
                "0",
                "-i",
                str(list_file),
                "-c",
                "copy",
                str(mp3_path),
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )
            _, stderr = await asyncio.wait_for(proc.communicate(), timeout=45)
            if proc.returncode != 0:
                raise TtsError(
                    f"FFmpeg failed while merging narration chunks: {stderr.decode('utf-8', errors='ignore')}"
                )

        if not mp3_path.exists() or mp3_path.stat().st_size < 200:
            raise TtsError("Edge TTS completed without producing a valid MP3 file.")

        dur = probe_media_duration(mp3_path)
        return mp3_path, f"edge_tts:{voice_name}", dur
    except TtsError:
        raise
    except Exception as exc:
        logger.warning(f"Edge TTS failed ({voice_name}): {exc}")
        raise TtsError(
            f"Edge TTS could not generate speech ({exc}). Check internet connectivity or switch to Piper TTS / custom voice upload.",
            unconfigured=False,
        ) from exc
    finally:
        for p in tmp_files:
            try:
                if p.exists():
                    p.unlink()
            except Exception:
                pass


async def synthesize_speech(
    *,
    text: str,
    language: str,
    output_path: Path,
    provider: str | None = None,
    gender: str | None = None,
    voice: str | None = None,
    speed: float = 1.0,
    pitch_hz: int = 0,
    volume: float = 1.0,
) -> tuple[Path, str, float | None]:
    if not text.strip():
        raise TtsError("Narration text is empty.")

    is_hindi = _is_hindi_text_or_lang(text, language)
    chosen = (provider or settings.tts_provider or "auto").lower()

    if chosen == "auto":
        # Local-first: use Piper TTS if a suitable local .onnx voice model is installed;
        # otherwise use free Edge TTS (with Hindi/English neural voices) as fallback.
        if is_hindi:
            if _find_piper_binary() and _find_piper_hindi_model():
                chosen = "piper"
            else:
                chosen = "edge_tts"
        else:
            if _find_piper_binary() and _find_piper_models():
                chosen = "piper"
            else:
                chosen = "edge_tts"

    output_path.parent.mkdir(parents=True, exist_ok=True)

    if chosen == "edge_tts":
        try:
            return await _synthesize_edge_tts(
                text=text,
                is_hindi=is_hindi,
                gender=gender,
                voice=voice,
                speed=speed,
                pitch_hz=pitch_hz,
                volume=volume,
                output_path=output_path,
            )
        except TtsError as edge_err:
            # In auto mode, only fall back locally if a genuine Hindi-capable local engine exists
            if (provider or settings.tts_provider or "auto").lower() == "auto":
                if is_hindi:
                    if _find_piper_binary() and _find_piper_hindi_model():
                        chosen = "piper"
                    elif any(v["culture"].lower().startswith("hi") for v in _list_windows_sapi_voices()):
                        chosen = "windows_sapi"
                    else:
                        raise edge_err
                else:
                    if _has_windows_sapi():
                        chosen = "windows_sapi"
                    elif _find_piper_binary() and _find_piper_models():
                        chosen = "piper"
                    else:
                        raise edge_err
            else:
                raise

    if chosen == "piper":
        piper_bin = _find_piper_binary()
        models = _find_piper_models()
        if not piper_bin or not models:
            raise TtsError(
                f"Piper TTS is not configured. Install 'piper' binary and place a Hindi/English .onnx model in {settings.piper_model_dir} (or set PIPER_HINDI_MODEL_PATH in backend/.env).",
                unconfigured=True,
            )
        selected_model: Path | None = None
        if voice and voice.startswith("piper:"):
            target_stem = voice.split(":", 1)[1]
            selected_model = next((m for m in models if m.stem == target_stem), None)
        if selected_model is None and is_hindi:
            selected_model = _find_piper_hindi_model()
            if selected_model is None:
                raise TtsError(
                    "No Hindi Piper .onnx model is installed. Download a Hindi Piper voice (e.g., hi_IN-rohan-medium.onnx) and set PIPER_HINDI_MODEL_PATH in backend/.env.",
                    unconfigured=True,
                )
        if selected_model is None:
            selected_model = models[0]
        if not selected_model.exists():
            raise TtsError(f"Configured Piper model file not found: {selected_model}", unconfigured=True)

        wav_path = output_path.with_suffix(".wav")
        length_scale = round(max(0.5, min(2.0, 1.0 / max(0.5, speed))), 2)
        proc = await asyncio.create_subprocess_exec(
            piper_bin,
            "--model",
            str(selected_model),
            "--output_file",
            str(wav_path),
            "--length_scale",
            str(length_scale),
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        _, stderr = await asyncio.wait_for(proc.communicate(input=text.encode("utf-8")), timeout=45)
        if proc.returncode != 0 or not wav_path.exists():
            raise TtsError(f"Piper TTS failed: {stderr.decode('utf-8', errors='ignore')}")
        return wav_path, f"piper:{selected_model.stem}", _wav_duration(wav_path)

    if chosen == "windows_sapi":
        if not _has_windows_sapi():
            raise TtsError("Windows SAPI TTS is only available on Windows hosts.", unconfigured=True)
        installed = _list_windows_sapi_voices()
        hindi_voices = [v for v in installed if v["culture"].lower().startswith("hi")]
        if is_hindi and not hindi_voices:
            raise TtsError(
                "No Hindi voice is installed in Windows Speech Synthesizer. Select 'Edge TTS (Natural Neural)' for instant hi-IN-SwaraNeural / hi-IN-MadhurNeural Hindi voices, install a Windows Hindi speech pack, or upload custom voice audio.",
                unconfigured=True,
            )

        wav_path = output_path.with_suffix(".wav")
        rate = int(max(-10, min(10, round((speed - 1.0) * 8))))
        voice_name = ""
        if voice and voice.startswith("sapi:"):
            candidate = voice.split(":", 1)[1]
            # Never silently use an English SAPI voice for Hindi text
            if is_hindi:
                if any(hv["id"] == candidate for hv in hindi_voices):
                    voice_name = candidate
                else:
                    voice_name = hindi_voices[0]["id"]
            else:
                voice_name = candidate
        elif is_hindi and hindi_voices:
            voice_name = hindi_voices[0]["id"]

        escaped_text = text.replace("'", "''")
        escaped_path = str(wav_path).replace("'", "''")
        voice_stmt = ""
        if voice_name:
            esc_v = voice_name.replace("'", "''")
            voice_stmt = f"$synth.SelectVoice('{esc_v}'); "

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
        if proc.returncode != 0 or not wav_path.exists() or wav_path.stat().st_size < 100:
            raise TtsError(
                f"Windows SAPI TTS failed: {stderr.decode('utf-8', errors='ignore') or 'empty audio output'}"
            )
        return wav_path, f"windows_sapi:{voice_name or 'default'}", _wav_duration(wav_path)

    if chosen == "espeak":
        bin_path = shutil.which("espeak-ng") or shutil.which("espeak")
        if not bin_path:
            raise TtsError("espeak-ng is not installed on PATH.", unconfigured=True)
        wav_path = output_path.with_suffix(".wav")
        wpm = int(max(90, min(320, round(165 * speed))))
        lang_code = "hi" if is_hindi else "en"
        proc = await asyncio.create_subprocess_exec(
            bin_path,
            "-v",
            lang_code,
            "-s",
            str(wpm),
            "-w",
            str(wav_path),
            text,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        _, stderr = await asyncio.wait_for(proc.communicate(), timeout=45)
        if proc.returncode != 0 or not wav_path.exists():
            raise TtsError(f"espeak TTS failed: {stderr.decode('utf-8', errors='ignore')}")
        return wav_path, "espeak-ng", _wav_duration(wav_path)

    if chosen == "elevenlabs":
        if not settings.elevenlabs_api_key:
            raise TtsError("ELEVENLABS_API_KEY is not configured in backend/.env.", unconfigured=True)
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
        return mp3_path, "elevenlabs", probe_media_duration(mp3_path)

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
    piper_hi = _find_piper_hindi_model()
    sapi_ok = _has_windows_sapi()
    sapi_voices = _list_windows_sapi_voices()
    sapi_hi_count = sum(1 for v in sapi_voices if v["culture"].lower().startswith("hi"))
    espeak_ok = bool(shutil.which("espeak-ng") or shutil.which("espeak"))

    return [
        ProviderCapability(
            id="edge_tts",
            name="Edge TTS (Natural Hindi & English Neural)",
            category="tts",
            kind="external_api",
            configured=True,
            available=True,
            detail="Supports hi-IN-SwaraNeural (Female) & hi-IN-MadhurNeural (Male) MP3 narration",
        ),
        ProviderCapability(
            id="piper",
            name="Piper TTS (Local Neural)",
            category="tts",
            kind="local",
            configured=bool(piper_bin),
            available=bool(piper_bin and piper_models),
            detail=(
                f"{len(piper_models)} model(s) ({'Hindi model ready' if piper_hi else 'no Hindi model installed'})"
                if piper_bin and piper_models
                else f"Install piper & .onnx model in {settings.piper_model_dir} or set PIPER_HINDI_MODEL_PATH"
            ),
            requires_env=["PIPER_BIN", "PIPER_MODEL_DIR", "PIPER_HINDI_MODEL_PATH"],
        ),
        ProviderCapability(
            id="windows_sapi",
            name="Windows Speech Synthesizer (Offline)",
            category="tts",
            kind="local",
            configured=sapi_ok,
            available=sapi_ok,
            detail=(
                f"{len(sapi_voices)} installed voice(s), {sapi_hi_count} Hindi voice(s)"
                if sapi_ok
                else "Only available on Windows"
            ),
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

#!/usr/bin/env python3
"""API interna y mínima para el motor local Apertium spa-quz."""

from __future__ import annotations

import hmac
import json
import os
import subprocess
import threading
from concurrent.futures import ThreadPoolExecutor, as_completed
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

HOST = os.getenv("APERTIUM_HOST", "0.0.0.0")
PORT = int(os.getenv("APERTIUM_PORT", "2737"))
PAIRS_DIR = Path(os.getenv("APERTIUM_PAIRS_DIR", "/opt/apertium/apertium-quz-spa"))
PAIR_MODE = os.getenv("APERTIUM_PAIR_MODE", "spa-quz")
SERVICE_TOKEN = os.getenv("APERTIUM_SERVICE_TOKEN", "").strip()
MAX_TEXTS = 40
MAX_TOTAL_CHARS = 4500
MAX_BODY_BYTES = 64 * 1024
COMMAND_TIMEOUT = float(os.getenv("APERTIUM_COMMAND_TIMEOUT", "15"))
WORKERS = max(1, min(int(os.getenv("APERTIUM_TRANSLATION_WORKERS", "4")), 8))


def translate_one(text: str) -> str:
    """Translate one short text via the fixed local CLI command."""
    completed = subprocess.run(
        ["apertium", "-d", str(PAIRS_DIR), PAIR_MODE],
        input=text + "\n",
        text=True,
        encoding="utf-8",
        errors="replace",
        capture_output=True,
        timeout=COMMAND_TIMEOUT,
        check=False,
    )
    if completed.returncode != 0:
        # Do not return stdout/stderr: source texts and local paths may be sensitive.
        raise RuntimeError("El motor Apertium no pudo procesar uno de los textos.")

    translated = completed.stdout.rstrip("\r\n")
    if not translated.strip():
        raise RuntimeError("Apertium devolvió una traducción vacía.")
    return translated


def translate_many(texts: list[str]) -> list[str]:
    results: list[str | None] = [None] * len(texts)
    with ThreadPoolExecutor(max_workers=min(WORKERS, len(texts))) as pool:
        futures = {pool.submit(translate_one, value): index for index, value in enumerate(texts)}
        for future in as_completed(futures):
            results[futures[future]] = future.result()
    return [value if value is not None else "" for value in results]


class Handler(BaseHTTPRequestHandler):
    server_version = "Wydovibe-Apertium/1.0"

    def _send_json(self, status: int, payload: dict[str, Any]) -> None:
        encoded = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(encoded)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(encoded)

    def do_GET(self) -> None:  # noqa: N802
        if self.path != "/health":
            self._send_json(404, {"error": "Ruta no encontrada."})
            return
        mode_file = PAIRS_DIR / "modes" / f"{PAIR_MODE}.mode"
        mode_exists = mode_file.is_file()
        if not SERVICE_TOKEN or len(SERVICE_TOKEN) < 32 or not mode_exists:
            self._send_json(503, {"status": "not_ready", "pair": PAIR_MODE})
            return
        self._send_json(200, {"status": "ok", "pair": PAIR_MODE})

    def do_POST(self) -> None:  # noqa: N802
        if self.path != "/translate":
            self._send_json(404, {"error": "Ruta no encontrada."})
            return

        provided = self.headers.get("X-Internal-Token", "")
        if not SERVICE_TOKEN or not hmac.compare_digest(provided, SERVICE_TOKEN):
            self._send_json(401, {"error": "No autorizado."})
            return

        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = 0
        if length < 2 or length > MAX_BODY_BYTES:
            self._send_json(413, {"error": "El tamaño de la solicitud no es válido."})
            return

        try:
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            self._send_json(400, {"error": "El cuerpo debe ser JSON UTF-8 válido."})
            return

        if not isinstance(payload, dict) or set(payload.keys()) != {"texts"}:
            self._send_json(400, {"error": "El cuerpo debe contener únicamente la propiedad texts."})
            return
        texts = payload.get("texts")
        if (
            not isinstance(texts, list)
            or not 1 <= len(texts) <= MAX_TEXTS
            or any(not isinstance(item, str) or not item.strip() for item in texts)
        ):
            self._send_json(400, {"error": "Envía entre 1 y 40 textos de tipo cadena no vacíos."})
            return
        if sum(len(item.strip()) for item in texts) > MAX_TOTAL_CHARS or any(len(item) > MAX_TOTAL_CHARS for item in texts):
            self._send_json(400, {"error": "El bloque supera el máximo de 4500 caracteres."})
            return

        try:
            translations = translate_many([item.strip() for item in texts])
        except subprocess.TimeoutExpired:
            self._send_json(504, {"error": "Apertium tardó demasiado en responder."})
            return
        except (OSError, RuntimeError):
            self._send_json(502, {"error": "El motor Apertium no pudo completar la traducción."})
            return

        self._send_json(200, {"translations": translations})

    def log_message(self, fmt: str, *args: Any) -> None:
        # Intentionally omit request bodies and translated text from logs.
        print(f"[{self.log_date_time_string()}] {self.address_string()} {fmt % args}")


def main() -> None:
    if not SERVICE_TOKEN or len(SERVICE_TOKEN) < 32:
        raise SystemExit("APERTIUM_SERVICE_TOKEN debe tener al menos 32 caracteres.")
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    server.daemon_threads = True
    print(f"Wydovibe Apertium listo en {HOST}:{PORT} ({PAIR_MODE})", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()

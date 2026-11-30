from __future__ import annotations

import asyncio
import logging
import os
import shutil
import tempfile
from contextlib import asynccontextmanager
from typing import AsyncIterator

import yt_dlp

from app.core.errors import AppError

logger = logging.getLogger("fitia.routines.downloader")

MAX_VIDEO_DURATION_SECONDS = 600  # 10 minutos máximo
MAX_VIDEO_SIZE_BYTES = 50 * 1024 * 1024  # 50 MB máximo


class VideoDownloadError(AppError):
    def __init__(self, code: str, message: str, status_code: int = 400) -> None:
        super().__init__(status_code, code, message)


class VideoDownloader:
    def __init__(
        self,
        max_duration_seconds: int = MAX_VIDEO_DURATION_SECONDS,
        max_size_bytes: int = MAX_VIDEO_SIZE_BYTES,
    ) -> None:
        self.max_duration_seconds = max_duration_seconds
        self.max_size_bytes = max_size_bytes

    def _get_ydl_opts(self, output_dir: str) -> dict:
        return {
            "format": "bestvideo[height<=720][ext=mp4]+bestaudio[ext=m4a]/best[height<=720][ext=mp4]/best[ext=mp4]/best",
            "outtmpl": os.path.join(output_dir, "%(id)s.%(ext)s"),
            "max_filesize": self.max_size_bytes,
            "noplaylist": True,
            "quiet": True,
            "no_warnings": True,
            "extract_flat": False,
            "socket_timeout": 30,
        }

    def _sync_download(self, url: str, output_dir: str) -> str:
        ydl_opts = self._get_ydl_opts(output_dir)
        try:
            with yt_dlp.YoutubeDL(ydl_opts) as ydl:
                # 1. Extraer metadata sin descargar primero para verificar duración
                try:
                    info = ydl.extract_info(url, download=False)
                except yt_dlp.utils.DownloadError as exc:
                    err_msg = str(exc)
                    if "Private video" in err_msg or "Sign in" in err_msg:
                        raise VideoDownloadError(
                            "VIDEO_PRIVATE",
                            "El video es privado o requiere inicio de sesión en la plataforma.",
                        ) from exc
                    if "Video unavailable" in err_msg or "not found" in err_msg.lower():
                        raise VideoDownloadError(
                            "VIDEO_NOT_FOUND",
                            "El video no fue encontrado o ha sido eliminado de la plataforma.",
                        ) from exc
                    raise VideoDownloadError(
                        "VIDEO_DOWNLOAD_FAILED",
                        f"No fue posible acceder al video: {err_msg[:120]}",
                    ) from exc

                if not info:
                    raise VideoDownloadError("VIDEO_NOT_FOUND", "No se pudo obtener información del video.")

                duration = info.get("duration")
                if duration and duration > self.max_duration_seconds:
                    raise VideoDownloadError(
                        "VIDEO_TOO_LONG",
                        f"El video dura {duration}s, superando el límite máximo permitido de {self.max_duration_seconds}s (10 minutos).",
                    )

                # 2. Descargar el archivo
                downloaded_info = ydl.extract_info(url, download=True)
                filename = ydl.prepare_filename(downloaded_info)

                # Si la extensión cambió (p. ej. merge a mp4 o mkv)
                if not os.path.exists(filename):
                    base, _ = os.path.splitext(filename)
                    for ext in [".mp4", ".mkv", ".webm"]:
                        candidate = base + ext
                        if os.path.exists(candidate):
                            filename = candidate
                            break

                if not os.path.exists(filename):
                    # Buscar cualquier archivo generado en output_dir
                    files = [
                        os.path.join(output_dir, f)
                        for f in os.listdir(output_dir)
                        if os.path.isfile(os.path.join(output_dir, f))
                    ]
                    if files:
                        filename = files[0]
                    else:
                        raise VideoDownloadError(
                            "VIDEO_FILE_MISSING",
                            "No se generó el archivo de video tras la descarga.",
                        )

                return filename
        except VideoDownloadError:
            raise
        except yt_dlp.utils.DownloadError as exc:
            raise VideoDownloadError(
                "VIDEO_DOWNLOAD_FAILED",
                f"Error al descargar el video: {str(exc)[:120]}",
            ) from exc
        except Exception as exc:
            logger.exception("Error inesperado descargando video desde %s", url)
            raise VideoDownloadError(
                "VIDEO_DOWNLOAD_ERROR",
                f"Error inesperado al procesar el video: {str(exc)[:120]}",
            ) from exc

    @asynccontextmanager
    async def download_video(self, url: str) -> AsyncIterator[str]:
        """Descarga el video a un directorio temporal y garantiza su eliminación al salir."""
        temp_dir = tempfile.mkdtemp(prefix="fitia_video_")
        try:
            filepath = await asyncio.to_thread(self._sync_download, url, temp_dir)
            yield filepath
        finally:
            if os.path.exists(temp_dir):
                shutil.rmtree(temp_dir, ignore_errors=True)
                logger.info("Directorio temporal de video eliminado: %s", temp_dir)

    download = download_video

"""Pruebas unitarias para los endpoints del catálogo de ejercicios y media (HU 14)."""
import httpx
import pytest

from app.main import app

BASE_URL = "http://testserver"


@pytest.mark.asyncio
async def test_get_media_image_success() -> None:
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url=BASE_URL) as client:
        # 0001-2gPfomN.jpg es la miniatura del primer ejercicio
        r = await client.get("/api/v1/exercises/media/images/0001-2gPfomN.jpg")
        assert r.status_code == 200
        assert r.headers["content-type"] == "image/jpeg"
        assert "private" in r.headers.get("cache-control", "")
        assert len(r.content) > 0


@pytest.mark.asyncio
async def test_get_media_gif_success() -> None:
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url=BASE_URL) as client:
        # 0001-2gPfomN.gif es la animación del primer ejercicio
        r = await client.get("/api/v1/exercises/media/videos/0001-2gPfomN.gif")
        assert r.status_code == 200
        assert r.headers["content-type"] == "image/gif"
        assert "private" in r.headers.get("cache-control", "")
        assert len(r.content) > 0


@pytest.mark.asyncio
async def test_media_path_traversal_protection() -> None:
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url=BASE_URL) as client:
        r = await client.get("/api/v1/exercises/media/images/..%2F..%2Fsecret.txt")
        assert r.status_code in (400, 404)


@pytest.mark.asyncio
async def test_media_non_existent_returns_404() -> None:
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url=BASE_URL) as client:
        r = await client.get("/api/v1/exercises/media/images/inexistente_9999.jpg")
        assert r.status_code == 404
        assert r.json()["error"]["code"] == "NOT_FOUND"


@pytest.mark.asyncio
async def test_media_invalid_media_type_returns_404() -> None:
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url=BASE_URL) as client:
        r = await client.get("/api/v1/exercises/media/audios/0001.mp3")
        assert r.status_code == 404

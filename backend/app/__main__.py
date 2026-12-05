"""Start the server: `python -m app` (from the backend/ directory).

One uvicorn server listens on two sockets: the UI/API port and the Competitive
Companion port. Both serve the same app; the extension POSTs to "/".
"""

from __future__ import annotations

import asyncio
import socket

import uvicorn

from . import config
from .main import LANGUAGES, app


def _socket(host: str, port: int) -> socket.socket:
    family = socket.AF_INET6 if ":" in host else socket.AF_INET
    s = socket.socket(family, socket.SOCK_STREAM)
    s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    s.bind((host, port))
    s.set_inheritable(True)
    return s


async def main() -> None:
    sockets = [_socket(config.HOST, config.PORT)]
    if config.CC_PORT:
        try:
            sockets.append(_socket(config.HOST, config.CC_PORT))
        except OSError as e:
            print(f"[cf-ide] Competitive Companion port {config.CC_PORT} unavailable ({e}); "
                  "set CFIDE_CC_PORT to another port or 0 to disable.")
    print(f"[cf-ide] languages: {', '.join(lang.name for lang in LANGUAGES.values()) or 'none found'}")
    print(f"[cf-ide] open http://localhost:{config.PORT}")
    server = uvicorn.Server(uvicorn.Config(app, log_level="warning"))
    await server.serve(sockets=sockets)


if __name__ == "__main__":
    asyncio.run(main())

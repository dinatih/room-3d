#!/usr/bin/python3
"""Handle Studio preview links before Omarchy opens a browser tab."""

import os
import subprocess
import sys
from pathlib import Path
from urllib.parse import parse_qs, urlsplit


PUBLIC = Path(__file__).resolve().parents[1] / "public"
BROWSER = "/usr/share/omarchy/bin/omarchy-launch-browser"
IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp", ".avif", ".gif", ".bmp"}


def preview_command(argument: str, public: Path = PUBLIC) -> list[str] | None:
    try:
        url = urlsplit(argument)
        if url.scheme != "http" or url.netloc not in {"localhost:5173", "127.0.0.1:5173", "[::1]:5173"}:
            return None

        params = parse_qs(url.query)
        if url.path == "/open-image":
            parameter, root, extensions, command = "image", public, IMAGE_EXTENSIONS, ["/usr/bin/gio", "open"]
        elif url.path == "/open-f3d":
            parameter, root, extensions, command = "model", public / "items", {".glb"}, ["/usr/bin/f3d"]
        else:
            return None

        values = params.get(parameter, [])
        if len(values) != 1 or "\0" in values[0]:
            return None
        requested = Path(values[0])
        if requested.is_absolute():
            if parameter != "image":
                return None
            root = Path("/tmp")

        resolved = (root / requested).resolve(strict=True)
        if not resolved.is_relative_to(root.resolve()) or resolved.suffix.lower() not in extensions or not resolved.is_file():
            return None
        return [*command, str(resolved)]
    except (OSError, ValueError):
        return None


def main(arguments: list[str]) -> None:
    public = PUBLIC
    if len(arguments) >= 2 and arguments[0] == "--public":
        public = Path(arguments[1])
        arguments = arguments[2:]

    browser_arguments = []
    for argument in arguments:
        command = preview_command(argument, public)
        if command is not None:
            try:
                subprocess.Popen(command, start_new_session=True)
                continue
            except OSError:
                pass  # The Studio link can report a viewer launch failure.
        browser_arguments.append(argument)

    if browser_arguments or not arguments:
        os.execv(BROWSER, [BROWSER, *browser_arguments])


if __name__ == "__main__":
    main(sys.argv[1:])

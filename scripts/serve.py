"""Serve the static application locally."""
from argparse import ArgumentParser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


if __name__ == "__main__":
    parser = ArgumentParser()
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", default=8000, type=int)
    parser.add_argument("--strictPort", action="store_true", help="Fail if the port is already in use.")
    args = parser.parse_args()
    handler = partial(SimpleHTTPRequestHandler, directory=Path(__file__).resolve().parents[1])
    with ThreadingHTTPServer((args.host, args.port), handler) as server:
        print(f"Serving Marking System at http://{args.host}:{args.port}/", flush=True)
        server.serve_forever()

"""Run the RePiano Audio Unit/VST3 host on the laptop running Chrome."""
import argparse
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from importlib.util import find_spec
from pathlib import Path
import re
import secrets
import subprocess
import sys
from tempfile import TemporaryDirectory
from threading import Lock
from time import monotonic, sleep
from urllib.parse import urlsplit

PORT = 18765
ROUTE = "/api/studio/directo"
MAX_REQUEST = 16_000_000
ACTIONS = {
    "ping", "midi", "level", "sustain", "configure", "patch", "edited",
    "saved", "snapshot", "open-editor", "close-editor", "rescan",
}


class AudioError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


class Engine:
    def __init__(self):
        self.lock = Lock()
        self.process = self.directory = self.token = None

    def expire(self):
        if self.process and (self.process.poll() is not None or monotonic() - self.last_used > 90):
            self.close()

    def wait_for(self, file, limit):
        deadline = monotonic() + limit
        while not file.is_file():
            if self.process.poll() is not None or monotonic() >= deadline:
                self.close()
                raise AudioError(503, "El motor de audio local no respondió. Revisa la terminal del motor.")
            sleep(0.003)

    def start(self):
        self.expire()
        if self.token:
            raise AudioError(409, "El motor ya está conectado a otra pestaña.")
        self.directory = TemporaryDirectory(prefix="repiano-motor-")
        folder = Path(self.directory.name)
        try:
            script = Path(__file__).with_name("studio_live.py")
            self.process = subprocess.Popen([sys.executable, str(script), str(folder)])
            self.wait_for(folder / "instruments", 75)
            plugins = (folder / "instruments").read_text(encoding="utf-8").splitlines()
        except OSError as error:
            self.close()
            raise AudioError(503, "No se pudo iniciar el motor local.") from error
        self.token = secrets.token_urlsafe(24)
        self.last_used = monotonic()
        self.sequence = 0
        return {"id": self.token, "instrumentos": plugins, "protocolo": 2}

    def matches(self, token):
        return self.token is not None and secrets.compare_digest(token, self.token)

    def send(self, token, data):
        self.expire()
        if not self.matches(token):
            raise AudioError(410, "El motor se desconectó. Vuelve a conectar.")
        if not isinstance(data, dict):
            raise AudioError(400, "La orden de audio no es válida.")
        action, channel, value = (data.get(k) for k in ("accion", "canal", "valor"))
        if (not isinstance(action, str) or action not in ACTIONS
                or type(channel) is not int or not 0 <= channel < 16
                or not isinstance(value, str) or len(value) > 14_000_000
                or any(c in value for c in "\t\r\n")):
            raise AudioError(400, "La orden de audio no es válida.")
        self.last_used = monotonic()
        self.sequence += 1
        folder = Path(self.directory.name)
        temp = folder / "command.tmp"
        result_file = folder / f"{self.sequence}.out"
        try:
            temp.write_text(f"{action}\t{channel}\t{value}", encoding="utf-8")
            temp.replace(folder / f"{self.sequence}.in")
            self.wait_for(result_file, 75 if action == "rescan" else 25)
            result = result_file.read_text(encoding="utf-8")
            result_file.unlink()
        except OSError as error:
            self.close()
            raise AudioError(503, "Se perdió la comunicación con el motor de audio.") from error
        if not result.startswith("OK "):
            raise AudioError(422, result.removeprefix("ERROR "))
        return {"valor": result[3:]}

    def close(self):
        if self.process:
            if self.process.poll() is None:
                self.process.terminate()
                try:
                    self.process.wait(timeout=2)
                except subprocess.TimeoutExpired:
                    self.process.kill()
                    self.process.wait()
        if self.directory:
            self.directory.cleanup()
        self.process = self.directory = self.token = None


class Handler(BaseHTTPRequestHandler):
    def allowed(self):
        return (self.headers.get("Host") == f"127.0.0.1:{PORT}"
                and self.headers.get("Origin") == self.server.origin)

    def reply(self, status, data=None, preflight=False):
        body = b"" if data is None else json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        if self.allowed():
            self.send_header("Access-Control-Allow-Origin", self.server.origin)
            self.send_header("Vary", "Origin")
            if preflight:
                self.send_header("Access-Control-Allow-Methods", "POST, DELETE")
                self.send_header("Access-Control-Allow-Headers", "Content-Type")
                self.send_header("Access-Control-Max-Age", "600")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if body:
            self.wfile.write(body)

    def route(self):
        match = re.fullmatch(re.escape(ROUTE) + r"(?:/([A-Za-z0-9_-]{32}))?", self.path)
        if not match:
            raise AudioError(404, "Ruta de audio desconocida.")
        return match.group(1)

    def handle_order(self):
        try:
            if not self.allowed():
                raise AudioError(403, "El motor local no está autorizado para este sitio.")
            token = self.route()
            if self.command == "OPTIONS":
                return self.reply(204, preflight=True)
            engine = self.server.engine
            if self.command == "DELETE":
                if token is None:
                    raise AudioError(404, "Falta la sesión del teclado.")
                with engine.lock:
                    if engine.matches(token):
                        engine.close()
                return self.reply(204)
            if self.headers.get_content_type() != "application/json":
                raise AudioError(415, "Envía órdenes en formato JSON.")
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= MAX_REQUEST:
                raise AudioError(413, "La orden de audio excede el tamaño permitido.")
            data = json.loads(self.rfile.read(length))
            with engine.lock:
                result = engine.start() if token is None else engine.send(token, data)
            self.reply(200, result)
        except AudioError as error:
            self.reply(error.status, {"message": str(error)})
        except ValueError:
            self.reply(400, {"message": "El contenido de la orden no es válido."})

    do_OPTIONS = do_POST = do_DELETE = handle_order

    def log_message(self, format, *args):
        # Keep per-note traffic and session IDs out of the terminal.
        pass


class LocalServer(ThreadingHTTPServer):
    def service_actions(self):
        if self.engine.lock.acquire(blocking=False):
            try:
                self.engine.expire()
            finally:
                self.engine.lock.release()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("origen", help="Dirección HTTPS exacta de RePiano, sin rutas")
    parser.add_argument("--instalar", action="store_true", help="Instalar dependencias del motor en un entorno aislado e iniciarlo")
    options = parser.parse_args()
    try:
        origin = urlsplit(options.origen)
        origin.port
        if (origin.scheme != "https" or not origin.hostname or origin.username or origin.password
                or origin.path not in ("", "/") or origin.query or origin.fragment
                or origin.netloc.lower() != origin.netloc):
            raise ValueError
    except ValueError:
        parser.error("Indica el origen HTTPS del sitio, por ejemplo https://tu-repiano.onrender.com")
    site = f"{origin.scheme}://{origin.netloc}"
    if options.instalar:
        import venv

        environment = Path(__file__).resolve().parent / ".venv-motor"
        venv.EnvBuilder(with_pip=True).create(environment)
        python = environment / ("Scripts/python.exe" if sys.platform == "win32" else "bin/python")
        subprocess.run([str(python), "-m", "pip", "install", "pedalboard==0.9.26"], check=True)
        return subprocess.call([str(python), __file__, site])

    if not (Path(__file__).with_name("studio_live.py").is_file()):
        parser.error("Extrae todos los archivos del motor en una misma carpeta.")
    if find_spec("pedalboard") is None or find_spec("numpy") is None:
        parser.error("Ejecuta este comando con --instalar para preparar el motor.")

    with LocalServer(("127.0.0.1", PORT), Handler) as server:
        server.engine = Engine()
        server.origin = site
        print(f"Motor de RePiano listo para {site}. Abre Studio > Presets > Conectar motor local.", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            with server.engine.lock:
                server.engine.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())

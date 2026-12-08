"""Run the RePiano Audio Unit/VST3 host on the laptop running Chrome."""
import argparse
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from importlib.util import find_spec
from pathlib import Path
from queue import Empty, Queue
import re
import secrets
import subprocess
import sys
from threading import Lock, Thread
from time import monotonic
from urllib.parse import urlsplit

PORT = 18765
ROUTE = "/api/studio/directo"
MAX_REQUEST = 16_000_000
ACTIONS = {
    "meters", "recent-preset",
    "ping", "midi", "level", "sustain", "effects", "configure", "patch", "edited",
    "saved", "snapshot", "open-editor", "close-editor", "rescan", "prepare", "bend-range", "controls",
    "inventory", "refresh-inventory", "stage", "stage-status", "activate", "activate-patch",
}


class AudioError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status


class Engine:
    def __init__(self):
        self.lock = Lock()
        self.process = self.token = None

    def expire(self):
        if self.process and self.process.poll() is not None:
            self.close()
        elif self.token and monotonic() - self.last_used > 90:
            self.release()

    @staticmethod
    def receive(process, responses):
        try:
            for line in process.stdout:
                if line.startswith("REPIANO "):
                    responses.put(line.removeprefix("REPIANO ").rstrip("\r\n"))
        finally:
            responses.put(None)

    def reply(self, timeout):
        try:
            result = self.responses.get(timeout=timeout)
        except Empty:
            result = None
        if result is None:
            self.close()
            raise AudioError(503, "El motor de audio local no respondió. Revisa la terminal del motor.")
        return result

    def start(self):
        self.expire()
        if self.token:
            self.release()
        self.warm()
        self.token = secrets.token_urlsafe(24)
        self.last_used = monotonic()
        return {"id": self.token, "instrumentos": self.plugins, "protocolo": 9}

    def warm(self):
        if self.process and self.process.poll() is None:
            return
        self.close()
        try:
            script = Path(__file__).with_name("studio_live.py")
            self.process = subprocess.Popen([sys.executable, str(script)], stdin=subprocess.PIPE,
                                            stdout=subprocess.PIPE, encoding="utf-8", errors="replace",
                                            stderr=subprocess.DEVNULL if sys.stderr is None else None,
                                            creationflags=subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0)
            self.responses = Queue()
            Thread(target=self.receive, args=(self.process, self.responses), daemon=True).start()
            inventory = self.reply(75)
            if not inventory.startswith("READY "):
                raise OSError("El motor de audio no pudo iniciar.")
            self.plugins = inventory[6:].split("\t") if inventory[6:] else []
        except OSError as error:
            self.close()
            raise AudioError(503, "No se pudo iniciar el motor local.") from error

    def release(self):
        self.token = None
        try:
            self.forward("configure", 0, "[]")
        except AudioError:
            self.close()

    def matches(self, token):
        return self.token is not None and secrets.compare_digest(token, self.token)

    def send(self, token, data):
        self.expire()
        if self.token is None:
            raise AudioError(503, "El motor de audio está temporalmente sin conexión.")
        if not self.matches(token):
            raise AudioError(410, "Recuperando la sesión de audio.")
        if not isinstance(data, dict):
            raise AudioError(400, "La orden de audio no es válida.")
        action, channel, value = (data.get(k) for k in ("accion", "canal", "valor"))
        if (not isinstance(action, str) or action not in ACTIONS
                or type(channel) is not int or not 0 <= channel < 16
                or not isinstance(value, str) or len(value) > 14_000_000
                or any(c in value for c in "\t\r\n")):
            raise AudioError(400, "La orden de audio no es válida.")
        if action == "effects" and (len(value) > 1024 or not value.startswith("{")):
            raise AudioError(400, "La orden de efectos no es válida.")
        if action == "midi":
            if len(value) > 8192 or not re.fullmatch(r"[0-9]{1,3},[0-9]{1,3},[0-9]{1,3}(;[0-9]{1,3},[0-9]{1,3},[0-9]{1,3})*", value):
                raise AudioError(400, "El mensaje MIDI no es válido.")
            if any(status >> 4 not in (8, 9, 11, 14) or pitch > 127 or velocity > 127
                   for status, pitch, velocity in (map(int, item.split(",")) for item in value.split(";"))):
                raise AudioError(400, "El mensaje MIDI no es válido.")
        if action == "controls" and (len(value) > 16_384 or not value.startswith("[")):
            raise AudioError(400, "Los controles MIDI no son válidos.")
        if action == "bend-range" and not re.fullmatch(r"(?:[0-9]|1[0-9]|2[0-4])", value):
            raise AudioError(400, "El alcance de Pitch Bend no es válido.")
        if action in ("stage-status", "activate", "activate-patch") and not re.fullmatch(r"[0-9]{1,12}", value):
            raise AudioError(400, "La preparación del preset no es válida.")
        result = self.forward(action, channel, value)
        if action == "rescan":
            self.plugins = json.loads(result)
        elif action in ("inventory", "refresh-inventory"):
            self.plugins = json.loads(result)["instrumentos"]
        self.last_used = monotonic()
        return {"valor": result}

    def forward(self, action, channel, value):
        try:
            verb = "midi-queue" if action == "midi" else action
            self.process.stdin.write(f"{verb}\t{channel}\t{value}\n")
            self.process.stdin.flush()
            if action == "midi":
                return ""
            result = self.reply(75 if action in ("configure", "patch", "rescan") else 25)
        except OSError as error:
            self.close()
            raise AudioError(503, "Se perdió la comunicación con el motor de audio.") from error
        if not result.startswith("OK "):
            raise AudioError(422, result.removeprefix("ERROR "))
        return result[3:]

    def close(self):
        if self.process:
            if self.process.poll() is None:
                self.process.terminate()
                try:
                    self.process.wait(timeout=2)
                except subprocess.TimeoutExpired:
                    self.process.kill()
                    self.process.wait()
            try:
                self.process.stdin.close()
            except OSError:
                pass
            self.process.stdout.close()
        self.process = self.token = None


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    disable_nagle_algorithm = True

    def handle(self):
        try:
            super().handle()
        except (BrokenPipeError, ConnectionResetError):
            pass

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
        if status >= 400:
            self.send_header("Connection", "close")
            self.close_connection = True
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
                        engine.release()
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
        subprocess.run([str(python), "-m", "pip", "install", "pedalboard==0.9.26", "sounddevice==0.5.3"], check=True)
        return subprocess.call([str(python), __file__, site])

    if not (Path(__file__).with_name("studio_live.py").is_file()):
        parser.error("Extrae todos los archivos del motor en una misma carpeta.")
    if any(find_spec(name) is None for name in ("pedalboard", "numpy", "sounddevice")):
        parser.error("Ejecuta este comando con --instalar para preparar el motor.")

    with LocalServer(("127.0.0.1", PORT), Handler) as server:
        server.engine = Engine()
        server.origin = site
        def prepare():
            with server.engine.lock:
                try:
                    server.engine.warm()
                except AudioError:
                    pass

        Thread(target=prepare, daemon=True).start()
        print(f"Motor de RePiano listo para {site}. Studio se conectará automáticamente.", flush=True)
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

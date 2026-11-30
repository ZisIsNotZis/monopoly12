#!/usr/bin/env python3
"""Minimal CDP client over raw sockets (RFC6455 client side), stdlib only."""
import base64, json, os, socket, struct, time, urllib.request


class WS:
    def __init__(self, url):
        assert url.startswith("ws://")
        rest = url[len("ws://"):]
        hostport, path = rest.split("/", 1)
        path = "/" + path
        host, port = hostport.split(":")
        self.s = socket.create_connection((host, int(port)), timeout=30)
        key = base64.b64encode(os.urandom(16)).decode()
        req = (
            f"GET {path} HTTP/1.1\r\nHost: {hostport}\r\nUpgrade: websocket\r\n"
            f"Connection: Upgrade\r\nSec-WebSocket-Key: {key}\r\n"
            "Sec-WebSocket-Version: 13\r\n\r\n"
        )
        self.s.sendall(req.encode())
        buf = b""
        while b"\r\n\r\n" not in buf:
            buf += self.s.recv(4096)
        head, self.rest = buf.split(b"\r\n\r\n", 1)
        assert b"101" in head.split(b"\r\n")[0], head
        self.buf = self.rest

    def _recv_exact(self, n):
        out = b""
        while len(out) < n:
            if self.buf:
                take, self.buf = self.buf[:n - len(out)], self.buf[n - len(out):]
                out += take
                continue
            chunk = self.s.recv(65536)
            if not chunk:
                raise ConnectionError("closed")
            self.buf += chunk
        return out

    def send(self, payload: bytes):
        b1 = 0x81
        n = len(payload)
        if n < 126:
            hdr = struct.pack("!BB", b1, 0x80 | n)
        elif n < 65536:
            hdr = struct.pack("!BBH", b1, 0x80 | 126, n)
        else:
            hdr = struct.pack("!BBQ", b1, 0x80 | 127, n)
        mask = os.urandom(4)
        masked = bytes(c ^ mask[i % 4] for i, c in enumerate(payload))
        self.s.sendall(hdr + mask + masked)

    def recv(self):
        while True:
            b0, b1 = struct.unpack("!BB", self._recv_exact(2))
            op = b0 & 0x0F
            n = b1 & 0x7F
            if n == 126:
                n = struct.unpack("!H", self._recv_exact(2))[0]
            elif n == 127:
                n = struct.unpack("!Q", self._recv_exact(8))[0]
            if b1 & 0x80:
                mask = self._recv_exact(4)
                data = bytes(c ^ mask[i % 4] for i, c in enumerate(self._recv_exact(n)))
            else:
                data = self._recv_exact(n)
            if op == 0x8:
                raise ConnectionError("ws close")
            if op == 0x9:  # ping -> pong
                self.send_raw(0x8A, data)
                continue
            if op in (0x1, 0x2, 0x0):
                return data
            # ignore pong/other

    def send_raw(self, opcode, payload):
        n = len(payload)
        hdr = struct.pack("!BB", opcode, 0x80 | n) if n < 126 else struct.pack("!BBH", opcode, 0x80 | 126, n)
        mask = os.urandom(4)
        self.s.sendall(hdr + mask + bytes(c ^ mask[i % 4] for i, c in enumerate(payload)))


class Page:
    def __init__(self, port=9411, target_filter=None):
        targets = json.loads(urllib.request.urlopen(f"http://127.0.0.1:{port}/json/list").read())
        pages = [t for t in targets if t["type"] == "page"]
        if target_filter:
            pages = [p for p in pages if target_filter in (p.get("url") or "")] or pages
        self.target = pages[0]
        self.ws = WS(self.target["webSocketDebuggerUrl"])
        self.id = 0
        self.events = []
        self.console = []
        self.requests = []
        self.cmd("Runtime.enable")
        self.cmd("Page.enable")
        self.cmd("Network.enable")
        self.cmd("Log.enable")

    def cmd(self, method, **params):
        self.id += 1
        mid = self.id
        self.ws.send(json.dumps({"id": mid, "method": method, "params": params}).encode())
        while True:
            msg = json.loads(self.ws.recv())
            if msg.get("id") == mid:
                if "error" in msg:
                    raise RuntimeError(f"{method}: {msg['error']}")
                return msg.get("result", {})
            self._handle_event(msg)

    def _handle_event(self, msg):
        m = msg.get("method", "")
        if m == "Network.requestWillBeSent":
            self.requests.append(msg["params"]["request"]["url"])
        elif m == "Runtime.consoleAPICalled":
            self.console.append(("console", [str(a.get("value")) for a in msg["params"].get("args", [])]))
        elif m == "Log.entryAdded":
            self.console.append(("log", msg["params"]["entry"].get("text")))
        elif m == "Runtime.exceptionThrown":
            det = msg["params"].get("exceptionDetails") or {}
            self.console.append(("exception", str(det.get("text", det))[:400]))
        self.events.append(msg)

    def pump(self, seconds=0.2):
        """read any pending events without blocking long"""
        self.ws.s.settimeout(seconds)
        try:
            while True:
                msg = json.loads(self.ws.recv())
                self._handle_event(msg)
        except (socket.timeout, TimeoutError):
            pass
        finally:
            self.ws.s.settimeout(30)

    def eval(self, expr, await_promise=False):
        r = self.cmd("Runtime.evaluate", expression=expr, returnByValue=True, awaitPromise=await_promise)
        if "exceptionDetails" in r:
            raise RuntimeError(str(r["exceptionDetails"])[:600])
        return r["result"].get("value")

    def navigate(self, url):
        self.cmd("Page.navigate", url=url)
        time.sleep(0.4)
        self.pump(0.3)

    def metrics(self, w=360, h=640, dsf=2, mobile=True):
        self.cmd("Emulation.setDeviceMetricsOverride", width=w, height=h, deviceScaleFactor=dsf, mobile=mobile)
        self.cmd("Emulation.setTouchEmulationEnabled", enabled=True, maxTouchPoints=5, configuration="mobile")

    def click_at(self, x, y):
        for t in ("mousePressed", "mouseReleased"):
            self.cmd("Input.dispatchMouseEvent", type=t, x=x, y=y, button="left", clickCount=1, buttons=1)

    def shot(self, path):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        data = self.cmd("Page.captureScreenshot", format="png", captureBeyondViewport=False)["data"]
        with open(path, "wb") as f:
            f.write(base64.b64decode(data))
        return path

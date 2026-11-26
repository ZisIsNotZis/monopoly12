#!/usr/bin/env python3
"""最小回合的静态服务器。

只绑 127.0.0.1（不绑 0.0.0.0），零依赖、零构建：
    python game/serve.py [端口]
默认端口 8012，默认目录就是本文件所在的 game/。
"""
from __future__ import annotations

import os
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8012
HERE = os.path.dirname(os.path.abspath(__file__))


class Handler(SimpleHTTPRequestHandler):
    """禁缓存：改一行 JS 刷新就能看到，不会拿旧模块。"""

    def end_headers(self):
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()

    def log_message(self, fmt, *args):
        sys.stderr.write("%s %s\n" % (self.address_string(), fmt % args))


def main() -> int:
    handler = partial(Handler, directory=HERE)
    httpd = ThreadingHTTPServer(("127.0.0.1", PORT), handler)
    print(f"serving {HERE} at http://127.0.0.1:{PORT}/", flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

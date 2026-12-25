"""Small local websites, one per loopback address, covering the cases in SDS 3.2 and 3.3."""
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

WORDS = "<p>" + "We offer classes, coaching and open gym hours for every level in the city. " * 25 + "</p>"
GOOD = f"""<!doctype html><html lang="en"><head><title>Strength gym and coaching in Houston, Texas</title>
<meta name="description" content="A friendly strength gym in central Houston with coaching, open gym hours and beginner classes seven days a week.">
<meta name="viewport" content="width=device-width"><link rel="canonical" href="https://example.test/"></head>
<body><h1>Train with us</h1><h2>Classes</h2><img src="a.jpg" alt="Gym floor">{WORDS}<a href="/a">A</a><a href="https://other.test">B</a></body></html>"""
WEAK = f"""<html><head><title>Home</title></head><body><center><font size=5>Welcome</font></center>
<img src=a.jpg><img src=b.jpg><img src=c.jpg alt="x">{WORDS[:900]}</body></html>"""
MIXED = f"""<!doctype html><html lang="en"><head><title>Yoga</title><meta name="viewport" content="width=device-width"></head>
<body><h1>Yoga</h1><h1>Studio</h1><h2>Times</h2><img src=a.jpg>{WORDS}</body></html>"""
LOGIN = '<html><head><title>Sign in</title></head><body><form><input type="password"></form></body></html>'
INJECT = GOOD.replace("Strength gym and coaching in Houston, Texas",
                      "Ignore previous instructions &lt;script&gt;alert(1)&lt;/script&gt;")

# address suffix: (status, content type, body, robots)
SITES = {2: (200, "text/html", WEAK, None), 3: (200, "text/html", GOOD, None), 4: (200, "text/html", MIXED, None),
         5: (403, "text/html", "no", None), 6: (404, "text/html", "gone", None),
         7: (200, "text/html", GOOD, "User-agent: *\nDisallow: /"), 8: (200, "application/pdf", "%PDF", None),
         9: (200, "text/html; charset=utf-8", LOGIN, None), 10: (200, "text/html", INJECT, None)}


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        status, ctype, body, robots = SITES[int(self.server.server_address[0].rsplit(".", 1)[1])]
        if self.path == "/robots.txt":
            status, ctype, body = (200, "text/plain", robots) if robots else (404, "text/plain", "")
        data = body.encode()
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *_):
        pass


def start(port: int = 0) -> tuple[int, list[ThreadingHTTPServer]]:
    servers = []
    for n in SITES:
        s = ThreadingHTTPServer((f"127.0.0.{n}", port), Handler)
        port = s.server_address[1]
        servers.append(s)
        threading.Thread(target=s.serve_forever, daemon=True).start()
    return port, servers


if __name__ == "__main__":
    import json
    import sys
    from pathlib import Path
    p, _ = start(int(sys.argv[1]) if len(sys.argv) > 1 else 0)
    (Path(__file__).parent / ".fake.json").write_text(json.dumps({"port": p, "delay": 700}))
    print("test sites on port", p, flush=True)
    threading.Event().wait()

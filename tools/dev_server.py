"""Local preview with FAKE data (no Google needed).
Run: python tools/dev_server.py  ->  http://localhost:8018  (passcode: test)
Add ?slow=1 to the API to simulate a slow network, ?fail=1 to simulate an outage.
"""
import json
import random
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse, parse_qs

ROOT = Path(__file__).resolve().parent.parent
APP = ROOT / "app"
sys.path.insert(0, str(ROOT / "tools"))

FIRST = ["Juan", "Maria", "Jose", "Ana", "Pedro", "Liza", "Mark", "Rosa", "Carlo", "Nina", "Ma. Kristine Joy", "Jun", "Grace", "Ramon"]
LAST = ["Dela Cruz", "Santos", "Reyes", "Peña", "Bautista", "Gay-As", "Mendoza", "Flores", "Lim", "Cruz-Villanueva-Santiago III"]
REGIONS = ["FO I", "FO II", "FO III", "FO IV-A", "FO IV-B", "FO V", "FO VI", "FO VII", "NCR", "CAR", "Caraga", "BARMM", "NIR"]
DESIG = ["Project Development Officer II", "Social Welfare Officer III", "Administrative Officer IV",
         "GRS Focal/Cluster/Provincial GRS (POO) [Provincial Grievance Officer] and a very long designation that wraps"]

random.seed(18)
guests = []
for t in range(1, 32):
    sec = "DSWD Execom" if t == 1 else ("Regional Directors" if t < 6 else "Awardees")
    for s in range(1, 9):
        n = f"{random.choice(FIRST)} {chr(65 + random.randrange(26))}. {random.choice(LAST)}"
        g = {"id": len(guests), "n": n, "t": str(t), "s": str(s), "r": "" if t == 1 else random.choice(REGIONS),
             "d": random.choice(DESIG), "g": sec}
        guests.append(g)
guests[3]["n"] = "Rosa Luz - with Teresa Luz"
guests[20]["x"] = 1
guests[40]["n"] = guests[60]["n"] = "Davies K. Sample"
STATE = {"v": 1}


class H(SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=str(APP), **k)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_GET(self):
        u = urlparse(self.path)
        if u.path == "/config.js":
            return self._send("window.SEAT_API='/api';", "application/javascript")
        if u.path == "/api":
            q = parse_qs(u.query)
            if "fail" in q:
                self.send_response(500); self.end_headers(); return
            if q.get("key", [""])[0].lower() != "test":
                return self._send(json.dumps({"ok": False, "error": "bad_passcode"}), "application/json")
            if "bump" in q:  # simulate a seat change in the sheet
                guests[0]["s"] = str(int(guests[0]["s"]) % 8 + 1); STATE["v"] += 1
            body = {"ok": True, "v": str(STATE["v"]), "updated": "2026-12-10T10:00:00Z", "guests": guests}
            return self._send(json.dumps(body), "application/json")
        return super().do_GET()

    def _send(self, text, ctype):
        b = text.encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", ctype + "; charset=utf-8")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def log_message(self, *a):
        pass


if __name__ == "__main__":
    print("http://localhost:8018  (passcode: test)")
    ThreadingHTTPServer(("127.0.0.1", 8018), H).serve_forever()

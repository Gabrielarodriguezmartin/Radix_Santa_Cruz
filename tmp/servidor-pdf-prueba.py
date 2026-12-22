from http.server import SimpleHTTPRequestHandler, HTTPServer
from pathlib import Path
class Handler(SimpleHTTPRequestHandler):
 def do_POST(self):
  if self.path!='/captura-pdf': self.send_error(404);return
  data=self.rfile.read(int(self.headers['Content-Length']))
  Path('tmp/van-plan-generado.pdf').write_bytes(data)
  self.send_response(200);self.end_headers();self.wfile.write(b'ok')
HTTPServer(('127.0.0.1',8766),Handler).serve_forever()

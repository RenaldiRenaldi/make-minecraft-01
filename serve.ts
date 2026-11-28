// A static server for game/, small on purpose (Node 22+, standard library only):
//
//   node serve.ts            → http://localhost:8080
//   node serve.ts --port 9000
//
// It answers GET and HEAD, knows the handful of MIME types a browser build needs, and refuses to
// hand out anything outside game/. There is no hot reload, no directory listing and no cleverness.
import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const DOCROOT = resolve(fileURLToPath(new URL('./game', import.meta.url)));

const MIME = new Map<string, string>([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.mjs', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.gif', 'image/gif'],
  ['.webp', 'image/webp'],
  ['.svg', 'image/svg+xml'],
  ['.ico', 'image/x-icon'],
  ['.woff2', 'font/woff2'],
  ['.glb', 'model/gltf-binary'],
  ['.gltf', 'model/gltf+json'],
  ['.bin', 'application/octet-stream'],
  ['.wasm', 'application/wasm'],
  ['.wav', 'audio/wav'],
  ['.mp3', 'audio/mpeg'],
  ['.ogg', 'audio/ogg'],
  ['.txt', 'text/plain; charset=utf-8'],
]);

function portFrom(args: string[]): number {
  const flag = args.indexOf('--port');
  const asked = flag === -1 ? 8080 : Number(args[flag + 1]);
  return Number.isInteger(asked) && asked > 0 && asked < 65536 ? asked : 8080;
}

const port = portFrom(process.argv.slice(2));

/** Short, plain error bodies; a browser game has no use for a styled 404 page. */
function fail(response: import('node:http').ServerResponse, status: number, note: string): void {
  response.writeHead(status).end(note);
}

/** Resolve a request path to a file, or to the status the request deserves. */
function lookup(pathname: string): { file: string } | { status: 403 | 404 } {
  const candidate = resolve(join(DOCROOT, normalize(pathname)));
  // Only paths that stay inside game/ are served; anything climbing out is refused.
  if (candidate !== DOCROOT && !candidate.startsWith(DOCROOT + sep)) return { status: 403 };
  try {
    return statSync(candidate).isFile() ? { file: candidate } : { status: 404 };
  } catch {
    return { status: 404 };
  }
}

createServer((request, response) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { allow: 'GET, HEAD' }).end('method not allowed');
    return;
  }

  const url = new URL(request.url ?? '/', 'http://localhost');
  let pathname: string;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    fail(response, 400, 'bad request');
    return;
  }
  if (pathname.endsWith('/')) pathname += 'index.html';

  const found = lookup(pathname);
  if ('status' in found) {
    fail(response, found.status, found.status === 403 ? 'forbidden' : 'not found');
    return;
  }
  const { file } = found;

  const size = statSync(file).size;
  response.writeHead(200, {
    'content-type': MIME.get(extname(file).toLowerCase()) ?? 'application/octet-stream',
    'content-length': size,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  if (request.method === 'HEAD') {
    response.end();
    return;
  }

  // If the file vanishes between stat and read, end the response instead of leaving the browser
  // waiting on a socket that will never speak again.
  const stream = createReadStream(file);
  stream.on('error', () => response.destroy());
  stream.pipe(response);
}).listen(port, '127.0.0.1', () => {
  console.log(`game/ is on http://localhost:${port}`);
}).on('error', (error: Error & { code?: string }) => {
  // A busy port would otherwise be an unhandled event with nothing useful to say.
  console.error(error.code === 'EADDRINUSE'
    ? `port ${port} is already taken — stop that server, or run: node serve.ts --port ${port + 1}`
    : `serve.ts could not start: ${error.message}`);
  process.exitCode = 1;
});

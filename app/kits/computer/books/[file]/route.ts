import { readFile } from "node:fs/promises";
import path from "node:path";

// Serves the student books (docs/books/*.js) that docs/computer.html loads as "books/<name>.js".
// Access is gated by the proxy: /kits is a protected route.
const BOOKS = ["shared.js", "mech.js", "rover.js", "launch.js", "syntax.js", "apex.js"];

export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  if (!BOOKS.includes(file)) return new Response("Not found", { status: 404 });
  const js = await readFile(path.join(process.cwd(), "docs", "books", file), "utf8");
  return new Response(js, {
    headers: {
      "Content-Type": "text/javascript; charset=utf-8",
      "Cache-Control": "private, max-age=600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

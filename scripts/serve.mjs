#!/usr/bin/env node
// Tiny static server for frontend/ (no dependencies). Usage: npm run serve
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";

const root = new URL("../frontend/", import.meta.url).pathname;
const types = { ".html": "text/html", ".json": "application/json", ".js": "text/javascript", ".css": "text/css" };
const port = process.env.PORT || 8080;

createServer(async (req, res) => {
  const path = req.url === "/" ? "index.html" : req.url.slice(1);
  try {
    const body = await readFile(join(root, path));
    res.writeHead(200, { "content-type": types[extname(path)] || "text/plain" });
    res.end(body);
  } catch {
    res.writeHead(404); res.end("not found");
  }
}).listen(port, () => console.log(`RemitVoucher demo at http://localhost:${port}`));

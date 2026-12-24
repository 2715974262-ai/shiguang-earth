import fs from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..",import.meta.url));
const source = path.join(root,"web");
const assetTypes = {".html":"text/html; charset=utf-8",".css":"text/css; charset=utf-8",
  ".js":"text/javascript; charset=utf-8",".ttf":"font/ttf",".txt":"text/plain; charset=utf-8",".webp":"image/webp",".png":"image/png",".jpg":"image/jpeg",".jpeg":"image/jpeg"};
const assets = Object.create(null);

function addAsset(relativePath) {
  const file = path.join(source,relativePath);
  const contentType = assetTypes[path.extname(file)];
  if (!contentType || !fs.statSync(file).isFile()) throw Error("Unsupported website asset: " + relativePath);
  const bytes = fs.readFileSync(file);
  const etag = '"' + createHash("sha256").update(bytes).digest("hex") + '"';
  assets["/"+relativePath.replaceAll("\\","/")] = [contentType,etag,gzipSync(bytes,{level:9}).toString("base64")];
}

for (const entry of fs.readdirSync(source,{withFileTypes:true})) {
  if (entry.isFile()) addAsset(entry.name);
  else if (entry.isDirectory() && ["fonts","demo-photos"].includes(entry.name)) {
    for (const file of fs.readdirSync(path.join(source,entry.name))) addAsset(path.join(entry.name,file));
  } else throw Error("Unexpected asset directory: " + entry.name);
}

const output = path.join(root,"dist","server");
fs.mkdirSync(output,{recursive:true});
fs.writeFileSync(path.join(output,"index.js"),fs.readFileSync(path.join(root,"worker","index.mjs"),"utf8")
  + "\nconst assets = " + JSON.stringify(assets) + ";\n");
fs.writeFileSync(path.join(output,"wrangler.json"),JSON.stringify({
  main:"index.js",compatibility_date:"2026-08-04",compatibility_flags:["nodejs_compat"]
},null,2)+"\n");
console.log("Built the travel site with " + Object.keys(assets).length + " assets.");


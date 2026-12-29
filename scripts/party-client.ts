import { build } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
// 单独打包离线 H5 并以内容摘要标记缓存。 / Bundle the standalone H5 and version its cache.
export async function buildPartyClient():Promise<void>{
  await build({entryPoints:['src/party/app.ts'],bundle:true,format:'esm',platform:'browser',target:'es2022',outfile:'public/party/party.js',minify:true});
  const template=await readFile('src/party/sw-template.js','utf8');
  const hash=createHash('sha256');
  for(const path of ['public/party/index.html','public/party/style.css','public/party/party.js','src/party/sw-template.js'])hash.update(await readFile(path));
  await writeFile('public/party/sw.js',template.replace('BUILD_VERSION',hash.digest('hex').slice(0,16)));
}

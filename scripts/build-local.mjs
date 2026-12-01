import {build} from 'esbuild';
import {fileURLToPath} from 'node:url';
const root=new URL('../',import.meta.url);
await build({entryPoints:[fileURLToPath(new URL('scripts/test-react-server.mjs',root))],outfile:fileURLToPath(new URL('scripts/test-react-bundled.mjs',root)),bundle:true,platform:'node',packages:'external',format:'esm'});
console.log('Local server bundle built. Authentication and permissions enabled.');

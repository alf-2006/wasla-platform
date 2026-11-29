import { fileURLToPath } from 'node:url';
import { rolldown } from '../../frontend/node_modules/rolldown/dist/index.mjs';

// Compile the actual module, including extensionless Vite imports and JSON.
// No production logic is replaced or duplicated by this test helper.
export async function loadTs(url) {
  const bundle = await rolldown({ input: fileURLToPath(url), platform: 'node' });
  try {
    // inlineDynamicImports: ملفات بتتحمّل ديناميكياً (زي قاموس الترجمة) تتحط في نفس الحزمة
    const { output } = await bundle.generate({ format: 'esm', inlineDynamicImports: true });
    const entry = output.find((item) => item.type === 'chunk' && item.isEntry);
    if (!entry) throw new Error(`No entry chunk for ${url}`);
    return await import(`data:text/javascript;base64,${Buffer.from(entry.code).toString('base64')}`);
  } finally {
    await bundle.close();
  }
}

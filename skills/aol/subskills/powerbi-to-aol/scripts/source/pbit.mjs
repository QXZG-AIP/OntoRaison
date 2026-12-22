import fs from 'node:fs';
import { unzipSync } from 'fflate';
import { parseBimObject } from './bim.mjs';

function decodeUtf16LeJson(bytes) {
  let str = Buffer.from(bytes).toString('utf16le');
  if (str.charCodeAt(0) === 0xfeff) str = str.slice(1);
  return JSON.parse(str);
}

export function extractPbit(pbitPath) {
  const buf = fs.readFileSync(pbitPath);
  const files = unzipSync(new Uint8Array(buf));
  const schemaBytes = files['DataModelSchema'];
  if (!schemaBytes) {
    throw new Error(`PBIT file ${pbitPath} does not contain DataModelSchema`);
  }
  const bim = decodeUtf16LeJson(schemaBytes);
  const model = parseBimObject(bim, 'pbit');

  const layoutBytes = files['Report/Layout'];
  if (layoutBytes) {
    try {
      const layout = decodeUtf16LeJson(layoutBytes);
      const pages = (layout.sections || []).map((s) => ({
        id: s.name,
        displayName: s.displayName || s.name,
        visuals: (s.visualContainers || []).map((vc) => {
          let cfg = {};
          try { cfg = JSON.parse(vc.config || '{}'); } catch { /* ignore */ }
          return {
            id: cfg.name || '',
            type: cfg.singleVisual?.visualType || 'unknown',
            fields: [],
          };
        }),
      }));
      model.report = { pages, fieldUsages: [] };
    } catch {
      // Layout is optional
    }
  }
  return model;
}

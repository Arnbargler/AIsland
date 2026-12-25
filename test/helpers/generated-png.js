import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
export {decodeGeneratedPng} from '../../tools/textures.js';

// Compare dimensions and exact decoded pixels, not the deflate byte stream.
// A digest assertion also avoids dumping megabytes of binary diff on failure.
export function assertSamePixels(actual,expected,label){
  assert.equal(actual.width,expected.width,label+' width');
  assert.equal(actual.height,expected.height,label+' height');
  assert.equal(actual.data.length,expected.data.length,label+' pixel count');
  const hash=image=>createHash('sha256').update(image.data).digest('hex');
  assert.equal(hash(actual),hash(expected),label+' decoded RGB SHA-256');
}

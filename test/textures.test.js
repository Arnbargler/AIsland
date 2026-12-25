import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {decodeGeneratedPng,assertSamePixels} from './helpers/generated-png.js';
import {buildTextures, generateTile, packAtlas, validateRecipes, encodePng} from '../tools/textures.js';

const recipes=JSON.parse(readFileSync(new URL('../tools/texture-recipes.json',import.meta.url),'utf8'));
const px=(image,x,y)=>[...image.data.subarray((y*image.width+x)*3,(y*image.width+x)*3+3)];

test('street material recipes have stable IDs, metre dimensions and compatible brick bonds',()=>{
  assert.equal(validateRecipes(recipes),recipes);
  const bad=structuredClone(recipes);bad.materials[1].tileMeters[1]=1.5;
  assert.throws(()=>validateRecipes(bad),/even number of rows/);
  const duplicate=structuredClone(recipes);duplicate.materials[1].id=duplicate.materials[0].id;
  assert.throws(()=>validateRecipes(duplicate),/material/);
  const collision=structuredClone(recipes);collision.materials[0].id='preview';
  assert.throws(()=>validateRecipes(collision),/material/);
});

test('seeded material generation is reproducible and varies with the seed',()=>{
  for(const m of recipes.materials){
    const a=generateTile(m,64,42),b=generateTile(m,64,42),c=generateTile(m,64,43);
    assert.deepEqual(a.data,b.data);
    assert.notDeepEqual(a.data,c.data);
    assert.equal(a.width,64);assert.equal(a.height,64);assert.equal(a.data.length,64*64*3);
  }
});

test('texture atlas copies original texels and wraps each tile into its own gutters',()=>{
  const tiles=recipes.materials.map(m=>({id:m.id,image:generateTile(m,64,42)}));
  const a=packAtlas(tiles,8);
  for(const [i,r] of a.regions.entries()){
    const src=tiles[i].image;
    for(let y=-8;y<72;y++)for(let x=-8;x<72;x++){
      assert.deepEqual(px(a.image,r.x+x,r.y+y),px(src,((x%64)+64)%64,((y%64)+64)%64));
    }
  }
});

test('PNG encoder produces lossless RGB scanlines',()=>{
  const image=generateTile(recipes.materials[0],64,42);
  assertSamePixels(decodeGeneratedPng(encodePng(image)),image,'PNG encoder');
});

test('checked-in original street textures, atlas and preview regenerate from the recipe',()=>{
  const result=buildTextures(recipes);
  const folder=new URL('../assets/textures/street/',import.meta.url);
  for(const [name,expected] of result.files){
    const actual=readFileSync(new URL(name,folder));
    // Compare decoded pixels, not deflate bytes: Node/zlib versions may use
    // different lossless compression layouts for the same art.
    if(name.endsWith('.png'))assertSamePixels(decodeGeneratedPng(actual),decodeGeneratedPng(expected),name+' regeneration mismatch');
    else assert.deepEqual(actual,Buffer.from(expected),name+' regeneration mismatch');
  }
  for(const m of result.manifest.materials){
    assert.equal(m.rgbSha256,createHash('sha256').update(decodeGeneratedPng(result.files.get(m.file)).data).digest('hex'));
    assert.deepEqual(m.tileMeters,[1.6,1.6]);
  }
  assert.equal(result.manifest.atlas.width,576);assert.equal(result.manifest.atlas.height,576);
});

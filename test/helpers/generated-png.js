import assert from 'node:assert/strict';
import {inflateSync} from 'node:zlib';
import {createHash} from 'node:crypto';

// The original PNG generator uses RGB8, sRGB and Sub-filter rows.
export function decodeGeneratedPng(file){
  assert.deepEqual([...file.subarray(0,8)],[137,80,78,71,13,10,26,10]);
  let pos=8,parts=[],width,height,srgb=false;
  while(pos<file.length){
    const n=file.readUInt32BE(pos),type=file.toString('ascii',pos+4,pos+8),data=file.subarray(pos+8,pos+8+n);
    if(type==='IHDR'){width=data.readUInt32BE(0);height=data.readUInt32BE(4);assert.equal(data[8],8);assert.equal(data[9],2);}
    if(type==='sRGB')srgb=true;
    if(type==='IDAT')parts.push(data);
    pos+=12+n;
  }
  assert.ok(srgb);const raw=inflateSync(Buffer.concat(parts)),stride=width*3,decoded=Buffer.alloc(width*height*3);
  assert.equal(raw.length,(stride+1)*height);
  for(let y=0;y<height;y++){
    assert.equal(raw[y*(stride+1)],1);
    for(let x=0;x<stride;x++)decoded[y*stride+x]=(raw[y*(stride+1)+x+1]+(x>=3?decoded[y*stride+x-3]:0))&255;
  }
  return {width,height,data:decoded};
}

// Compare dimensions and exact decoded pixels, not the deflate byte stream.
// A digest assertion also avoids dumping megabytes of binary diff on failure.
export function assertSamePixels(actual,expected,label){
  assert.equal(actual.width,expected.width,label+' width');
  assert.equal(actual.height,expected.height,label+' height');
  assert.equal(actual.data.length,expected.data.length,label+' pixel count');
  const hash=image=>createHash('sha256').update(image.data).digest('hex');
  assert.equal(hash(actual),hash(expected),label+' decoded RGB SHA-256');
}

import test from 'node:test';
import assert from 'node:assert/strict';
import {plantGeometry} from '../src/client/garden-plants.js';

test('garden templates fit at any yaw, stay within their triangle budgets and batch reproducibly',()=>{
  for(const [kind,budget] of Object.entries({tree:350,shrub:100,flowers:120})){
    for(let variant=0;variant<4;variant++){
      const template=plantGeometry(kind,variant),repeat=plantGeometry(kind,variant);
      const {position,normal,color}=template.attributes;
      assert.equal(template.index,null);
      assert.ok(position.count%3===0&&position.count<=budget*3);
      for(const name of ['position','normal','color']){
        const attr=template.attributes[name];
        assert.equal(attr.itemSize,3);
        assert.equal(attr.count,position.count);
        assert.deepEqual(attr.array,repeat.attributes[name].array);
      }
      template.computeBoundingBox();
      assert.equal(template.boundingBox.min.y,0);
      assert.equal(template.boundingBox.max.y,1);
      assert.ok(color.array.every(c=>c>=0&&c<=1));
      for(let i=0;i<position.count;i++){
        const radius=Math.hypot(position.getX(i),position.getZ(i));
        assert.ok(radius<=.5);
        // At minimum tree height the fork clears a 1.65 m walker.
        if(kind==='tree'&&position.getY(i)<=.550001)assert.ok(radius<=.065);
        assert.ok(Math.abs(Math.hypot(normal.getX(i),normal.getY(i),normal.getZ(i))-1)<1e-5);
      }
    }
  }
});

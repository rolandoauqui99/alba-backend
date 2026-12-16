import test from 'node:test';
import assert from 'node:assert/strict';
import {RgbColor,ColorPalette,CsiColorAdapter} from '../dist/index.js';

test('common value object normalizes every supported RGB notation',()=>{
 for(const input of [' YELLOW ','amarillo','#ff0','#ffff00','rgb(255, 255, 0)',[255,255,0],{r:255,g:255,b:0}]){
  const color=RgbColor.from(input);assert.equal(color.toHex(),'#ffff00');assert.ok(Object.isFrozen(color));
 }
 for(const invalid of ['#yellow','constructor','grren','rgb(256,0,0)',[0,0],{r:1.5,g:0,b:0}])assert.throws(()=>RgbColor.from(invalid));
});
test('palette registry and custom palettes cycle without destination assumptions',()=>{
 const palette=ColorPalette.from(['red',{r:0,g:0,b:255}]);
 assert.equal(palette.at(2).toHex(),'#ff0000');
 assert.equal(RgbColor.from({palette:'categorical',index:7}).toHex(),'#ffff00');
 assert.equal(ColorPalette.from('pastel').length,6);
 for(const invalid of ['constructor',[],['bad']])assert.throws(()=>ColorPalette.from(invalid));
 assert.throws(()=>palette.at(-1));
 assert.equal(ColorPalette.from([{palette:'categorical',index:0}]).at(0).toHex(),'#ff0000');
});
test('CSI strategy preserves legacy numbers and converts common palette references',()=>{
 const adapter=new CsiColorAdapter();
 assert.equal(adapter.resolve('blue'),0xff0000);
 assert.equal(adapter.resolve({palette:'categorical',index:0}),255);
 assert.equal(adapter.resolve(-1),-1);
 assert.equal(adapter.resolve(0x123456),0x123456);
 assert.throws(()=>adapter.resolve(-2));
});

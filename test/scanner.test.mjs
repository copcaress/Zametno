import {test} from 'node:test';
import assert from 'node:assert/strict';
import {extractWidths,planWidths,heightFor} from '../scanner.mjs';

test('width media features, range syntax, decimal and rem; no device-width or height',()=>{
 assert.deepEqual(extractWidths(['(min-width: 768px)','(max-width: 47.99em)','(40rem <= width < 64rem)','(max-height: 800px)','(min-device-width: 900px)','(min-width: 1100px)' ]),[640,767.84,768,1024,1100]);
});
test('tests immediately below and above breakpoints, no duplicates, in range',()=>{
 const p=planWidths({breakpoints:[768,767.98],min:760,max:775,custom:[768,772]});assert.deepEqual(p.widths.map(x=>x.width),[760,766,767,768,769,772,775]);assert.ok(p.widths.find(x=>x.width===768).labels.includes('custom'));
});
test('single width and maximum scan budget are explicit',()=>{
 assert.deepEqual(planWidths({min:768,max:768}).widths.map(x=>x.width),[768]);const p=planWidths({breakpoints:Array.from({length:120},(_,i)=>320+i*8)});assert.equal(p.widths.length,60);assert.ok(p.truncated>0);assert.ok(heightFor(390)>390);
});

test('optional dense sweep covers widths without media queries',()=>{const p=planWidths({min:320,max:500,auto:false,step:64});assert.ok(p.widths.some(x=>x.width===384));assert.ok(p.widths.some(x=>x.width===448));});

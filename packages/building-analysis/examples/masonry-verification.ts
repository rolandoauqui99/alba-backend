import {createMasonryVerificationEngine} from '@app-alba/structural-core';
// Any consistent system. Here: lengths m, forces tonf, strength tonf/m².
const engine=createMasonryVerificationEngine();
const walls=[{id:'w1',tag:'M1X',direction:'x' as const,length:4,thickness:.15}];
const result=engine.verify({
 levels:[{id:'N1',clearHeight:2.6,walls}],
 loads:[{wallId:'w1',levelId:'N1',deadLoad:10,liveLoad:5,tributaryArea:20}],
 fm:500,
 density:{floorArea:100,stories:1,zoneFactor:.45,useFactor:1,soilFactor:1},
});
console.log('Axial:',result.axial[0]);
console.log('Densidad:',result.density);

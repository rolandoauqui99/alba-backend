import type {ProjectDocument} from '../ProjectDocument.js';
import {currentJobRecords} from '../jobs.js';
import {planObjects,sameTag} from '../geometry.js';
import {tributaryEntityRef} from './ProjectEditor.js';
import type {EntityRef} from './EditorContracts.js';

/** Relations refer to current computed entities; selecting them never edits their geometry. */
function tributaryRecord(document:ProjectDocument){const jobs=currentJobRecords(document);return jobs.verification??jobs.metering;}

/** The supports of the areas now calculated, in their order. */
export function tributarySupportTags(document:ProjectDocument):readonly string[]{return tributaryRecord(document)?.data.plan?.tributary?.map(cell=>cell.supportTag)??[];}

export function tributaryRefsForWall(document:ProjectDocument,handle:string):readonly EntityRef[]{
 const wall=planObjects(document.settings).find(object=>object.handle===handle&&object.category==='wall'&&!object.excluded);
 if(!wall)return [];
 const record=tributaryRecord(document);
 return record?.data.plan?.tributary?.flatMap((cell,index)=>sameTag(cell.supportTag,wall.name)?[tributaryEntityRef(record.runId,index)]:[])??[];
}

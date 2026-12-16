import type {InputSection,ProjectSettings} from './ProjectDocument.js';

/** Modal-local edits. No project revisions or results change before confirmation. */
export class SettingsDraft {
  private current:ProjectSettings;
  private readonly changed=new Map<InputSection,Set<keyof ProjectSettings>>();
  constructor(readonly base:ProjectSettings){this.current=base;}
  get settings():ProjectSettings{return this.current;}
  update(section:InputSection,patch:(settings:ProjectSettings)=>ProjectSettings):void {
    const next=patch(this.current);
    const keys=this.changed.get(section)??new Set<keyof ProjectSettings>();
    // A key taken away is a change too: an option back to its default is one left out.
    for(const key of new Set([...Object.keys(next),...Object.keys(this.current)]) as Set<keyof ProjectSettings>) if(next[key]!==this.current[key]) keys.add(key);
    this.changed.set(section,keys);
    this.current=next;
  }
  transaction():{base:ProjectSettings;next:ProjectSettings;sections:InputSection[]} {
    // Settings are persisted JSON data. Compare only edited fields, once on acceptance.
    const sections=[...this.changed].filter(([,keys])=>[...keys].some(key=>JSON.stringify(this.base[key])!==JSON.stringify(this.current[key]))).map(([section])=>section);
    return {base:this.base,next:this.current,sections};
  }
}

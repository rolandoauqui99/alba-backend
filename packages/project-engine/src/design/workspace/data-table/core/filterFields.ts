import type {FilterDefinition} from './filterEngine.js';
/** UI boundary for any numeric presentation, including percentages and user-selected units. */
export interface FilterInputAdapter {toValue(value:number):number;fromValue(value:number):number}
export interface FilterDescriptor extends FilterDefinition {
  choices:readonly {value:string|number|boolean;label:string}[];
  input?:FilterInputAdapter;
}

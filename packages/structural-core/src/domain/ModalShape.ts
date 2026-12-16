/** Raw eigenvectors, independent of load cases and display amplification. */
export interface ModalShape {
 mode:number;eigenvalue:number;period:number;frequency:number;
 nodes:readonly {nodeId:string;ux:number;uy:number;uz:number;rx:number;ry:number;rz:number}[];
 levels:readonly {levelId:string;ux:number;uy:number;rz:number}[];
}

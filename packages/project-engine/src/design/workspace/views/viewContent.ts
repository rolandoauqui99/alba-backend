// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ComponentType<P = any> = (props: P) => unknown;
import type { SolidEntity } from '../../project/editor/sceneTypes.js';
import type { ProjectDocument } from '../../project/ProjectDocument.js';

/**
 * What a view of the model shows besides the model, whatever draws it: the plan and the 3D views know only these
 * shapes, never what is shown through them. Each content is registered once in viewContents.
 */

/** Drawn over the plan of a storey, in its coordinates; the size of a screen pixel keeps texts and marks readable. */
export interface PlanOverlayProps { levelId: string | undefined; pixel: number }
/** The solids that stand, in 3D, in place of those of the model with the same id; none while there is nothing to show. */
export type SolidReplacement = (document: ProjectDocument) => readonly SolidEntity[] | undefined;

export interface ViewContent {
  id: string;
  /** As the list of new views names it. */
  label: string;
  /** The model beneath it, by category; absent, all of it. */
  categories?: readonly string[];
  /** Only to look at: the plan is edited in its own views. */
  readOnly?: boolean;
  plan?: ComponentType<PlanOverlayProps>;
  solids?: SolidReplacement;
}

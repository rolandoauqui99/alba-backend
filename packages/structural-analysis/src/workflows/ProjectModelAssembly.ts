import type { SpatialStructuralModel, SpatialWideColumnAnalysisInput } from '@app-alba/structural-core/domain/types';
import { SpatialShellModelAssembler } from '@app-alba/structural-core/assembly/SpatialShellModelAssembler';
import { SpatialWideColumnModelAssembler } from '@app-alba/structural-core/assembly/SpatialWideColumnModelAssembler';
import { withWallSectionPolicy } from '@app-alba/structural-core/geometry/WallSectionPolicy';
import type { ProjectModelingConfiguration } from '@app-alba/structural-core/workflows/ProjectModelingConfiguration';
import { shellEdgeColumns, type SourceColumn } from '../sources/AutoCadSpatialModelSource.js';

/** The largest side of a wall's shells when the project does not say, m. */
export const DEFAULT_SHELL_MESH = 0.5;

/** The walls as shells in one mesh, the confinement columns as drawn at their edges. */
export function assembleShellModel(input: SpatialWideColumnAnalysisInput, columns: readonly SourceColumn[], modeling: ProjectModelingConfiguration): SpatialStructuralModel {
  if (input.stairs?.length) throw new Error('Las escaleras del modelo aún no se combinan con muros de shells: usa pórtico equivalente o deja la escalera solo como carga.');
  return new SpatialShellModelAssembler().assemble(input, { target: modeling.shellMeshSize ?? DEFAULT_SHELL_MESH, columns: shellEdgeColumns(columns) });
}

/** The model of the walls the project asks for: equivalent piers with their section policy, or shells. */
export function assembleProjectModel(input: SpatialWideColumnAnalysisInput, columns: readonly SourceColumn[], modeling: ProjectModelingConfiguration): SpatialStructuralModel {
  return modeling.wallRepresentation === 'shell' ? assembleShellModel(input, columns, modeling)
    : withWallSectionPolicy(new SpatialWideColumnModelAssembler().assemble(input), modeling.wallSections);
}

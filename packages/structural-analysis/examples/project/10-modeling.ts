import type { ProjectModelingConfiguration } from '../../dist/index.js';

/** Shared choices: reports, section drawings, ETABS, SAP2000 and OpenSees. */
export const modeling: ProjectModelingConfiguration = {
  rigidArmMode:'stiffness',
  wallSections:{
    inPlaneShearArea:"gross",
    additional:{outOfPlaneShearArea:'effective',torsion:'residual',radiiOfGyration:true,
      elasticSectionModuli:false,plasticSectionModuli:false},
  },
};

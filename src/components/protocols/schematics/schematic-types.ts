import type { ReactNode } from 'react';

export type ProtocolSchematicId =
  | 'hemocytometer-grid'
  | 'organoid-dome-chip'
  | 'seahorse-mito-stress'
  | 'autophagy-tandem-lc3'
  | 'mihc-tsa-cycle'
  | 'wb-transfer-sandwich'
  | 'spr-bli-sensorgram'
  | 'protac-ternary-cycle'
  | 'density-gradient-layers'
  | 'annexin-pi-quadrants'
  | 'trizol-three-phase'
  | 'aav-iodixanol-gradient'
  | 'lnp-microfluidic-mixing'
  | 'spatial-visium-capture'
  | 'perturb-seq-ddpcr'
  | 'mouse-dosing-routes'
  | 'stereotaxic-patch-clamp'
  | 'zebrafish-one-cell-injection'
  | 'drosophila-gal4-uas'
  | 'plant-protoplast-agro';

export type ProtocolSchematicEntry = {
  id: ProtocolSchematicId;
  title: string;
  subtitle: string;
  caption: string;
  renderSvg: () => ReactNode;
};

/** Maps protocol IDs to their dedicated high-precision vector scientific schematic. */
export const PROTOCOL_TO_SCHEMATIC_ID: Readonly<Record<string, ProtocolSchematicId>> = {
  // Group A: Cell, Organoid, Metabolism & mIHC
  'hemocytometer-trypan-blue-counting': 'hemocytometer-grid',
  'cell-cultivation': 'hemocytometer-grid',
  'suspension-cell-culture': 'hemocytometer-grid',
  'spheroid-3d-organoid-culture': 'organoid-dome-chip',
  'organoid-pdo-coculture': 'organoid-dome-chip',
  'organ-on-a-chip-teer': 'organoid-dome-chip',
  'seahorse-xf-ocr-ecar': 'seahorse-mito-stress',
  'autophagy-flux-assay': 'autophagy-tandem-lc3',
  'multiplex-ihc-tsa': 'mihc-tsa-cycle',
  ihc: 'mihc-tsa-cycle',
  immunofluorescence: 'mihc-tsa-cycle',

  // Group B: Western, SPR/BLI, PROTAC, Density Gradient & Flow Apoptosis
  'western-blot': 'wb-transfer-sandwich',
  'phospho-western-blot': 'wb-transfer-sandwich',
  'native-page-blue-native': 'wb-transfer-sandwich',
  'spr-biacore-kinetics': 'spr-bli-sensorgram',
  'bli-octet-kinetics': 'spr-bli-sensorgram',
  'protac-molecular-glue-degradation': 'protac-ternary-cycle',
  'immune-cell-isolation': 'density-gradient-layers',
  'exosome-isolation': 'density-gradient-layers',
  'solid-tissue-enzymatic-dissociation': 'density-gradient-layers',
  'annexin-v-apoptosis': 'annexin-pi-quadrants',
  'flow-cytometry': 'annexin-pi-quadrants',
  'intracellular-cytokine-staining-ics': 'annexin-pi-quadrants',
  'cell-cycle-pi-flow': 'annexin-pi-quadrants',

  // Group C: TRIzol, rAAV/Viral, LNP, Spatial & Perturb-seq/ddPCR
  'trizol-total-rna-extraction': 'trizol-three-phase',
  'mirna-extraction': 'trizol-three-phase',
  'aav-packaging-purification-titer': 'aav-iodixanol-gradient',
  'lentivirus-concentration-functional-titer': 'aav-iodixanol-gradient',
  'adenovirus-ad5-packaging-tcid50': 'aav-iodixanol-gradient',
  'lnp-mrna-encapsulation-qc': 'lnp-microfluidic-mixing',
  'ivt-modified-mrna-synthesis': 'lnp-microfluidic-mixing',
  'spatial-transcriptomics-visium-ish': 'spatial-visium-capture',
  'single-nuclei-isolation-snrnaseq': 'spatial-visium-capture',
  'single-cell-rna-seq': 'spatial-visium-capture',
  'cite-seq-cell-hashing': 'spatial-visium-capture',
  'perturb-seq-single-cell-crispr': 'perturb-seq-ddpcr',
  'ddpcr-crispr-diagnostics': 'perturb-seq-ddpcr',
  'cut-and-tag-assay': 'perturb-seq-ddpcr',
  'cfdna-ctdna-liquid-biopsy': 'perturb-seq-ddpcr',
  'base-editing-prime-editing': 'perturb-seq-ddpcr',

  // Group D: Rodent, Stereotaxic/Patch Clamp, Zebrafish, Drosophila & Plant
  'rodent-dosing-routes': 'mouse-dosing-routes',
  'rodent-blood-collection-processing': 'mouse-dosing-routes',
  'rodent-tumor-xenograft-syngeneic': 'mouse-dosing-routes',
  'mouse-stereotaxic-brain-injection': 'stereotaxic-patch-clamp',
  'brain-slice-whole-cell-patch-clamp': 'stereotaxic-patch-clamp',
  'rodent-anesthesia-transcardial-perfusion': 'stereotaxic-patch-clamp',
  'zebrafish-embryo-microinjection': 'zebrafish-one-cell-injection',
  'zebrafish-larval-drug-imaging': 'zebrafish-one-cell-injection',
  'drosophila-crosses-virgin-collection': 'drosophila-gal4-uas',
  'drosophila-brain-gut-wholemount-if': 'drosophila-gal4-uas',
  'plant-protoplast-peg-transformation': 'plant-protoplast-agro',
  'agrobacterium-infiltration-floral-dip': 'plant-protoplast-agro',
  'plant-bifc-split-luc-interaction': 'plant-protoplast-agro',
};

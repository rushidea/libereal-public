#!/usr/bin/env node
/**
 * Fetch, validate, and normalize per-tool & per-host icons into
 * public/images/tool-favicons/, generate crisp 32x32 scientific SVG emblems
 * where official icons are missing, blurry (<24px), or shared across tools,
 * and regenerate src/lib/tool-favicon.ts.
 *
 * Run via: npx tsx scripts/cache-tool-favicons.mjs
 */
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'public/images/tool-favicons');
const HELPER_PATH = path.join(ROOT, 'src/lib/tool-favicon.ts');

const DDG_PLACEHOLDER_SHA12 = '4572d525a087';

const OBSOLETE_FILES = [
  'crispor.tefor.net.png',
  'cytoflow.readthedocs.io.png',
  'cytoflow.github.io.png',
  'scanpy.readthedocs.io.png',
  'squidpy.readthedocs.io.png',
  'www.maxquant.org.png',
  'www.slicer.org.png',
  'github.com.png',
  'www.ebi.ac.uk.png',
  'giottosuite.readthedocs.io.png',
  'stlearn.readthedocs.io.png',
  'ko-fi.com.png',
  'blast.ncbi.nlm.nih.gov.png',
  'flowrepository.org.png',
  'genome.ucsc.edu.png',
  'microvesicles.org.png',
  'ngff.openmicroscopy.org.png',
  'panglaodb.se.png',
  'pga.mgh.harvard.edu.png',
  'primer3.ut.ee.png',
  'rnasysu.com.png',
  'satijalab.org.png',
  'tools.iedb.org.png',
  'www.bioinformatics.org.png',
  'www.exocarta.org.png',
  'www.immport.org.png',
  'www.ncbi.nlm.nih.gov.png',
  'www.proteomexchange.org.png',
  'seqera.io.svg',
];

function svgDoc(inner) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="32" height="32" fill="none">\n${inner}\n</svg>\n`;
}

/** Curated 32x32 scientific emblems for multi-tool endpoints, internal calculators, and blurry/missing sites. */
const CUSTOM_SVGS = {
  // Multi-tool GitHub repos
  'colabfold.svg': svgDoc(`
    <path d="M7 11c2.5-4 8.5-4 11 0s8.5 4 11 0" stroke="#0284c7" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M5 21c2.5-4 8.5-4 11 0s8.5 4 11 0" stroke="#0d9488" stroke-width="2.4" stroke-linecap="round"/>
    <circle cx="11" cy="11" r="2.2" fill="#0284c7"/>
    <circle cx="21" cy="21" r="2.2" fill="#0d9488"/>
  `),
  'boltz.svg': svgDoc(`
    <path d="M17.5 4L8.5 17.5H15L13.5 28L23.5 14H17L17.5 4Z" fill="#0284c7" stroke="#0369a1" stroke-width="1.4" stroke-linejoin="round"/>
    <circle cx="25" cy="7" r="2.2" fill="#0d9488"/>
    <circle cx="7" cy="25" r="2.2" fill="#0d9488"/>
  `),
  'proteinmpnn.svg': svgDoc(`
    <path d="M8 9L16 6L24 10L22 22L12 25L7 17Z" stroke="#4f46e5" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M8 9L22 22M16 6L12 25M24 10L7 17" stroke="#818cf8" stroke-width="1.3" stroke-dasharray="2 2"/>
    <circle cx="8" cy="9" r="2.3" fill="#4f46e5"/>
    <circle cx="16" cy="6" r="2.3" fill="#0d9488"/>
    <circle cx="24" cy="10" r="2.3" fill="#4f46e5"/>
    <circle cx="22" cy="22" r="2.3" fill="#0d9488"/>
    <circle cx="12" cy="25" r="2.3" fill="#4f46e5"/>
    <circle cx="7" cy="17" r="2.3" fill="#0284c7"/>
  `),
  'organoidtracker.svg': svgDoc(`
    <circle cx="16" cy="16" r="10.5" stroke="#0d9488" stroke-width="2"/>
    <circle cx="16" cy="16" r="4.5" fill="#ccfbf1" stroke="#0f766e" stroke-width="1.6"/>
    <circle cx="12" cy="10" r="1.8" fill="#0d9488"/>
    <circle cx="21" cy="12" r="1.8" fill="#0d9488"/>
    <circle cx="20" cy="21" r="1.8" fill="#0d9488"/>
    <circle cx="11" cy="20" r="1.8" fill="#0d9488"/>
  `),
  'flowkit.svg': svgDoc(`
    <path d="M6 6V26H26" stroke="#334155" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    <line x1="16" y1="6" x2="16" y2="26" stroke="#94a3b8" stroke-width="1.3" stroke-dasharray="2.5 2"/>
    <line x1="6" y1="16" x2="26" y2="16" stroke="#94a3b8" stroke-width="1.3" stroke-dasharray="2.5 2"/>
    <circle cx="11.5" cy="20.5" r="2.2" fill="#0284c7"/>
    <circle cx="21" cy="11" r="2.8" fill="#059669"/>
    <circle cx="22" cy="20.5" r="1.9" fill="#d97706"/>
    <circle cx="11.5" cy="11" r="1.6" fill="#6366f1"/>
  `),

  // Multi-tool EBI endpoints
  'ebi-emdb.svg': svgDoc(`
    <circle cx="16" cy="16" r="10.5" stroke="#0284c7" stroke-width="2"/>
    <ellipse cx="16" cy="16" rx="10.5" ry="4.8" stroke="#0d9488" stroke-width="1.7"/>
    <ellipse cx="16" cy="16" rx="4.8" ry="10.5" stroke="#0d9488" stroke-width="1.7"/>
    <circle cx="16" cy="16" r="2.2" fill="#0284c7"/>
  `),
  'ebi-empiar.svg': svgDoc(`
    <rect x="6" y="6" width="8.5" height="8.5" rx="2" fill="#e0f2fe" stroke="#0284c7" stroke-width="1.7"/>
    <rect x="17.5" y="6" width="8.5" height="8.5" rx="2" fill="#ccfbf1" stroke="#0d9488" stroke-width="1.7"/>
    <rect x="6" y="17.5" width="8.5" height="8.5" rx="2" fill="#ccfbf1" stroke="#0d9488" stroke-width="1.7"/>
    <rect x="17.5" y="17.5" width="8.5" height="8.5" rx="2" fill="#e0f2fe" stroke="#0284c7" stroke-width="1.7"/>
    <circle cx="10.2" cy="10.2" r="1.6" fill="#0369a1"/>
    <circle cx="21.8" cy="21.8" r="1.6" fill="#0369a1"/>
  `),
  'ebi-chembl.svg': svgDoc(`
    <polygon points="16,5 25,10 25,21 16,26 7,21 7,10" stroke="#059669" stroke-width="2.1" fill="#ecfdf5"/>
    <polygon points="16,9.2 21.4,12.3 21.4,18.7 16,21.8 10.6,18.7 10.6,12.3" stroke="#047857" stroke-width="1.5"/>
    <circle cx="16" cy="15.5" r="2.2" fill="#059669"/>
  `),
  'ebi-bioimage.svg': svgDoc(`
    <rect x="5.5" y="7" width="21" height="18" rx="3.5" stroke="#4f46e5" stroke-width="2" fill="#eef2ff"/>
    <circle cx="13" cy="14" r="3.4" stroke="#0d9488" stroke-width="1.8" fill="#ccfbf1"/>
    <circle cx="20.5" cy="18.5" r="2.4" stroke="#0284c7" stroke-width="1.6" fill="#bae6fd"/>
  `),
  'ebi-pride.svg': svgDoc(`
    <path d="M5.5 25H26.5" stroke="#334155" stroke-width="2" stroke-linecap="round"/>
    <line x1="9" y1="25" x2="9" y2="17" stroke="#0284c7" stroke-width="2.4" stroke-linecap="round"/>
    <line x1="13.5" y1="25" x2="13.5" y2="8" stroke="#0d9488" stroke-width="2.4" stroke-linecap="round"/>
    <line x1="18" y1="25" x2="18" y2="13" stroke="#0284c7" stroke-width="2.4" stroke-linecap="round"/>
    <line x1="22.5" y1="25" x2="22.5" y2="19" stroke="#6366f1" stroke-width="2.4" stroke-linecap="round"/>
    <circle cx="13.5" cy="7.5" r="1.8" fill="#0f766e"/>
  `),

  // Multi-tool NCBI endpoints & internal tools
  'ncbi-primer-blast.svg': svgDoc(`
    <line x1="6" y1="11" x2="26" y2="11" stroke="#cbd5e1" stroke-width="2" stroke-linecap="round"/>
    <line x1="6" y1="21" x2="26" y2="21" stroke="#cbd5e1" stroke-width="2" stroke-linecap="round"/>
    <path d="M7 11H18L15 7.5" stroke="#0284c7" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M25 21H14L17 24.5" stroke="#059669" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
  `),
  'ncbi-gene.svg': svgDoc(`
    <line x1="5" y1="16" x2="27" y2="16" stroke="#64748b" stroke-width="2" stroke-linecap="round"/>
    <rect x="7" y="11" width="5" height="10" rx="1.5" fill="#0284c7"/>
    <rect x="14.5" y="10" width="6.5" height="12" rx="1.5" fill="#0d9488"/>
    <path d="M23.5 11H26.5L25 21H23.5V11Z" fill="#4f46e5"/>
  `),
  'elisa-calculator.svg': svgDoc(`
    <path d="M6 6V26H26" stroke="#334155" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M8 23.5C12.5 23.5 14 8.5 19.5 8.5H25" stroke="#059669" stroke-width="2.2" stroke-linecap="round"/>
    <circle cx="11.5" cy="22" r="1.8" fill="#0284c7"/>
    <circle cx="15.8" cy="14" r="1.8" fill="#0284c7"/>
    <circle cx="20.5" cy="9" r="1.8" fill="#0284c7"/>
  `),

  // Tools whose remote icons are missing, horizontal wordmarks, or blurry (<24px)
  'scanpy.scverse.org.svg': svgDoc(`
    <circle cx="11" cy="12" r="4.2" fill="#0284c7" opacity="0.88"/>
    <circle cx="21" cy="11" r="3.4" fill="#0d9488" opacity="0.88"/>
    <circle cx="17" cy="21" r="4.8" fill="#6366f1" opacity="0.85"/>
    <circle cx="9.5" cy="22" r="2.2" fill="#d97706"/>
  `),
  'squidpy.scverse.org.svg': svgDoc(`
    <polygon points="16,6 22,9.5 22,16.5 16,20 10,16.5 10,9.5" fill="#e0f2fe" stroke="#0284c7" stroke-width="1.8"/>
    <circle cx="16" cy="13" r="2.4" fill="#0284c7"/>
    <circle cx="10" cy="22" r="2.2" fill="#0d9488"/>
    <circle cx="22" cy="22" r="2.2" fill="#6366f1"/>
    <line x1="16" y1="20" x2="10" y2="22" stroke="#64748b" stroke-width="1.4"/>
    <line x1="16" y1="20" x2="22" y2="22" stroke="#64748b" stroke-width="1.4"/>
  `),
  'spatialdata.scverse.org.svg': svgDoc(`
    <polygon points="16,5.5 26,10.5 16,15.5 6,10.5" fill="#e0f2fe" stroke="#0284c7" stroke-width="1.7" stroke-linejoin="round"/>
    <path d="M6 16L16 21L26 16" stroke="#0d9488" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M6 21.5L16 26.5L26 21.5" stroke="#4f46e5" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
  `),
  'scvelo.readthedocs.io.svg': svgDoc(`
    <path d="M7 22C11 19 13 13 19 10" stroke="#0284c7" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M15.5 9L20.5 9.5L19 14" stroke="#0284c7" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M12 25C16.5 23 19.5 18 24.5 16" stroke="#0d9488" stroke-width="2.1" stroke-linecap="round"/>
    <path d="M22 14.5L25.5 15.8L24 19.2" stroke="#0d9488" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="9" cy="11" r="2.2" fill="#6366f1"/>
  `),
  'cytoflow.github.io.svg': svgDoc(`
    <path d="M6 24.5C9 24.5 10.5 10 14 10C17.5 10 18 20.5 21 20.5C23.5 20.5 24.5 13 26.5 13" stroke="#0284c7" stroke-width="2.2" stroke-linecap="round"/>
    <line x1="6" y1="25.5" x2="26.5" y2="25.5" stroke="#334155" stroke-width="1.8" stroke-linecap="round"/>
    <circle cx="14" cy="10" r="2.1" fill="#0d9488"/>
  `),
  'flowrepository.org.svg': svgDoc(`
    <ellipse cx="16" cy="9" rx="9" ry="3.2" fill="#fef3c7" stroke="#d97706" stroke-width="1.8"/>
    <path d="M7 9V16C7 17.8 11 19.2 16 19.2C21 19.2 25 17.8 25 16V9" stroke="#d97706" stroke-width="1.8"/>
    <path d="M7 16V23C7 24.8 11 26.2 16 26.2C21 26.2 25 24.8 25 23V16" stroke="#d97706" stroke-width="1.8"/>
  `),
  'blast.ncbi.nlm.nih.gov.svg': svgDoc(`
    <rect x="6" y="7" width="20" height="3.6" rx="1.5" fill="#0284c7"/>
    <rect x="6" y="14" width="14" height="3.6" rx="1.5" fill="#0d9488"/>
    <rect x="11" y="21" width="15" height="3.6" rx="1.5" fill="#059669"/>
  `),
  'genome.ucsc.edu.svg': svgDoc(`
    <rect x="6" y="13" width="20" height="6" rx="3" stroke="#0284c7" stroke-width="1.9" fill="#e0f2fe"/>
    <line x1="12" y1="13" x2="12" y2="19" stroke="#0369a1" stroke-width="1.8"/>
    <line x1="18.5" y1="13" x2="18.5" y2="19" stroke="#0d9488" stroke-width="1.8"/>
    <path d="M9 8.5L12 11.5L15 8.5" stroke="#059669" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
  `),
  'ngff.openmicroscopy.org.svg': svgDoc(`
    <polygon points="16,5 25.5,10.5 25.5,21.5 16,27 6.5,21.5 6.5,10.5" fill="#eef2ff" stroke="#4f46e5" stroke-width="1.8"/>
    <path d="M6.5 10.5L16 16L25.5 10.5M16 16V27" stroke="#4f46e5" stroke-width="1.7"/>
  `),
  'panglaodb.se.svg': svgDoc(`
    <circle cx="11.5" cy="11.5" r="4" stroke="#059669" stroke-width="2" fill="#d1fae5"/>
    <circle cx="21.5" cy="12" r="3" stroke="#0284c7" stroke-width="1.8" fill="#e0f2fe"/>
    <circle cx="16.5" cy="21.5" r="4" stroke="#0d9488" stroke-width="2" fill="#ccfbf1"/>
  `),
  'pga.mgh.harvard.edu.svg': svgDoc(`
    <path d="M6 12H20L17 8.5" stroke="#b91c1c" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M26 20H12L15 23.5" stroke="#334155" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
  `),
  'primer3.ut.ee.svg': svgDoc(`
    <path d="M7 11H16M7 16H25M16 21H25" stroke="#0284c7" stroke-width="2.2" stroke-linecap="round"/>
    <circle cx="19" cy="11" r="2" fill="#0d9488"/>
    <circle cx="13" cy="21" r="2" fill="#059669"/>
  `),
  'rnasysu.com.svg': svgDoc(`
    <circle cx="16" cy="16" r="10" stroke="#cbd5e1" stroke-width="1.8"/>
    <path d="M8.5 11.5C14 14.5 18 14.5 23.5 11.5" stroke="#0284c7" stroke-width="2" stroke-linecap="round"/>
    <path d="M9.5 21.5C14 16 18 16 22.5 21.5" stroke="#0d9488" stroke-width="2" stroke-linecap="round"/>
    <circle cx="16" cy="7.5" r="2" fill="#6366f1"/>
  `),
  'satijalab.org.svg': svgDoc(`
    <circle cx="11.5" cy="17.5" r="4.5" fill="#0284c7" opacity="0.88"/>
    <circle cx="20" cy="12" r="3.8" fill="#059669" opacity="0.88"/>
    <circle cx="21" cy="22" r="2.6" fill="#d97706"/>
  `),
  'tools.iedb.org.svg': svgDoc(`
    <path d="M7 19C7 13 11 9 16 9C21 9 25 13 25 19" stroke="#0284c7" stroke-width="2.2" stroke-linecap="round"/>
    <circle cx="16" cy="17" r="3.5" fill="#0d9488"/>
    <path d="M9 22.5H23" stroke="#64748b" stroke-width="1.9" stroke-linecap="round"/>
  `),
  'www.bioinformatics.org.svg': svgDoc(`
    <path d="M8 7C14 10 18 10 24 7M8 25C14 22 18 22 24 25" stroke="#0284c7" stroke-width="2.2" stroke-linecap="round"/>
    <line x1="11" y1="11.5" x2="11" y2="20.5" stroke="#0d9488" stroke-width="2" stroke-linecap="round"/>
    <line x1="16" y1="11" x2="16" y2="21" stroke="#6366f1" stroke-width="2" stroke-linecap="round"/>
    <line x1="21" y1="11.5" x2="21" y2="20.5" stroke="#059669" stroke-width="2" stroke-linecap="round"/>
  `),
  'www.exocarta.org.svg': svgDoc(`
    <circle cx="16" cy="16" r="10" stroke="#0d9488" stroke-width="2" stroke-dasharray="3.5 2"/>
    <circle cx="16" cy="16" r="6" fill="#ccfbf1" stroke="#0f766e" stroke-width="1.6"/>
    <circle cx="14.5" cy="14.5" r="1.4" fill="#0f766e"/>
    <circle cx="18" cy="17.5" r="1.4" fill="#0284c7"/>
  `),
  'microvesicles.org.svg': svgDoc(`
    <circle cx="14" cy="16.5" r="7.5" fill="#e0f2fe" stroke="#0284c7" stroke-width="1.9"/>
    <circle cx="22.5" cy="10.5" r="3.5" fill="#ccfbf1" stroke="#0d9488" stroke-width="1.7"/>
    <circle cx="13" cy="16" r="2" fill="#0369a1"/>
  `),
  'www.immport.org.svg': svgDoc(`
    <path d="M16 5.5L25 9.5V16C25 21.2 21.1 25 16 26.8C10.9 25 7 21.2 7 16V9.5L16 5.5Z" fill="#e0f2fe" stroke="#0284c7" stroke-width="1.9" stroke-linejoin="round"/>
    <path d="M16 11V20M11.5 15.5H20.5" stroke="#0369a1" stroke-width="2.1" stroke-linecap="round"/>
  `),
  'www.proteomexchange.org.svg': svgDoc(`
    <path d="M8 12H23L19.5 8.5" stroke="#0284c7" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M24 20H9L12.5 23.5" stroke="#0d9488" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
  `),
  'maxquant.org.svg': svgDoc(`
    <rect x="7" y="17" width="3.5" height="8" rx="1" fill="#0284c7"/>
    <rect x="13" y="10" width="3.5" height="15" rx="1" fill="#0d9488"/>
    <rect x="19" y="13.5" width="3.5" height="11.5" rx="1" fill="#4f46e5"/>
    <path d="M7 11L14.5 7L22 10.5" stroke="#64748b" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
  `),
  'crispor.gi.ucsc.edu.svg': svgDoc(`
    <circle cx="13.5" cy="11" r="3.2" stroke="#0284c7" stroke-width="2"/>
    <circle cx="13.5" cy="21" r="3.2" stroke="#0d9488" stroke-width="2"/>
    <path d="M16.2 12.5L26 20M16.2 19.5L26 12" stroke="#334155" stroke-width="2.1" stroke-linecap="round"/>
  `),
  'ko-fi.com.svg': svgDoc(`
    <path d="M7 11H21V18.5C21 22.1 18.1 25 14.5 25H13.5C9.9 25 7 22.1 7 18.5V11Z" fill="#ffe4e6" stroke="#e11d48" stroke-width="1.9"/>
    <path d="M21 12.5H23.5C24.9 12.5 26 13.6 26 15C26 16.4 24.9 17.5 23.5 17.5H21" stroke="#e11d48" stroke-width="1.9"/>
    <circle cx="14" cy="17.5" r="2.2" fill="#e11d48"/>
  `),
};

/** URL-prefix overrides -> filenames in OUT_DIR (for shared domains + internal routes). */
const PREFIX_SPECS = [
  { prefix: '/scenes/elisa#elisa-calculator', file: 'elisa-calculator.svg', svgKey: 'elisa-calculator.svg' },
  { prefix: 'https://github.com/sokrypton/ColabFold', file: 'colabfold.svg', svgKey: 'colabfold.svg' },
  { prefix: 'https://github.com/jwohlwend/boltz', file: 'boltz.svg', svgKey: 'boltz.svg' },
  { prefix: 'https://github.com/chaidiscovery/chai-lab', file: 'chai-1.png', urls: ['https://avatars.githubusercontent.com/chaidiscovery?s=128'] },
  { prefix: 'https://github.com/3dem/relion', file: 'relion.png', urls: ['https://avatars.githubusercontent.com/3dem?s=128'] },
  { prefix: 'https://github.com/deepchem/deepchem', file: 'deepchem.png', urls: ['https://avatars.githubusercontent.com/deepchem?s=128'] },
  { prefix: 'https://github.com/forlilab/AutoDock-Vina', file: 'autodock-vina.png', urls: ['https://avatars.githubusercontent.com/forlilab?s=128'] },
  { prefix: 'https://github.com/gnina/gnina', file: 'gnina.png', urls: ['https://avatars.githubusercontent.com/gnina?s=128'] },
  { prefix: 'https://github.com/rdkit/rdkit', file: 'rdkit.png', urls: ['https://avatars.githubusercontent.com/rdkit?s=128'] },
  { prefix: 'https://github.com/dauparas/ProteinMPNN', file: 'proteinmpnn.svg', svgKey: 'proteinmpnn.svg' },
  { prefix: 'https://github.com/RosettaCommons/RFdiffusion', file: 'rfdiffusion.png', urls: ['https://avatars.githubusercontent.com/RosettaCommons?s=128'] },
  { prefix: 'https://github.com/Biohub/esm', file: 'esm.png', urls: ['https://avatars.githubusercontent.com/Biohub?s=128'] },
  { prefix: 'https://github.com/stardist/stardist', file: 'stardist.png', urls: ['https://avatars.githubusercontent.com/stardist?s=128'] },
  { prefix: 'https://github.com/jvzonlab/OrganoidTracker', file: 'organoidtracker.svg', svgKey: 'organoidtracker.svg' },
  { prefix: 'https://github.com/whitews/FlowKit', file: 'flowkit.svg', svgKey: 'flowkit.svg' },
  { prefix: 'https://github.com/MannLabs/alphadia', file: 'alphadia.png', urls: ['https://avatars.githubusercontent.com/MannLabs?s=128'] },
  { prefix: 'https://www.ebi.ac.uk/emdb', file: 'ebi-emdb.svg', svgKey: 'ebi-emdb.svg' },
  { prefix: 'https://www.ebi.ac.uk/empiar', file: 'ebi-empiar.svg', svgKey: 'ebi-empiar.svg' },
  { prefix: 'https://www.ebi.ac.uk/chembl', file: 'ebi-chembl.svg', svgKey: 'ebi-chembl.svg' },
  { prefix: 'https://www.ebi.ac.uk/bioimage-archive', file: 'ebi-bioimage.svg', svgKey: 'ebi-bioimage.svg' },
  { prefix: 'https://www.ebi.ac.uk/pride', file: 'ebi-pride.svg', svgKey: 'ebi-pride.svg' },
  { prefix: 'https://www.ncbi.nlm.nih.gov/tools/primer-blast', file: 'ncbi-primer-blast.svg', svgKey: 'ncbi-primer-blast.svg' },
  { prefix: 'https://www.ncbi.nlm.nih.gov/gene', file: 'ncbi-gene.svg', svgKey: 'ncbi-gene.svg' },
];

/** Explicit host overrides -> high-res remote icons or custom SVG emblems. */
const HOST_OVERRIDES = {
  'bio-bigdata.hrbmu.edu.cn': { file: 'bio-bigdata.hrbmu.edu.cn.png', urls: ['https://bio-bigdata.hrbmu.edu.cn/CellMarker/logo.png'] },
  'bioimage.io': { file: 'bioimage.io.png', urls: ['https://bioimage.io/static/icons/apple-touch-icon.png', 'https://bioimage.io/static/icons/favicon-32x32.png'] },
  'cellbender.readthedocs.io': { file: 'cellbender.readthedocs.io.png', urls: ['https://cellbender.readthedocs.io/en/latest/_static/favicon.ico'] },
  'cellxgene.cziscience.com': { file: 'cellxgene.cziscience.com.png', urls: ['https://cellxgene.cziscience.com/apple-touch-icon.png', 'https://cellxgene.cziscience.com/favicon_32x32_v2.png'] },
  'giottosuite.readthedocs.io': { file: 'giottosuite.readthedocs.io.svg', urls: ['https://giottosuite.readthedocs.io/en/latest/_static/GiottoLogo_favicon.svg'] },
  'igv.org': { file: 'igv.org.png', urls: ['https://avatars.githubusercontent.com/igvteam?s=128'] },
  'liana.scverse.org': { file: 'liana.scverse.org.png', urls: ['https://liana.scverse.org/en/stable/_static/logo.png'] },
  'molstar.org': { file: 'molstar.org.png', urls: ['https://molstar.org/favicon.ico'] },
  'mzio.io': { file: 'mzio.io.png', urls: ['https://mzio.io/wp-content/uploads/2024/02/cropped-android-chrome-512x512-1-192x192.png'] },
  'nf-co.re': { file: 'nf-co.re.svg', urls: ['https://nf-co.re/favicon.svg'] },
  'openms.de': { file: 'openms.de.png', urls: ['https://openms.de/images/favicon.png'] },
  'seqera.io': { file: 'seqera.io.png', urls: ['https://avatars.githubusercontent.com/MultiQC?s=128'] },
  'slicer.org': { file: 'slicer.org.png', urls: ['https://slicer.org/assets/favicons/apple-touch-icon.png'] },
  'stlearn.readthedocs.io': { file: 'stlearn.readthedocs.io.png', urls: ['https://stlearn.readthedocs.io/en/latest/_static/logo.png'] },
  'ugene.net': { file: 'ugene.net.png', urls: ['https://t1.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=https://ugene.net&size=128'] },
  'vitessce.io': { file: 'vitessce.io.png', urls: ['https://t1.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=https://vitessce.io&size=128'] },
  'www.cellpose.org': { file: 'www.cellpose.org.png', urls: ['https://t1.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=https://www.cellpose.org&size=128', 'https://avatars.githubusercontent.com/MouseLand?s=128'] },
  'www.elabftw.net': { file: 'www.elabftw.net.png', urls: ['https://www.elabftw.net/img/apple-touch-icon.png'] },
  'www.ilastik.org': { file: 'www.ilastik.org.png', urls: ['https://t1.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=https://www.ilastik.org&size=128'] },
  'www.itksnap.org': { file: 'www.itksnap.org.png', urls: ['https://www.itksnap.org/Artwork/favicon.png'] },
  'www.openmicroscopy.org': { file: 'www.openmicroscopy.org.png', urls: ['https://www.openmicroscopy.org/apple-touch-icon.png'] },
  'www.proteinatlas.org': { file: 'www.proteinatlas.org.png', urls: ['https://www.proteinatlas.org/images_static/apple-touch-icon.png'] },
  'www.zotero.org': { file: 'www.zotero.org.png', urls: ['https://www.zotero.org/favicon.ico'] },
  // SVG emblems for hosts lacking crisp square remote icons
  'blast.ncbi.nlm.nih.gov': { file: 'blast.ncbi.nlm.nih.gov.svg', svgKey: 'blast.ncbi.nlm.nih.gov.svg' },
  'crispor.gi.ucsc.edu': { file: 'crispor.gi.ucsc.edu.svg', svgKey: 'crispor.gi.ucsc.edu.svg' },
  'cytoflow.github.io': { file: 'cytoflow.github.io.svg', svgKey: 'cytoflow.github.io.svg' },
  'flowrepository.org': { file: 'flowrepository.org.svg', svgKey: 'flowrepository.org.svg' },
  'genome.ucsc.edu': { file: 'genome.ucsc.edu.svg', svgKey: 'genome.ucsc.edu.svg' },
  'ko-fi.com': { file: 'ko-fi.com.svg', svgKey: 'ko-fi.com.svg' },
  'maxquant.org': { file: 'maxquant.org.svg', svgKey: 'maxquant.org.svg' },
  'microvesicles.org': { file: 'microvesicles.org.svg', svgKey: 'microvesicles.org.svg' },
  'ngff.openmicroscopy.org': { file: 'ngff.openmicroscopy.org.svg', svgKey: 'ngff.openmicroscopy.org.svg' },
  'panglaodb.se': { file: 'panglaodb.se.svg', svgKey: 'panglaodb.se.svg' },
  'pga.mgh.harvard.edu': { file: 'pga.mgh.harvard.edu.svg', svgKey: 'pga.mgh.harvard.edu.svg' },
  'primer3.ut.ee': { file: 'primer3.ut.ee.svg', svgKey: 'primer3.ut.ee.svg' },
  'rnasysu.com': { file: 'rnasysu.com.svg', svgKey: 'rnasysu.com.svg' },
  'satijalab.org': { file: 'satijalab.org.svg', svgKey: 'satijalab.org.svg' },
  'scanpy.scverse.org': { file: 'scanpy.scverse.org.svg', svgKey: 'scanpy.scverse.org.svg' },
  'scvelo.readthedocs.io': { file: 'scvelo.readthedocs.io.svg', svgKey: 'scvelo.readthedocs.io.svg' },
  'spatialdata.scverse.org': { file: 'spatialdata.scverse.org.svg', svgKey: 'spatialdata.scverse.org.svg' },
  'squidpy.scverse.org': { file: 'squidpy.scverse.org.svg', svgKey: 'squidpy.scverse.org.svg' },
  'tools.iedb.org': { file: 'tools.iedb.org.svg', svgKey: 'tools.iedb.org.svg' },
  'www.bioinformatics.org': { file: 'www.bioinformatics.org.svg', svgKey: 'www.bioinformatics.org.svg' },
  'www.exocarta.org': { file: 'www.exocarta.org.svg', svgKey: 'www.exocarta.org.svg' },
  'www.immport.org': { file: 'www.immport.org.svg', svgKey: 'www.immport.org.svg' },
  'www.proteomexchange.org': { file: 'www.proteomexchange.org.svg', svgKey: 'www.proteomexchange.org.svg' },
};

function inspectImage(filePath) {
  const out = execFileSync('sips', ['-g', 'format', '-g', 'pixelWidth', '-g', 'pixelHeight', filePath], {
    encoding: 'utf8',
  });
  const meta = {};
  for (const line of out.split('\n')) {
    const idx = line.indexOf(':');
    if (idx > 0) meta[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
  }
  return {
    format: meta.format || '',
    width: Number(meta.pixelWidth || 0),
    height: Number(meta.pixelHeight || 0),
  };
}

async function fetchBytes(url, timeoutMs = 12000) {
  const res = await fetch(url, {
    headers: {
      'user-agent': 'Mozilla/5.0 (compatible; LiberealFaviconCache/2.0)',
      accept: 'image/avif,image/webp,image/png,image/svg+xml,image/*,*/*;q=0.8',
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 50) throw new Error(`too small (${buf.length}B)`);
  const head = buf.subarray(0, 128).toString('utf8').toLowerCase();
  if (head.includes('<!doctype') || head.includes('<html')) {
    throw new Error('HTML response');
  }
  const sha12 = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 12);
  if (sha12 === DDG_PLACEHOLDER_SHA12) {
    throw new Error('DDG 766B globe placeholder rejected');
  }
  return buf;
}

async function saveNormalizedImage(buf, destPath) {
  if (destPath.endsWith('.svg')) {
    const txt = buf.toString('utf8');
    if (!txt.toLowerCase().includes('<svg')) {
      throw new Error('Invalid SVG content');
    }
    await writeFile(destPath, buf);
    return;
  }

  const tmpRaw = path.join(os.tmpdir(), `libereal-icon-${crypto.randomUUID()}.raw`);
  const tmpPng = path.join(os.tmpdir(), `libereal-icon-${crypto.randomUUID()}.png`);
  try {
    await writeFile(tmpRaw, buf);
    const meta = inspectImage(tmpRaw);
    if (meta.width < 24 || meta.height < 24) {
      throw new Error(`Too blurry (${meta.width}x${meta.height})`);
    }
    const ratio = Math.max(meta.width, meta.height) / Math.min(meta.width, meta.height);
    if (ratio > 2.4) {
      throw new Error(`Extreme banner aspect ratio (${meta.width}x${meta.height})`);
    }
    if (meta.format === 'png') {
      await writeFile(destPath, buf);
    } else {
      execFileSync('sips', ['-s', 'format', 'png', tmpRaw, '--out', tmpPng], { stdio: 'ignore' });
      const { readFile } = await import('node:fs/promises');
      const converted = await readFile(tmpPng);
      await writeFile(destPath, converted);
    }
  } finally {
    await rm(tmpRaw, { force: true });
    await rm(tmpPng, { force: true });
  }
}

async function ensureRemoteOrCustom({ destName, urls = [], svgKey = null }, { force = false } = {}) {
  const dest = path.join(OUT_DIR, destName);
  if (svgKey) {
    await writeFile(dest, CUSTOM_SVGS[svgKey], 'utf8');
    console.log('SVG', destName);
    return true;
  }

  if (!force) {
    try {
      const st = await stat(dest);
      if (st.size > 0) {
        if (destName.endsWith('.png')) {
          const meta = inspectImage(dest);
          const ratio = Math.max(meta.width, meta.height) / Math.max(1, Math.min(meta.width, meta.height));
          if (meta.width >= 24 && meta.height >= 24 && ratio <= 2.4) {
            if (meta.format !== 'png') {
              const tmpPng = path.join(os.tmpdir(), `libereal-conv-${crypto.randomUUID()}.png`);
              try {
                execFileSync('sips', ['-s', 'format', 'png', dest, '--out', tmpPng], { stdio: 'ignore' });
                const { readFile } = await import('node:fs/promises');
                await writeFile(dest, await readFile(tmpPng));
                console.log('CONVERTED', destName, `${meta.format}->png ${meta.width}x${meta.height}`);
              } finally {
                await rm(tmpPng, { force: true });
              }
            } else {
              console.log('SKIP', destName, `${meta.width}x${meta.height}`);
            }
            return true;
          }
        } else {
          console.log('SKIP', destName);
          return true;
        }
      }
    } catch {
      // fetch fresh
    }
  }

  let lastErr;
  for (const url of urls) {
    try {
      const buf = await fetchBytes(url);
      await saveNormalizedImage(buf, dest);
      console.log('OK', destName, '<-', url);
      return true;
    } catch (err) {
      lastErr = err;
    }
  }
  console.error('FAIL', destName, lastErr?.message ?? lastErr);
  return false;
}

function defaultHostCandidates(host) {
  const bare = host.startsWith('www.') ? host.slice(4) : host;
  const list = [
    `https://t1.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=https://${host}&size=128`,
    `https://icons.duckduckgo.com/ip3/${host}.ico`,
  ];
  if (bare !== host) list.push(`https://icons.duckduckgo.com/ip3/${bare}.ico`);
  list.push(`https://${host}/apple-touch-icon.png`, `https://${host}/favicon.png`, `https://${host}/favicon.ico`);
  return list;
}

async function loadAllExternalHosts() {
  const { scenes } = await import(pathToFileURL(path.join(ROOT, 'src/data/scenes.ts')).href);
  const { GLOBAL_PUBLIC_TOOLS } = await import(pathToFileURL(path.join(ROOT, 'src/lib/public-tools.ts')).href);
  const hosts = new Set();

  for (const scene of scenes) {
    for (const tool of scene.analysisSoftware ?? []) {
      if (!/^https?:\/\//.test(tool.href)) continue;
      if (PREFIX_SPECS.some((spec) => tool.href.startsWith(spec.prefix))) continue;
      hosts.add(new URL(tool.href).hostname);
    }
  }
  for (const tool of GLOBAL_PUBLIC_TOOLS) {
    if (!/^https?:\/\//.test(tool.href)) continue;
    if (PREFIX_SPECS.some((spec) => tool.href.startsWith(spec.prefix))) continue;
    hosts.add(new URL(tool.href).hostname);
  }
  return [...hosts].sort();
}

async function writeHelper(hostFiles) {
  const sortedPrefixes = [...PREFIX_SPECS]
    .sort((a, b) => b.prefix.length - a.prefix.length)
    .map((spec) => [spec.prefix, spec.file]);

  const sortedHostEntries = Object.entries(hostFiles).sort(([a], [b]) => a.localeCompare(b));

  const content = `/** Auto-generated by scripts/cache-tool-favicons.mjs — do not edit by hand. */
export const TOOL_FAVICON_DIR = '/images/tool-favicons';

export const TOOL_FAVICON_BY_PREFIX: ReadonlyArray<readonly [prefix: string, file: string]> = ${JSON.stringify(sortedPrefixes, null, 2)};

export const CACHED_TOOL_FAVICON_FILES: Readonly<Record<string, string>> = ${JSON.stringify(Object.fromEntries(sortedHostEntries), null, 2)};

export const CACHED_TOOL_FAVICON_HOSTS = new Set<string>(Object.keys(CACHED_TOOL_FAVICON_FILES));

export function getCachedToolFaviconPath(hostname: string): string | null {
  const file = CACHED_TOOL_FAVICON_FILES[hostname];
  return file ? \`\${TOOL_FAVICON_DIR}/\${file}\` : null;
}

/** Resolve a tool icon to a same-origin path. Never returns third-party favicon URLs. */
export function getToolFaviconSrc(href: string, iconUrl?: string | null): string | null {
  if (iconUrl && iconUrl.startsWith('/')) return iconUrl;

  for (const [prefix, file] of TOOL_FAVICON_BY_PREFIX) {
    if (href.startsWith(prefix)) {
      return \`\${TOOL_FAVICON_DIR}/\${file}\`;
    }
  }

  if (!href.startsWith('http://') && !href.startsWith('https://')) return null;

  try {
    return getCachedToolFaviconPath(new URL(href).hostname);
  } catch {
    return null;
  }
}
`;
  await writeFile(HELPER_PATH, content, 'utf8');
  console.log(`wrote ${HELPER_PATH} (${sortedPrefixes.length} prefixes, ${sortedHostEntries.length} hosts)`);
}

const force = process.argv.includes('--force');
await mkdir(OUT_DIR, { recursive: true });

for (const obsolete of OBSOLETE_FILES) {
  await rm(path.join(OUT_DIR, obsolete), { force: true });
}

let failures = 0;

for (const spec of PREFIX_SPECS) {
  const ok = await ensureRemoteOrCustom(
    { destName: spec.file, urls: spec.urls ?? [], svgKey: spec.svgKey ?? null },
    { force },
  );
  if (!ok) failures += 1;
}

const hosts = await loadAllExternalHosts();
const hostFiles = {};

for (const host of hosts) {
  const override = HOST_OVERRIDES[host];
  if (override) {
    hostFiles[host] = override.file;
    const ok = await ensureRemoteOrCustom(
      { destName: override.file, urls: override.urls ?? [], svgKey: override.svgKey ?? null },
      { force },
    );
    if (!ok) failures += 1;
  } else {
    const destName = `${host}.png`;
    hostFiles[host] = destName;
    const ok = await ensureRemoteOrCustom(
      { destName, urls: defaultHostCandidates(host) },
      { force: false },
    );
    if (!ok) failures += 1;
  }
}

await writeHelper(hostFiles);

const filesAfter = (await readdir(OUT_DIR)).filter((f) => f.endsWith('.png') || f.endsWith('.svg'));
console.log(`ICON_AUDIT totalFiles=${filesAfter.length} failures=${failures}`);
if (failures > 0) process.exitCode = 1;

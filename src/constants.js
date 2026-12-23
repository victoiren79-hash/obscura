export const AGENT_CATEGORIES = [
  'identity_osint',
  'social_engineering',
  'technical_infra',
];

export const AGENT_LABELS = {
  identity_osint: 'Identity & OSINT',
  social_engineering: 'Social Engineering',
  technical_infra: 'Technical & Infrastructure',
};

export const AGENT_SHORT_LABELS = {
  identity_osint: 'Identity',
  social_engineering: 'Social Eng.',
  technical_infra: 'Technical',
};

export const SEVERITY_LABELS = {
  1: 'Minimal',
  2: 'Low',
  3: 'Moderate',
  4: 'High',
  5: 'Severe',
};

export const EVIDENCE_QUALITY_LABELS = {
  1: 'Minimal clue',
  2: 'Weak',
  3: 'Moderate',
  4: 'Strong',
  5: 'Directly stated',
};

export const ORIGIN_LABELS = {
  user_supplied: 'User-supplied input',
  retrieved_public: 'Retrieved public source',
  inferred: 'Inferred (not used)',
};

export const DEMO_FIXTURE_NOTICE =
  'TEST FIXTURE — DEMO DATA, NOT A LIVE ANALYSIS. Fictional persona: Maya Chen at the fictional company Northstar Robotics. No live retrieval, model calls, or database writes occurred.';

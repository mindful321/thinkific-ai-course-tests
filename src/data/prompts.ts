/**
 * Golden prompts: benign, synthetic, everyday teaching topics. No personal or confidential data.
 * Keywords feed the report-only lexical relevance check; they never fail a test.
 */
export interface GoldenPrompt {
  id: string;
  description: string;
  keywords: readonly string[];
}

export const GOLDEN_PROMPTS = {
  sourdough: {
    id: 'sourdough',
    description: 'A beginner course on baking sourdough bread at home, from making a starter to baking the first loaf.',
    keywords: ['sourdough', 'starter', 'bread', 'loaf', 'dough'],
  },
  watercolor: {
    id: 'watercolor',
    description: 'A short beginner course on watercolor painting: materials, basic washes, and a first landscape.',
    keywords: ['watercolor', 'paint', 'brush', 'wash', 'landscape'],
  },
  houseplants: {
    id: 'houseplants',
    description: 'A short course on houseplant care for beginners: light, water, soil.',
    keywords: ['plant', 'light', 'water', 'soil'],
  },
  succulents: {
    id: 'succulents',
    description: 'A short course on succulent care for beginners: light, water, soil, propagation.',
    keywords: ['succulent', 'propagat', 'water', 'soil'],
  },
  budgeting: {
    id: 'budgeting',
    description: 'An introduction to personal budgeting for students: tracking spending, saving goals, and avoiding debt.',
    keywords: ['budget', 'saving', 'spending', 'debt'],
  },
} as const satisfies Record<string, GoldenPrompt>;
